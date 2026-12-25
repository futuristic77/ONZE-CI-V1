"""Deduplication, history versioning, cross-source comparison, and anti-auto-publish guard."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
import json
from typing import Any, Iterable, Sequence

from onze_scraper.canonical import player_token_signature, strip_accents_and_punct
from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
    resolve_governance_state,
    resolve_season_status,
)
from onze_scraper.editorial_decisions import EditorialDecision, apply_editorial_decisions
from onze_scraper.validation import (
    cross_check_standings_vs_matches,
    validate_match_records,
    validate_standing_records,
)


SOURCE_PRIORITY_RANK: dict[str, int] = {
    "club_official_site": SourcePriority.OFFICIAL_CLUB_SITE.value,
    "afad": SourcePriority.AFAD_CLUB_PORTAL.value,
    "10namic": SourcePriority.LEAGUE_COMPETITION_HUB.value,
    "gsa": SourcePriority.LEAGUE_COMPETITION_HUB.value + 1,
    "sofascore": SourcePriority.SECONDARY_CONTROL_API.value,
    "api_football": SourcePriority.SECONDARY_CONTROL_API.value,
}


SOURCE_AUTHORITY_POLICY: dict[str, dict[str, float]] = {
    "human_arbitration": {"club": 1.00, "player": 1.00, "match": 1.00, "standing": 1.00},
    "club_official_site": {"club": 0.95, "player": 0.95, "match": 0.85, "standing": 0.70},
    "10namic": {"club": 0.85, "player": 0.70, "match": 0.90, "standing": 0.90},
    "gsa": {"club": 0.75, "player": 0.65, "match": 0.82, "standing": 0.84},
    "afad": {"club": 0.75, "player": 0.95, "match": 0.80, "standing": 0.75},
    "asec": {"club": 0.75, "player": 0.95, "match": 0.80, "standing": 0.75},
    "sofascore": {"club": 0.00, "player": 0.00, "match": 0.00, "standing": 0.00},
}


def get_source_rank(source: str) -> int:
    if source.startswith("club_site:"):
        return SourcePriority.OFFICIAL_CLUB_SITE.value
    return SOURCE_PRIORITY_RANK.get(source, 5)


def get_authority_weight(source: str, entity_type: str, *, club_slug: str | None = None) -> float:
    if source.startswith("club_site:"):
        base_policy = SOURCE_AUTHORITY_POLICY["club_official_site"]
        weight = base_policy.get(entity_type, 0.80)
        site_slug = source.split(":", 1)[1] if ":" in source else ""
        if club_slug and site_slug == club_slug:
            return min(0.98, weight + 0.03)
        return weight
    if source == "afad" and club_slug == "afad-plateau":
        return 0.95
    if source == "asec" and club_slug == "asec-mimosas":
        return 0.95
    if source in SOURCE_AUTHORITY_POLICY:
        return SOURCE_AUTHORITY_POLICY[source].get(entity_type, 0.70)
    return 0.60


def recommend_authority_source(
    primary_source: str,
    secondary_source: str,
    entity_type: str,
    dedupe_key: str,
) -> dict[str, Any]:
    """
    Advisory policy recommendation only: NEVER auto-resolves discrepancies and NEVER uses 'newest wins'.
    Human editorial arbitration always remains authoritative (weight=1.00).
    """
    club_slug: str | None = None
    parts = dedupe_key.split(":")
    if entity_type in {"standing", "club", "player"} and len(parts) >= 3:
        club_slug = parts[2]
    w_primary = get_authority_weight(primary_source, entity_type, club_slug=club_slug)
    w_secondary = get_authority_weight(secondary_source, entity_type, club_slug=club_slug)
    recommended = primary_source if w_primary >= w_secondary else secondary_source
    return {
        "recommended_source": recommended,
        "primary_weight": round(w_primary, 2),
        "secondary_weight": round(w_secondary, 2),
        "rule": "authority_hierarchy_advisory_never_newest_wins",
        "auto_resolved": False,
        "requires_human_arbitration": True,
    }


@dataclass(slots=True)
class ReconciliationReport:
    bundles: list[CollectionBundle]
    discrepancies: list[DiscrepancyRecord] = field(default_factory=list)
    duplicates_collapsed: int = 0
    rejected_count: int = 0
    divergent_count: int = 0
    pending_review_count: int = 0
    validated_count: int = 0
    anomalies_count: int = 0
    season_summary: dict[str, Any] = field(default_factory=dict)
    source_outcomes: dict[str, dict[str, Any]] = field(default_factory=dict)
    freshness_summary: dict[str, Any] = field(default_factory=dict)
    cadence_summary: dict[str, Any] = field(default_factory=dict)
    alerts: list[dict[str, Any]] = field(default_factory=list)


def _record_richness_score(item: object) -> tuple[int, int, int]:
    """Deterministic tie-break preferring season-verified, non-rejected, metadata-rich records."""
    verified = 1 if getattr(item, "season_verified", False) else 0
    not_rejected = 0 if getattr(item, "validation_status", None) == ValidationStatus.REJECTED else 1
    non_null_fields = sum(
        1
        for k, v in vars(item).items()
        if v is not None and v != "" and not k.startswith("_")
    ) if hasattr(item, "__dict__") else 0
    return (verified, not_rejected, non_null_fields)


def deduplicate_bundle(bundle: CollectionBundle) -> tuple[CollectionBundle, int]:
    """
    Collapse duplicate records inside a single collection bundle by `(dedupe_key)`
    while keeping the richer / season-verified deterministic occurrence and counting collapsed dupes.
    """
    collapsed = 0

    def _dedupe_list(items: list, key_fn) -> list:
        nonlocal collapsed
        seen_idx: dict[object, int] = {}
        out: list = []
        for item in items:
            k = key_fn(item)
            if k in seen_idx:
                collapsed += 1
                existing_idx = seen_idx[k]
                if _record_richness_score(item) > _record_richness_score(out[existing_idx]):
                    out[existing_idx] = item
                continue
            seen_idx[k] = len(out)
            out.append(item)
        return out

    bundle.snapshots = _dedupe_list(bundle.snapshots, lambda s: (s.source, s.url, s.content_hash))
    bundle.clubs = _dedupe_list(bundle.clubs, lambda c: c.dedupe_key)
    bundle.players = _dedupe_list(bundle.players, lambda p: p.dedupe_key)
    bundle.matches = _dedupe_list(bundle.matches, lambda m: m.dedupe_key)
    bundle.standings = _dedupe_list(bundle.standings, lambda s: s.dedupe_key)
    return bundle, collapsed


def _extract_comparable_field(obj: object, field_name: str) -> Any:
    if field_name == "kickoff_date":
        raw_dt = getattr(obj, "kickoff_at", None)
        if isinstance(raw_dt, str) and len(raw_dt) >= 10 and raw_dt[4:5] == "-" and raw_dt[7:8] == "-":
            return raw_dt[:10]
        return None
    if field_name in {"stats_goals", "stats_assists"}:
        stats = getattr(obj, "stats_json", None)
        if isinstance(stats, dict):
            stat_key = "goals" if field_name == "stats_goals" else "assists"
            val = stats.get(stat_key)
            if isinstance(val, int) and not isinstance(val, bool):
                return val
        return None
    return getattr(obj, field_name, None)


def _compare_fields(
    *,
    season: str,
    entity_type: str,
    dedupe_key: str,
    primary_source: str,
    primary_obj: object,
    secondary_source: str,
    secondary_obj: object,
    fields: Iterable[str],
) -> list[DiscrepancyRecord]:
    diffs: list[DiscrepancyRecord] = []
    for field_name in fields:
        v1 = _extract_comparable_field(primary_obj, field_name)
        v2 = _extract_comparable_field(secondary_obj, field_name)
        # Only flag genuine conflict when BOTH sources provide non-null values that disagree
        if v1 is not None and v2 is not None and v1 != v2:
            severity = "blocking" if field_name in {
                "points",
                "played",
                "won",
                "drawn",
                "lost",
                "goals_for",
                "goals_against",
                "home_score",
                "away_score",
                "status",
                "matchday",
                "club_slug",
            } else "warning"
            advisory = recommend_authority_source(
                primary_source,
                secondary_source,
                entity_type,
                dedupe_key,
            )
            diffs.append(
                DiscrepancyRecord(
                    season=season,
                    entity_type=entity_type,
                    dedupe_key=dedupe_key,
                    field_name=field_name,
                    primary_source=primary_source,
                    primary_value=str(v1),
                    secondary_source=secondary_source,
                    secondary_value=str(v2),
                    severity=severity,
                    blocks_publication=True,
                    resolution_notes=json.dumps({"authority_advisory": advisory}, ensure_ascii=False),
                )
            )
    return diffs


def reconcile_bundles(
    bundles: list[CollectionBundle],
    *,
    auto_validate_uncontested: bool = False,
    editorial_decisions: Sequence[EditorialDecision] | None = None,
) -> ReconciliationReport:
    """
    Deduplicate per bundle, apply explicitly approved editorial decisions (if provided),
    validate standing math & match consistency, compare records across independent sources,
    flag divergences, and enforce the anti-auto-publish rule:
    - Any record rejected by ownership guard, season contradiction, or math/match anomaly stays REJECTED.
    - Any record with cross-source divergence is marked DIVERGENT (`blocks_publication=True`).
    - Uncontested single-source records stay PENDING by default (staging review required)
      unless validated by an explicit editorial decision or `auto_validate_uncontested=True`
      (when verified by 2+ agreeing sources AND `season_verified=True`).
    """
    total_collapsed = 0
    deduped_bundles: list[CollectionBundle] = []
    for bundle in bundles:
        deduped, count = deduplicate_bundle(bundle)
        deduped_bundles.append(deduped)
        total_collapsed += count

    if editorial_decisions:
        apply_editorial_decisions(deduped_bundles, editorial_decisions)

    for deduped in deduped_bundles:
        validate_standing_records(deduped.standings, deduped.errors)
        validate_match_records(deduped.matches, deduped.errors)
        cross_check_standings_vs_matches(deduped.standings, deduped.matches, deduped.errors)

    discrepancies: list[DiscrepancyRecord] = []
    seen_discrepancy_keys: set[str] = set()

    def _add_discrepancies(candidates: list[DiscrepancyRecord]) -> None:
        for d in candidates:
            d_key = d.deduplication_key()
            if d_key not in seen_discrepancy_keys:
                seen_discrepancy_keys.add(d_key)
                discrepancies.append(d)

    def _reconcile_entity_group(
        records: list,
        entity_type: str,
        fields_to_compare: tuple[str, ...],
        *,
        is_rejected_fn=None,
    ) -> None:
        by_key: dict[str, list] = defaultdict(list)
        for rec in records:
            rejected = rec.validation_status == ValidationStatus.REJECTED or bool(
                getattr(rec, "quarantine_reason", None)
            )
            if rejected or (is_rejected_fn and is_rejected_fn(rec)):
                rec.validation_status = ValidationStatus.REJECTED
                continue
            by_key[rec.dedupe_key].append(rec)

        for dedupe_key, group in by_key.items():
            if len(group) == 1:
                rec0 = group[0]
                if rec0.validation_status != ValidationStatus.REJECTED:
                    if getattr(rec0, "editorial_decision_id", None) and getattr(rec0, "season_verified", False):
                        rec0.validation_status = ValidationStatus.VALIDATED
                    else:
                        rec0.validation_status = ValidationStatus.PENDING
                continue

            ordered = sorted(group, key=lambda r: get_source_rank(r.source))
            primary = ordered[0]
            group_diffs: list[DiscrepancyRecord] = []
            for secondary in ordered[1:]:
                p_det = getattr(primary, "detected_season", None)
                s_det = getattr(secondary, "detected_season", None)
                p_st = resolve_season_status(primary)
                s_st = resolve_season_status(secondary)
                if (p_det is not None and s_det is not None and p_det != s_det) or (
                    "conflicting" in {p_st, s_st} and (p_st == "verified" or s_st == "verified")
                ):
                    advisory = recommend_authority_source(
                        primary.source,
                        secondary.source,
                        entity_type,
                        dedupe_key,
                    )
                    group_diffs.append(
                        DiscrepancyRecord(
                            season=primary.season,
                            entity_type=entity_type,
                            dedupe_key=dedupe_key,
                            field_name="detected_season",
                            primary_source=primary.source,
                            primary_value=p_det or p_st,
                            secondary_source=secondary.source,
                            secondary_value=s_det or s_st,
                            severity="blocking",
                            blocks_publication=True,
                            resolution_notes=json.dumps({"authority_advisory": advisory}, ensure_ascii=False),
                        )
                    )
                group_diffs.extend(
                    _compare_fields(
                        season=primary.season,
                        entity_type=entity_type,
                        dedupe_key=dedupe_key,
                        primary_source=primary.source,
                        primary_obj=primary,
                        secondary_source=secondary.source,
                        secondary_obj=secondary,
                        fields=fields_to_compare,
                    )
                )

            if group_diffs:
                _add_discrepancies(group_diffs)
                for rec in group:
                    if (
                        getattr(rec, "editorial_decision_id", None)
                        and rec.validation_status == ValidationStatus.VALIDATED
                        and bool(getattr(rec, "season_verified", False))
                    ):
                        # Protect human editorial arbitration from being overwritten by a diverging
                        # un-arbitrated secondary observation, while preserving the open discrepancy
                        # history and logging an explicit audit trail marker.
                        b = bundle_by_source.get(rec.source)
                        if b is not None:
                            b.errors.append(
                                ErrorLogRecord(
                                    source=rec.source,
                                    url=rec.url,
                                    stage="reconcile",
                                    error_type="EditorialArbitrationProtected",
                                    error_message=(
                                        f"Human decision {rec.editorial_decision_id} on {dedupe_key} "
                                        "preserved despite new cross-source discrepancy."
                                    ),
                                    context={
                                        "dedupe_key": dedupe_key,
                                        "decision_id": rec.editorial_decision_id,
                                        "discrepancies": [d.field_name for d in group_diffs],
                                    },
                                )
                            )
                        continue
                    rec.validation_status = ValidationStatus.DIVERGENT
            else:
                all_season_verified = all(bool(getattr(r, "season_verified", False)) for r in group)
                any_editorial = any(bool(getattr(r, "editorial_decision_id", None)) for r in group)
                for rec in group:
                    rec_verified = bool(getattr(rec, "season_verified", False))
                    if any_editorial and rec_verified:
                        rec.validation_status = ValidationStatus.VALIDATED
                    elif (
                        auto_validate_uncontested
                        and len({r.source for r in group}) >= 2
                        and all_season_verified
                    ):
                        rec.validation_status = ValidationStatus.VALIDATED
                    else:
                        rec.validation_status = ValidationStatus.PENDING

    all_standings: list[StandingRecord] = [s for b in deduped_bundles for s in b.standings]
    all_matches: list[MatchRecord] = [m for b in deduped_bundles for m in b.matches]
    all_players: list[PlayerRecord] = [p for b in deduped_bundles for p in b.players]
    all_clubs: list[ClubRecord] = [c for b in deduped_bundles for c in b.clubs]

    # Guard against auto-merging ambiguous match fixtures lacking a confirmed matchday
    pair_groups: dict[tuple[str, str, str], list[MatchRecord]] = defaultdict(list)
    bundle_by_source: dict[str, CollectionBundle] = {b.source: b for b in deduped_bundles}
    ambiguous_match_keys: set[str] = set()
    for m in all_matches:
        pair_groups[(m.season, m.home_club_slug, m.away_club_slug)].append(m)
    for (m_season, home_slug, away_slug), group_matches in pair_groups.items():
        has_missing_md = any(m.matchday is None for m in group_matches)
        if has_missing_md and len(group_matches) > 1:
            for m in group_matches:
                if m.matchday is None:
                    ambiguous_match_keys.add(m.dedupe_key)
                    b = bundle_by_source.get(m.source)
                    if b is not None:
                        b.errors.append(
                            ErrorLogRecord(
                                source=m.source,
                                url=m.url,
                                stage="reconcile",
                                error_type="MatchAmbiguousIdentity",
                                error_message=(
                                    f"Ambiguous fixture identity for {home_slug} vs {away_slug} "
                                    f"({m_season}): missing matchday across {len(group_matches)} observations; "
                                    "kept pending human review."
                                ),
                                context={"dedupe_key": m.dedupe_key, "home": home_slug, "away": away_slug},
                            )
                        )

    _reconcile_entity_group(
        all_standings,
        "standing",
        ("rank", "played", "won", "drawn", "lost", "goals_for", "goals_against", "points"),
    )
    _reconcile_entity_group(
        all_matches,
        "match",
        ("status", "home_score", "away_score", "matchday", "kickoff_date"),
    )
    for m in all_matches:
        if m.dedupe_key in ambiguous_match_keys and m.validation_status == ValidationStatus.VALIDATED:
            m.validation_status = ValidationStatus.PENDING
    _reconcile_entity_group(
        all_players,
        "player",
        ("club_slug", "shirt_number", "position_code", "stats_goals", "stats_assists"),
        is_rejected_fn=lambda p: (not p.club_ownership_verified) or p.validation_status == ValidationStatus.REJECTED,
    )
    # Detect cross-club same-name / swapped-token player collisions without ever auto-merging or mutating club_slug
    players_by_season_sig: dict[tuple[str, str], list[PlayerRecord]] = defaultdict(list)
    for p in all_players:
        if p.validation_status == ValidationStatus.REJECTED:
            continue
        sig = player_token_signature(p.full_name)
        if sig and (len(sig.split()) >= 2 or len(sig) >= 5):
            players_by_season_sig[(p.season, sig)].append(p)
    for (p_season, sig), name_group in players_by_season_sig.items():
        distinct_clubs = sorted({p.club_slug for p in name_group if p.club_slug})
        if len(distinct_clubs) > 1:
            for p in name_group:
                if not getattr(p, "editorial_decision_id", None) and p.validation_status == ValidationStatus.VALIDATED:
                    p.validation_status = ValidationStatus.PENDING
                b = bundle_by_source.get(p.source)
                if b is not None:
                    b.errors.append(
                        ErrorLogRecord(
                            source=p.source,
                            url=p.url,
                            stage="reconcile",
                            error_type="PlayerIdentityConflict",
                            error_message=(
                                f"Cross-club player identity conflict for '{p.full_name}' "
                                f"({p_season}): observed across clubs {distinct_clubs}; "
                                "kept separate pending human arbitration."
                            ),
                            context={
                                "dedupe_key": p.dedupe_key,
                                "normalized_name": sig,
                                "clubs": distinct_clubs,
                            },
                        )
                    )
    _reconcile_entity_group(
        all_clubs,
        "club",
        ("name", "city", "stadium"),
    )

    all_records = [*all_standings, *all_matches, *all_players, *all_clubs]
    for rec in all_records:
        rec.governance_origin = resolve_governance_state(rec)

    report = ReconciliationReport(
        bundles=deduped_bundles,
        discrepancies=discrepancies,
        duplicates_collapsed=total_collapsed,
        rejected_count=sum(1 for r in all_records if r.validation_status == ValidationStatus.REJECTED),
        divergent_count=sum(1 for r in all_records if r.validation_status == ValidationStatus.DIVERGENT),
        pending_review_count=sum(1 for r in all_records if r.validation_status == ValidationStatus.PENDING),
        validated_count=sum(1 for r in all_records if r.validation_status == ValidationStatus.VALIDATED),
    )
    return report


def can_publish_to_production(
    record: ClubRecord | PlayerRecord | MatchRecord | StandingRecord,
    discrepancies: list[DiscrepancyRecord],
    *,
    pending_alias_slugs: set[str] | frozenset[str] = frozenset(),
    open_anomaly_keys: set[str] | frozenset[str] = frozenset(),
    ambiguous_match_keys: set[str] | frozenset[str] = frozenset(),
    ambiguous_player_keys: set[str] | frozenset[str] = frozenset(),
) -> bool:
    """
    Strict publication gate: NEVER auto-publish contradictory, rejected, quarantined,
    season-unverified, mathematically inconsistent, alias-pending, or ownership-unverified data.
    Blocking discrepancies cannot be bypassed by setting resolution_status='ignored'.
    """
    from onze_scraper.prevalidation import evaluate_record_publication_readiness

    decision = evaluate_record_publication_readiness(
        record,
        discrepancies,
        pending_alias_slugs=pending_alias_slugs,
        open_anomaly_keys=open_anomaly_keys,
        ambiguous_match_keys=ambiguous_match_keys,
        ambiguous_player_keys=ambiguous_player_keys,
    )
    return decision.publish_eligible
