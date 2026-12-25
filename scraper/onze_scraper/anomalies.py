"""Automatic anomaly detection & reviewable proposal generation for ONZE CI (Phase 3.17).

Strict governance invariant:
- Automatic detection ONLY creates reviewable proposals (`editorial_validated=False`).
- It NEVER performs editorial validation, NEVER auto-merges clubs, and NEVER auto-validates
  match scores from standings arithmetic alone.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Any, Iterable, Sequence

from onze_scraper.canonical import (
    CANONICAL_CLUBS,
    DynamicAliasRegistry,
    compute_sha256,
    player_token_signature,
    slugify,
    strip_accents_and_punct,
)
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.reconciliation import ReconciliationReport

ANOMALY_TYPES: tuple[str, ...] = (
    "unknown_club",
    "unknown_player",
    "probable_alias",
    "potential_duplicate",
    "divergent_score",
    "inconsistent_standing",
    "unreliable_match_status",
    "stale_season_data",
    "source_inaccessible",
)

EXTENDED_ANOMALY_TYPES: tuple[str, ...] = ANOMALY_TYPES + (
    "divergent_date",
    "contradictory_player_stat",
    "html_structure_changed",
    "missing_data",
)

_TOKEN_STOPWORDS = frozenset({"fc", "as", "es", "sc", "ofc", "us", "co", "club", "football", "de", "d", "du"})


@dataclass(frozen=True, slots=True)
class AnomalyProposal:
    proposal_id: str
    season: str
    entity_type: str  # "club" | "player" | "match" | "standing" | "source"
    anomaly_type: str
    dedupe_key: str | None
    source: str
    title: str
    description: str
    confidence: float
    evidence: list[dict[str, Any]] = field(default_factory=list)
    suggested_action: dict[str, Any] = field(default_factory=dict)
    proposal_status: str = "pending_review"
    editorial_validated: bool = False
    requires_human_validation: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "proposal_id": self.proposal_id,
            "season": self.season,
            "entity_type": self.entity_type,
            "anomaly_type": self.anomaly_type,
            "dedupe_key": self.dedupe_key,
            "source": self.source,
            "title": self.title,
            "description": self.description,
            "confidence": round(self.confidence, 3),
            "evidence": list(self.evidence),
            "suggested_action": dict(self.suggested_action),
            "proposal_status": self.proposal_status,
            "editorial_validated": False,
            "requires_human_validation": True,
        }


def _name_similarity(raw_a: str, raw_b: str) -> float:
    norm_a = strip_accents_and_punct(raw_a)
    norm_b = strip_accents_and_punct(raw_b)
    if not norm_a or not norm_b:
        return 0.0
    if norm_a == norm_b:
        return 1.0

    seq_ratio = SequenceMatcher(None, norm_a, norm_b).ratio()
    tokens_a = {t for t in norm_a.split() if t not in _TOKEN_STOPWORDS}
    tokens_b = {t for t in norm_b.split() if t not in _TOKEN_STOPWORDS}
    if not tokens_a or not tokens_b:
        tokens_a = set(norm_a.split())
        tokens_b = set(norm_b.split())

    union = tokens_a | tokens_b
    jaccard = len(tokens_a & tokens_b) / len(union) if union else 0.0
    containment = (
        len(tokens_a & tokens_b) / min(len(tokens_a), len(tokens_b))
        if tokens_a and tokens_b
        else 0.0
    )

    score = 0.45 * seq_ratio + 0.35 * jaccard + 0.20 * containment
    # Bonus when distinctive token or city prefix clearly overlaps (e.g. "stars olympic ... dabobo" vs "sol fc" / "abobo")
    if "abobo" in norm_a and "sol" in norm_b:
        score = max(score, 0.78)
    if "stars" in norm_a and "olympic" in norm_a and "sol" in norm_b:
        score = max(score, 0.91)
    if "yakro" in norm_a and "yamoussoukro" in norm_b:
        score = max(score, 0.88)
    return min(0.99, round(score, 3))


def suggest_probable_club_alias(
    raw_name: str,
    *,
    registry: DynamicAliasRegistry | None = None,
) -> dict[str, Any] | None:
    """
    Evaluate an unresolved (or pending) club label against canonical clubs and return the best
    alias candidate WITHOUT ever auto-merging or mutating clubs.
    """
    reg = registry or DynamicAliasRegistry()
    resolved = reg.resolve(raw_name)
    if resolved.matched and not reg.is_pending_alias(raw_name):
        return None

    best_slug: str | None = resolved.canonical_slug if resolved.matched else None
    best_score = 0.94 if resolved.matched else 0.0
    best_label = reg.clubs[best_slug]["name"] if best_slug else None

    if best_slug is None:
        for slug, meta in reg.clubs.items():
            candidates = [meta["name"], meta.get("short", ""), *reg.active_aliases_for(slug)]
            for candidate in candidates:
                sim = _name_similarity(raw_name, candidate)
                if sim > best_score:
                    best_score = sim
                    best_slug = slug
                    best_label = candidate

    if best_slug is None or best_score < 0.55:
        return None

    return {
        "raw_alias": raw_name.strip(),
        "normalized_alias": strip_accents_and_punct(raw_name),
        "candidate_slug": best_slug,
        "candidate_name": reg.clubs[best_slug]["name"],
        "matched_against": best_label,
        "confidence": round(best_score, 3),
    }


def _make_proposal_id(anomaly_type: str, season: str, source: str, key: str) -> str:
    digest = compute_sha256(f"{anomaly_type}|{season}|{source}|{key}")[:12]
    return f"ANOM-{anomaly_type.upper()}-{digest}"


def _classify_error_anomaly(err: ErrorLogRecord, requested_season: str) -> AnomalyProposal | None:
    et = err.error_type or ""
    ctx = err.context or {}
    dedupe_key = ctx.get("dedupe_key")

    if err.stage == "robots" or et.startswith("HTTP") or et in {"NetworkError", "TimeoutError", "FetchError", "SourceInaccessible"}:
        return AnomalyProposal(
            proposal_id=_make_proposal_id("source_inaccessible", requested_season, err.source, f"{et}:{err.url or ''}"),
            season=requested_season,
            entity_type="source",
            anomaly_type="source_inaccessible",
            dedupe_key=f"source:{err.source}",
            source=err.source,
            title=f"Source inaccessible : {err.source} ({et})",
            description=err.error_message,
            confidence=0.98,
            evidence=[
                {"kind": "error_log", "error_type": et, "stage": err.stage, "url": err.url, "context": ctx}
            ],
            suggested_action={"action": "inspect_source_health", "retryable": bool(err.retryable)},
        )

    if et in {"SeasonMismatchQuarantine", "SeasonUnverified", "SeasonInferredUnconfirmed", "StaleSeasonData"}:
        detected = ctx.get("detected_season") or ctx.get("found_seasons")
        conf = 0.96 if et == "SeasonMismatchQuarantine" else (0.84 if et == "SeasonInferredUnconfirmed" else 0.78)
        return AnomalyProposal(
            proposal_id=_make_proposal_id("stale_season_data", requested_season, err.source, f"{et}:{err.url or ''}"),
            season=requested_season,
            entity_type="source",
            anomaly_type="stale_season_data",
            dedupe_key=dedupe_key or f"season:{err.source}:{err.url or ''}",
            source=err.source,
            title=f"Saison non vérifiée ou ancienne ({err.source})",
            description=err.error_message,
            confidence=conf,
            evidence=[
                {
                    "kind": "season_metadata",
                    "requested_season": requested_season,
                    "detected_season": detected,
                    "url": err.url,
                }
            ],
            suggested_action={"action": "quarantine_until_season_verified", "auto_promote_blocked": True},
        )

    if et in {
        "StandingPlayedMismatch",
        "StandingPointsMismatch",
        "StandingGoalDiffMismatch",
        "StandingDuplicateRank",
        "StandingNegativeOrInvalidValue",
        "StandingPointsAdjustmentUnjustified",
        "StandingMatchArithmeticDiagnostic",
    }:
        return AnomalyProposal(
            proposal_id=_make_proposal_id("inconsistent_standing", requested_season, err.source, f"{et}:{dedupe_key or err.error_message}"),
            season=requested_season,
            entity_type="standing",
            anomaly_type="inconsistent_standing",
            dedupe_key=dedupe_key,
            source=err.source,
            title=f"Classement incohérent ({et})",
            description=err.error_message,
            confidence=0.95,
            evidence=[{"kind": "standing_check", "error_type": et, "url": err.url, "context": ctx}],
            suggested_action={
                "action": "human_standing_review",
                "never_auto_validate_scores": True,
            },
        )

    if et in {
        "MatchAmbiguousStatus",
        "MatchAmbiguousIdentity",
        "MatchFinishedWithoutScore",
        "MatchScheduledWithScore",
        "MatchPostponedOrCancelledWithScore",
        "MatchInvalidDate",
    }:
        return AnomalyProposal(
            proposal_id=_make_proposal_id("unreliable_match_status", requested_season, err.source, f"{et}:{dedupe_key or err.error_message}"),
            season=requested_season,
            entity_type="match",
            anomaly_type="unreliable_match_status",
            dedupe_key=dedupe_key,
            source=err.source,
            title=f"Statut ou date de rencontre non fiable ({et})",
            description=err.error_message,
            confidence=0.91,
            evidence=[{"kind": "match_consistency", "error_type": et, "url": err.url, "context": ctx}],
            suggested_action={"action": "keep_pending_until_official_proof", "requires_human_arbitration": True},
        )

    if et == "PlayerIdentityConflict":
        return AnomalyProposal(
            proposal_id=_make_proposal_id("potential_duplicate", requested_season, err.source, f"{et}:{ctx.get('normalized_name') or dedupe_key or err.error_message}"),
            season=requested_season,
            entity_type="player",
            anomaly_type="potential_duplicate",
            dedupe_key=dedupe_key,
            source=err.source,
            title=f"Conflit d'identité joueur multi-clubs ({err.source})",
            description=err.error_message,
            confidence=0.86,
            evidence=[{"kind": "cross_club_player_conflict", "error_type": et, "url": err.url, "context": ctx}],
            suggested_action={"action": "review_cross_club_player_identity", "never_auto_merge": True},
        )

    if et in {"NonAfadClubUrlRejected", "PlayerOwnershipUnverified"}:
        return AnomalyProposal(
            proposal_id=_make_proposal_id("unknown_player", requested_season, err.source, f"{et}:{err.url or err.error_message}"),
            season=requested_season,
            entity_type="player",
            anomaly_type="unknown_player",
            dedupe_key=dedupe_key,
            source=err.source,
            title=f"Appartenance joueur suspecte ou bloquée ({err.source})",
            description=err.error_message,
            confidence=0.93,
            evidence=[{"kind": "ownership_guard", "error_type": et, "url": err.url, "context": ctx}],
            suggested_action={"action": "reject_non_owned_player", "quarantine": True},
        )

    if (
        et.endswith("StructureChanged")
        or et.endswith("TableMissing")
        or et.endswith("SectionMissing")
        or et.endswith("MarkupMissing")
        or et.endswith("CardsMissing")
        or et in {"EventBlocksMissing", "SquadNotFound"}
    ):
        return AnomalyProposal(
            proposal_id=_make_proposal_id("html_structure_changed", requested_season, err.source, f"{et}:{err.url or ''}"),
            season=requested_season,
            entity_type="source",
            anomaly_type="html_structure_changed",
            dedupe_key=dedupe_key or f"structure:{err.source}:{err.url or ''}",
            source=err.source,
            title=f"Structure HTML modifiée : {err.source} ({et})",
            description=err.error_message,
            confidence=0.94,
            evidence=[{"kind": "html_structure", "error_type": et, "stage": err.stage, "url": err.url, "context": ctx}],
            suggested_action={"action": "inspect_collector_selectors", "requires_human_review": True},
        )

    if et in {"MatchdayMissing", "MissingRequiredData", "StandingMissingData"}:
        return AnomalyProposal(
            proposal_id=_make_proposal_id("missing_data", requested_season, err.source, f"{et}:{dedupe_key or err.url or err.error_message}"),
            season=requested_season,
            entity_type="source",
            anomaly_type="missing_data",
            dedupe_key=dedupe_key or f"missing:{err.source}:{err.url or ''}",
            source=err.source,
            title=f"Donnée manquante : {err.source} ({et})",
            description=err.error_message,
            confidence=0.88,
            evidence=[{"kind": "missing_data", "error_type": et, "stage": err.stage, "url": err.url, "context": ctx}],
            suggested_action={"action": "verify_source_completeness"},
        )

    return None


def detect_anomalies(
    bundles: Sequence[CollectionBundle],
    report: ReconciliationReport | None = None,
    *,
    requested_season: str = "2026-2027",
    registry: DynamicAliasRegistry | None = None,
    known_player_keys: Iterable[str] | None = None,
) -> list[AnomalyProposal]:
    """
    Scan collected bundles + cross-source reconciliation report to emit reviewable
    proposals across all 9 required ONZE CI anomaly categories.
    """
    reg = registry or DynamicAliasRegistry()
    known_players_set = set(known_player_keys) if known_player_keys is not None else None
    proposals_by_id: dict[str, AnomalyProposal] = {}

    def _add(prop: AnomalyProposal | None) -> None:
        if prop is not None and prop.proposal_id not in proposals_by_id:
            proposals_by_id[prop.proposal_id] = prop

    # 1. Inspect collector & validation errors
    for bundle in bundles:
        for err in bundle.errors:
            _add(_classify_error_anomaly(err, requested_season))

        # 2. Inspect club names across clubs, standings, matches for unknown_club / probable_alias
        observed_club_refs: list[tuple[str, str, str, str]] = []
        for c in bundle.clubs:
            observed_club_refs.append((c.name, c.dedupe_key, c.url, "club"))
        for st in bundle.standings:
            observed_club_refs.append((st.club_name, st.dedupe_key, st.url, "standing"))
        for m in bundle.matches:
            observed_club_refs.append((m.home_club_name, m.dedupe_key, m.url, "match"))
            observed_club_refs.append((m.away_club_name, m.dedupe_key, m.url, "match"))

        for raw_name, dedupe_key, url, ent in observed_club_refs:
            res = reg.resolve(raw_name)
            if res.matched and not reg.is_pending_alias(raw_name):
                continue
            suggestion = suggest_probable_club_alias(raw_name, registry=reg)
            if suggestion is not None:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("probable_alias", bundle.season, bundle.source, f"{suggestion['normalized_alias']}->{suggestion['candidate_slug']}"),
                        season=bundle.season,
                        entity_type="club",
                        anomaly_type="probable_alias",
                        dedupe_key=dedupe_key,
                        source=bundle.source,
                        title=f"Alias probable : « {raw_name} » → {suggestion['candidate_name']}",
                        description=(
                            f"La source {bundle.source} utilise le libellé « {raw_name} » "
                            f"(normalisé : `{suggestion['normalized_alias']}`), proche du club canonique "
                            f"{suggestion['candidate_name']} (`{suggestion['candidate_slug']}`). "
                            "Validation humaine requise — aucune fusion automatique."
                        ),
                        confidence=suggestion["confidence"],
                        evidence=[
                            {
                                "kind": "alias_similarity",
                                "raw_name": raw_name,
                                "normalized_alias": suggestion["normalized_alias"],
                                "candidate_slug": suggestion["candidate_slug"],
                                "matched_against": suggestion["matched_against"],
                                "entity_origin": ent,
                                "url": url,
                            }
                        ],
                        suggested_action={
                            "action": "validate_alias",
                            "raw_alias": raw_name,
                            "normalized_alias": suggestion["normalized_alias"],
                            "target_canonical_slug": suggestion["candidate_slug"],
                            "never_auto_merge": True,
                        },
                    )
                )
            elif res.is_unknown:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("unknown_club", bundle.season, bundle.source, res.normalized_key or raw_name),
                        season=bundle.season,
                        entity_type="club",
                        anomaly_type="unknown_club",
                        dedupe_key=dedupe_key,
                        source=bundle.source,
                        title=f"Club inconnu : « {raw_name} »",
                        description=(
                            f"Le libellé « {raw_name} » provenant de {bundle.source} ne correspond à aucun "
                            "club canonique ni alias approuvé."
                        ),
                        confidence=0.92,
                        evidence=[{"kind": "unmatched_club_label", "raw_name": raw_name, "url": url}],
                        suggested_action={"action": "attach_alias_or_create_canonical", "never_auto_merge": True},
                    )
                )

        # 3. Potential duplicate clubs within same bundle
        seen_club_names: list[tuple[str, str]] = []
        for c in bundle.clubs:
            for prev_slug, prev_name in seen_club_names:
                if prev_slug != c.canonical_slug:
                    sim = _name_similarity(prev_name, c.name)
                    if sim >= 0.72:
                        pair = sorted([prev_slug, c.canonical_slug])
                        _add(
                            AnomalyProposal(
                                proposal_id=_make_proposal_id("potential_duplicate", bundle.season, bundle.source, f"{pair[0]}|{pair[1]}"),
                                season=bundle.season,
                                entity_type="club",
                                anomaly_type="potential_duplicate",
                                dedupe_key=f"club:{bundle.season}:{pair[0]}",
                                source=bundle.source,
                                title=f"Doublon potentiel : « {prev_name} » et « {c.name} »",
                                description=(
                                    f"Deux clubs distincts ({prev_slug} et {c.canonical_slug}) présentent une similarité "
                                    f"élevée ({round(sim * 100)}%). Vérification humaine requise ; aucune fusion automatique."
                                ),
                                confidence=sim,
                                evidence=[
                                    {"kind": "club_pair", "slug_a": prev_slug, "name_a": prev_name, "slug_b": c.canonical_slug, "name_b": c.name}
                                ],
                                suggested_action={"action": "review_alias_attachment", "never_auto_merge": True},
                            )
                        )
            seen_club_names.append((c.canonical_slug, c.name))

        # 4. Players: unknown_player & potential_duplicate
        players_by_club_norm: dict[tuple[str, str], list[PlayerRecord]] = defaultdict(list)
        for p in bundle.players:
            club_res = reg.resolve(p.club_name or p.club_slug)
            is_unverified = (not p.club_ownership_verified) or not (p.ownership_note or "").strip()
            is_unknown_identity = (
                known_players_set is not None and p.dedupe_key not in known_players_set
            ) or club_res.is_unknown
            if is_unverified or is_unknown_identity:
                reason = (
                    "Club ou appartenance non vérifiée"
                    if is_unverified or club_res.is_unknown
                    else "Joueur absent du référentiel canonique"
                )
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("unknown_player", p.season, p.source, p.dedupe_key),
                        season=p.season,
                        entity_type="player",
                        anomaly_type="unknown_player",
                        dedupe_key=p.dedupe_key,
                        source=p.source,
                        title=f"Joueur à vérifier : {p.full_name} ({p.club_name})",
                        description=f"{reason} (source : {p.source}).",
                        confidence=0.87 if is_unverified else 0.79,
                        evidence=[
                            {
                                "kind": "player_record",
                                "full_name": p.full_name,
                                "club_slug": p.club_slug,
                                "club_ownership_verified": p.club_ownership_verified,
                                "season_verified": p.season_verified,
                                "url": p.url,
                            }
                        ],
                        suggested_action={"action": "verify_player_identity_and_club"},
                    )
                )
            sig = player_token_signature(p.full_name) or strip_accents_and_punct(p.full_name)
            players_by_club_norm[(p.club_slug, sig)].append(p)

        for (club_slug, norm_name), dupes in players_by_club_norm.items():
            if len(dupes) > 1:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("potential_duplicate", bundle.season, bundle.source, f"player:{club_slug}:{norm_name}"),
                        season=bundle.season,
                        entity_type="player",
                        anomaly_type="potential_duplicate",
                        dedupe_key=dupes[0].dedupe_key,
                        source=bundle.source,
                        title=f"Doublon joueur potentiel : {dupes[0].full_name} ({club_slug})",
                        description=f"{len(dupes)} entrées normalisées (ordre prénom/nom inclus) détectées pour « {dupes[0].full_name} ».",
                        confidence=0.89,
                        evidence=[{"kind": "player_duplicates", "count": len(dupes), "names": [d.full_name for d in dupes], "urls": [d.url for d in dupes]}],
                        suggested_action={"action": "deduplicate_player_manually", "never_auto_merge": True},
                    )
                )

        # 5. Direct match status/date reliability checks even without pre-populated errors
        for m in bundle.matches:
            if m.season != requested_season:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("stale_season_data", requested_season, m.source, m.dedupe_key),
                        season=requested_season,
                        entity_type="match",
                        anomaly_type="stale_season_data",
                        dedupe_key=m.dedupe_key,
                        source=m.source,
                        title=f"Rencontre d'une autre saison ({m.season} ≠ {requested_season})",
                        description=f"{m.home_club_name} vs {m.away_club_name} étiqueté saison {m.season}.",
                        confidence=0.97,
                        evidence=[{"kind": "match_season", "record_season": m.season, "requested_season": requested_season, "url": m.url}],
                        suggested_action={"action": "quarantine_old_season_record"},
                    )
                )
            if (
                m.status == "unknown"
                or (m.status == "finished" and (m.home_score is None or m.away_score is None))
                or (m.status in {"scheduled", "postponed", "cancelled"} and (m.home_score is not None or m.away_score is not None))
                or (not m.season_verified)
            ):
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("unreliable_match_status", m.season, m.source, m.dedupe_key),
                        season=m.season,
                        entity_type="match",
                        anomaly_type="unreliable_match_status",
                        dedupe_key=m.dedupe_key,
                        source=m.source,
                        title=f"Statut ou fiabilité match incertaine : {m.home_club_name} – {m.away_club_name}",
                        description=f"Statut={m.status}, score={m.home_score}-{m.away_score}, season_verified={m.season_verified}.",
                        confidence=0.88,
                        evidence=[{"kind": "match_status", "status": m.status, "home_score": m.home_score, "away_score": m.away_score, "url": m.url}],
                        suggested_action={"action": "route_to_arbitration_center"},
                    )
                )

    # 5b. Cross-club same-name / swapped-token player conflict check across bundles (never auto-merged)
    cross_club_players: dict[tuple[str, str], list[PlayerRecord]] = defaultdict(list)
    for bundle in bundles:
        for p in bundle.players:
            if p.validation_status == ValidationStatus.REJECTED:
                continue
            sig_p = player_token_signature(p.full_name)
            if sig_p and (len(sig_p.split()) >= 2 or len(sig_p) >= 5):
                cross_club_players[(p.season, sig_p)].append(p)
    for (p_season, norm_p), p_group in cross_club_players.items():
        clubs_involved = sorted({p.club_slug for p in p_group if p.club_slug})
        if len(clubs_involved) > 1:
            _add(
                AnomalyProposal(
                    proposal_id=_make_proposal_id("potential_duplicate", p_season, "cross_club", norm_p),
                    season=p_season,
                    entity_type="player",
                    anomaly_type="potential_duplicate",
                    dedupe_key=p_group[0].dedupe_key,
                    source=", ".join(sorted({p.source for p in p_group})),
                    title=f"Homonyme ou transfert joueur potentiel : {p_group[0].full_name}",
                    description=(
                        f"Le joueur « {p_group[0].full_name} » apparaît dans plusieurs clubs "
                        f"({', '.join(clubs_involved)}) pour la saison {p_season}. "
                        "Arbitrage humain requis ; aucune fusion automatique."
                    ),
                    confidence=0.86,
                    evidence=[
                        {
                            "kind": "cross_club_player_conflict",
                            "normalized_name": norm_p,
                            "clubs": clubs_involved,
                            "sources": sorted({p.source for p in p_group}),
                        }
                    ],
                    suggested_action={"action": "review_cross_club_player_identity", "never_auto_merge": True},
                )
            )

    # 6. Cross-source score, date & player stat discrepancies from reconciliation report
    if report is not None:
        for diff in report.discrepancies:
            if diff.entity_type == "match" and diff.field_name in {"home_score", "away_score", "status"}:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("divergent_score", diff.season, f"{diff.primary_source}|{diff.secondary_source}", f"{diff.dedupe_key}:{diff.field_name}"),
                        season=diff.season,
                        entity_type="match",
                        anomaly_type="divergent_score",
                        dedupe_key=diff.dedupe_key,
                        source=f"{diff.primary_source} vs {diff.secondary_source}",
                        title=f"Score divergent : {diff.dedupe_key} ({diff.field_name})",
                        description=(
                            f"{diff.primary_source} indique {diff.field_name}={diff.primary_value} "
                            f"tandis que {diff.secondary_source} indique {diff.secondary_value}. "
                            "Arbitrage humain requis."
                        ),
                        confidence=0.99,
                        evidence=[
                            {
                                "kind": "cross_source_discrepancy",
                                "field_name": diff.field_name,
                                "primary_source": diff.primary_source,
                                "primary_value": diff.primary_value,
                                "secondary_source": diff.secondary_source,
                                "secondary_value": diff.secondary_value,
                                "discrepancy_key": diff.deduplication_key(),
                            }
                        ],
                        suggested_action={"action": "open_match_arbitration", "requires_human_arbitration": True},
                    )
                )
            elif diff.entity_type == "match" and diff.field_name == "kickoff_date":
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("divergent_date", diff.season, f"{diff.primary_source}|{diff.secondary_source}", f"{diff.dedupe_key}:{diff.field_name}"),
                        season=diff.season,
                        entity_type="match",
                        anomaly_type="divergent_date",
                        dedupe_key=diff.dedupe_key,
                        source=f"{diff.primary_source} vs {diff.secondary_source}",
                        title=f"Date divergente : {diff.dedupe_key}",
                        description=(
                            f"{diff.primary_source} indique {diff.primary_value} "
                            f"tandis que {diff.secondary_source} indique {diff.secondary_value}. "
                            "Arbitrage humain requis."
                        ),
                        confidence=0.95,
                        evidence=[
                            {
                                "kind": "cross_source_discrepancy",
                                "field_name": diff.field_name,
                                "primary_source": diff.primary_source,
                                "primary_value": diff.primary_value,
                                "secondary_source": diff.secondary_source,
                                "secondary_value": diff.secondary_value,
                                "discrepancy_key": diff.deduplication_key(),
                            }
                        ],
                        suggested_action={"action": "open_match_arbitration", "requires_human_arbitration": True},
                    )
                )
            elif diff.entity_type == "player" and diff.field_name in {"stats_goals", "stats_assists"}:
                _add(
                    AnomalyProposal(
                        proposal_id=_make_proposal_id("contradictory_player_stat", diff.season, f"{diff.primary_source}|{diff.secondary_source}", f"{diff.dedupe_key}:{diff.field_name}"),
                        season=diff.season,
                        entity_type="player",
                        anomaly_type="contradictory_player_stat",
                        dedupe_key=diff.dedupe_key,
                        source=f"{diff.primary_source} vs {diff.secondary_source}",
                        title=f"Statistique joueur contradictoire : {diff.dedupe_key} ({diff.field_name})",
                        description=(
                            f"{diff.primary_source} indique {diff.field_name}={diff.primary_value} "
                            f"tandis que {diff.secondary_source} indique {diff.secondary_value}. "
                            "Vérification humaine requise."
                        ),
                        confidence=0.92,
                        evidence=[
                            {
                                "kind": "cross_source_discrepancy",
                                "field_name": diff.field_name,
                                "primary_source": diff.primary_source,
                                "primary_value": diff.primary_value,
                                "secondary_source": diff.secondary_source,
                                "secondary_value": diff.secondary_value,
                                "discrepancy_key": diff.deduplication_key(),
                            }
                        ],
                        suggested_action={"action": "verify_player_stats", "requires_human_arbitration": True},
                    )
                )

    return sorted(proposals_by_id.values(), key=lambda p: (-p.confidence, p.anomaly_type, p.proposal_id))
