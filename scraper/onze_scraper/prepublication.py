"""Reproducible prepublication simulation & dated manifest generator for ONZE CI (Phase 3.30).

Strict safety rules:
- Strictly read-only on isolated Supabase STAGING (`rolpapzbszmfdhrfqkfy`) or local dry-run reports.
- ZERO writes to STAGING, ZERO contact with Production (`nbstkcvovldxjqddvrvn`), ZERO real publication.
- API-Football completely excluded.
- Never writes secrets, tokens, or DSNs into manifest artifacts.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import ssl
import sys
from typing import Any, Callable, Mapping, Sequence
import urllib.parse
import urllib.request

from onze_scraper.canonical import (
    CANONICAL_CLUBS,
    DynamicAliasRegistry,
    compute_payload_hash,
    compute_sha256,
    strip_accents_and_punct,
)
from onze_scraper.contracts import (
    ClubRecord,
    DiscrepancyRecord,
    MatchRecord,
    PlayerRecord,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.env_loader import load_server_env
from onze_scraper.prevalidation import (
    BLOCKING_REASON_LABELS,
    PrevalidationDecision,
    evaluate_bundle_prevalidation,
    evaluate_record_publication_readiness,
)

EXPECTED_STAGING_PROJECT_REF = "rolpapzbszmfdhrfqkfy"
FORBIDDEN_PRODUCTION_PROJECT_REF = "nbstkcvovldxjqddvrvn"


def _deterministic_generated_at(override: str | None = None) -> str:
    if override:
        return override
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _parse_validation_status(raw: Any) -> ValidationStatus:
    val = str(raw or "pending").strip().lower()
    if val == "validated":
        return ValidationStatus.VALIDATED
    if val == "divergent":
        return ValidationStatus.DIVERGENT
    if val == "rejected":
        return ValidationStatus.REJECTED
    if val == "promoted":
        return ValidationStatus.PROMOTED
    return ValidationStatus.PENDING


def _row_to_match_record(row: Mapping[str, Any], season: str) -> MatchRecord:
    hs = row.get("home_score")
    aws = row.get("away_score")
    return MatchRecord(
        source=str(row.get("source") or "10namic"),
        url=str(row.get("url") or "https://10namic.ci/competitions/ligue-1"),
        season=str(row.get("season") or season),
        matchday=int(row["matchday"]) if row.get("matchday") is not None else None,
        home_club_slug=str(row.get("home_club_slug") or ""),
        home_club_name=str(row.get("home_club_name") or ""),
        away_club_slug=str(row.get("away_club_slug") or ""),
        away_club_name=str(row.get("away_club_name") or ""),
        status=str(row.get("status") or "unknown"),
        home_score=int(hs) if hs is not None else None,
        away_score=int(aws) if aws is not None else None,
        kickoff_at=str(row.get("kickoff_at")) if row.get("kickoff_at") else None,
        kickoff_time_label=str(row.get("kickoff_time_label")) if row.get("kickoff_time_label") else None,
        venue=str(row.get("venue")) if row.get("venue") else None,
        dedupe_key=str(row.get("dedupe_key") or ""),
        payload_hash=str(row.get("payload_hash") or compute_payload_hash({"id": row.get("dedupe_key")})),
        collected_at=str(row.get("collected_at") or _deterministic_generated_at()),
        validation_status=_parse_validation_status(row.get("validation_status")),
        raw_snapshot_hash=str(row.get("raw_snapshot_id") or "") or None,
        season_verified=bool(row.get("season_verified", False)),
        detected_season=str(row.get("detected_season")) if row.get("detected_season") else None,
        season_status="verified"
        if row.get("season_verified") is True
        else ("conflicting" if row.get("detected_season") and str(row.get("detected_season")) != str(row.get("season") or season) else ("inferred" if row.get("detected_season") == str(row.get("season") or season) else "unknown")),
        quarantine_reason=str(row.get("quarantine_reason")) if row.get("quarantine_reason") else None,
        editorial_decision_id=str(row.get("editorial_decision_id")) if row.get("editorial_decision_id") else None,
    )


def _row_to_player_record(row: Mapping[str, Any], season: str) -> PlayerRecord:
    sn = row.get("shirt_number")
    return PlayerRecord(
        source=str(row.get("source") or "afad"),
        url=str(row.get("url") or "https://afad.ci/"),
        season=str(row.get("season") or season),
        club_slug=str(row.get("club_slug") or ""),
        club_name=str(row.get("club_name") or ""),
        full_name=str(row.get("full_name") or ""),
        dedupe_key=str(row.get("dedupe_key") or ""),
        payload_hash=str(row.get("payload_hash") or compute_payload_hash({"id": row.get("dedupe_key")})),
        club_ownership_verified=bool(row.get("club_ownership_verified", False)),
        collected_at=str(row.get("collected_at") or _deterministic_generated_at()),
        validation_status=_parse_validation_status(row.get("validation_status")),
        ownership_note=str(row.get("ownership_note")) if row.get("ownership_note") else None,
        shirt_number=int(sn) if sn is not None else None,
        position_code=str(row.get("position_code")) if row.get("position_code") else None,
        position_label=str(row.get("position_label")) if row.get("position_label") else None,
        raw_snapshot_hash=str(row.get("raw_snapshot_id") or "") or None,
        season_verified=bool(row.get("season_verified", False)),
        detected_season=str(row.get("detected_season")) if row.get("detected_season") else None,
        season_status="verified"
        if row.get("season_verified") is True
        else ("conflicting" if row.get("detected_season") and str(row.get("detected_season")) != str(row.get("season") or season) else ("inferred" if row.get("detected_season") == str(row.get("season") or season) else "unknown")),
        quarantine_reason=str(row.get("quarantine_reason")) if row.get("quarantine_reason") else None,
    )


def _row_to_standing_record(row: Mapping[str, Any], season: str) -> StandingRecord:
    return StandingRecord(
        source=str(row.get("source") or "10namic"),
        url=str(row.get("url") or "https://10namic.ci/competitions/ligue-1"),
        season=str(row.get("season") or season),
        club_slug=str(row.get("club_slug") or ""),
        club_name=str(row.get("club_name") or ""),
        dedupe_key=str(row.get("dedupe_key") or ""),
        payload_hash=str(row.get("payload_hash") or compute_payload_hash({"id": row.get("dedupe_key")})),
        rank=int(row.get("rank") or 1),
        played=int(row.get("played") or 0),
        won=int(row.get("won") or 0),
        drawn=int(row.get("drawn") or 0),
        lost=int(row.get("lost") or 0),
        goals_for=int(row.get("goals_for") or 0),
        goals_against=int(row.get("goals_against") or 0),
        goal_diff=int(row.get("goal_diff") or 0),
        points=int(row.get("points") or 0),
        collected_at=str(row.get("collected_at") or _deterministic_generated_at()),
        validation_status=_parse_validation_status(row.get("validation_status")),
        raw_snapshot_hash=str(row.get("raw_snapshot_id") or "") or None,
        season_verified=bool(row.get("season_verified", False)),
        detected_season=str(row.get("detected_season")) if row.get("detected_season") else None,
        season_status="verified"
        if row.get("season_verified") is True
        else ("conflicting" if row.get("detected_season") and str(row.get("detected_season")) != str(row.get("season") or season) else ("inferred" if row.get("detected_season") == str(row.get("season") or season) else "unknown")),
        quarantine_reason=str(row.get("quarantine_reason")) if row.get("quarantine_reason") else None,
    )


def _row_to_club_record(row: Mapping[str, Any], season: str) -> ClubRecord:
    return ClubRecord(
        source=str(row.get("source") or "10namic"),
        url=str(row.get("url") or "https://10namic.ci/competitions/ligue-1"),
        season=str(row.get("season") or season),
        canonical_slug=str(row.get("canonical_slug") or ""),
        name=str(row.get("name") or ""),
        dedupe_key=str(row.get("dedupe_key") or ""),
        payload_hash=str(row.get("payload_hash") or compute_payload_hash({"id": row.get("dedupe_key")})),
        collected_at=str(row.get("collected_at") or _deterministic_generated_at()),
        validation_status=_parse_validation_status(row.get("validation_status")),
        raw_snapshot_hash=str(row.get("raw_snapshot_id") or "") or None,
        season_verified=bool(row.get("season_verified", False)),
        detected_season=str(row.get("detected_season")) if row.get("detected_season") else None,
        season_status="verified"
        if row.get("season_verified") is True
        else ("conflicting" if row.get("detected_season") and str(row.get("detected_season")) != str(row.get("season") or season) else ("inferred" if row.get("detected_season") == str(row.get("season") or season) else "unknown")),
        quarantine_reason=str(row.get("quarantine_reason")) if row.get("quarantine_reason") else None,
    )


def _row_to_discrepancy(row: Mapping[str, Any], season: str) -> DiscrepancyRecord:
    return DiscrepancyRecord(
        season=str(row.get("season") or season),
        entity_type=str(row.get("entity_type") or "match"),
        dedupe_key=str(row.get("dedupe_key") or ""),
        field_name=str(row.get("field_name") or ""),
        primary_source=str(row.get("primary_source") or ""),
        primary_value=str(row.get("primary_value")) if row.get("primary_value") is not None else None,
        secondary_source=str(row.get("secondary_source") or ""),
        secondary_value=str(row.get("secondary_value")) if row.get("secondary_value") is not None else None,
        severity=str(row.get("severity") or "blocking"),
        blocks_publication=bool(row.get("blocks_publication", True)),
        resolution_status=str(row.get("resolution_status") or "open"),
    )


def _assemble_manifest(
    *,
    season: str,
    environment: str,
    decisions: Sequence[PrevalidationDecision],
    anomalies: Sequence[Mapping[str, Any]],
    pending_aliases: Sequence[Mapping[str, Any]],
    editorial_decisions: Sequence[Mapping[str, Any]],
    canonical_clubs_count: int,
    raw_observations_count: int,
    generated_at: str | None = None,
    target_project_ref: str = EXPECTED_STAGING_PROJECT_REF,
    j2_state: dict[str, Any] | None = None,
    j5_state: dict[str, Any] | None = None,
) -> dict[str, Any]:
    ts = _deterministic_generated_at(generated_at)

    by_entity = Counter(d.entity_type for d in decisions)
    by_validation = Counter(d.validation_status for d in decisions)
    by_season_status = Counter(d.season_status for d in decisions)
    by_source = Counter(d.source for d in decisions)
    by_lifecycle = Counter(d.lifecycle_stage for d in decisions)
    reason_counts: Counter[str] = Counter()
    reason_entities: dict[str, set[str]] = defaultdict(set)
    for d in decisions:
        for r in d.blocking_reasons:
            reason_counts[r.code] += 1
            reason_entities[r.code].add(d.entity_type)

    eligible = [d for d in decisions if d.publish_eligible]
    blocked = [d for d in decisions if not d.publish_eligible]

    open_anomalies = [a for a in anomalies if (a.get("proposal_status") or a.get("status")) == "pending_review"]
    active_editorial = [e for e in editorial_decisions if e.get("is_active", True) is not False]
    superseded_editorial = [e for e in editorial_decisions if e.get("is_active", True) is False]

    invariants = {
        "canonical_clubs_21": canonical_clubs_count == 21,
        "sol_fc_proposed_alias_preserved": any(
            al.get("canonical_slug") == "sol-fc"
            and (al.get("validation_status") or al.get("status")) == "proposed"
            for al in pending_aliases
        ),
        "j2_validated_0_0": bool(
            j2_state
            and j2_state.get("validation_status") == "validated"
            and j2_state.get("home_score") == 0
            and j2_state.get("away_score") == 0
            and j2_state.get("status") == "finished"
        ),
        "j5_pending_1_1": bool(
            j5_state
            and j5_state.get("validation_status") == "pending"
            and j5_state.get("home_score") == 1
            and j5_state.get("away_score") == 1
            and j5_state.get("status") == "finished"
        ),
        "zero_production_contact": target_project_ref != FORBIDDEN_PRODUCTION_PROJECT_REF,
        "real_publication_executed": False,
        "api_football_excluded": True,
    }

    checks = [
        {
            "id": "no_production_target",
            "passed": target_project_ref != FORBIDDEN_PRODUCTION_PROJECT_REF,
            "detail": f"Cible isolée '{target_project_ref}', Production '{FORBIDDEN_PRODUCTION_PROJECT_REF}' exclue.",
        },
        {
            "id": "no_real_publication",
            "passed": True,
            "detail": "Exécution en mode simulation/manifeste uniquement (real_publication_executed=false).",
        },
        {
            "id": "zero_rejected_in_eligible",
            "passed": all(d.validation_status != "rejected" for d in eligible),
            "detail": "Aucun enregistrement rejeté ou en quarantaine parmi les candidats éligibles.",
        },
        {
            "id": "zero_unverified_season_in_eligible",
            "passed": all(d.season_status == "verified" for d in eligible),
            "detail": "Tous les candidats éligibles possèdent season_status='verified'.",
        },
        {
            "id": "zero_open_discrepancies_in_eligible",
            "passed": all(len(d.open_discrepancies) == 0 for d in eligible),
            "detail": "Aucune divergence ouverte parmi les candidats éligibles.",
        },
        {
            "id": "phase317_invariants_intact",
            "passed": bool(invariants["j2_validated_0_0"] and invariants["j5_pending_1_1"])
            if (j2_state or j5_state)
            else True,
            "detail": "Invariants J2 (0–0 validé) et J5 (1–1 en attente) respectés.",
        },
    ]

    required_arbitrations = [
        {
            "canonical_id": d.canonical_id,
            "entity_type": d.entity_type,
            "source": d.source,
            "validation_status": d.validation_status,
            "season_status": d.season_status,
            "blocking_reasons": [b.code for b in d.blocking_reasons],
        }
        for d in blocked[:50]
    ]

    digest_payload = json.dumps(
        {
            "season": season,
            "environment": environment,
            "decisions": [d.to_dict() for d in decisions],
        },
        sort_keys=True,
        ensure_ascii=False,
    )
    deterministic_checksum = compute_sha256(digest_payload)

    return {
        "schema_version": "onze_ci.prepublication_manifest.v1",
        "generated_at": ts,
        "season": season,
        "environment": environment,
        "target_project_ref": target_project_ref,
        "real_publication_executed": False,
        "deterministic_checksum_sha256": deterministic_checksum,
        "candidate_perimeter": {
            "raw_observations_count": raw_observations_count,
            "canonical_entities_evaluated": len(decisions),
            "by_entity_type": dict(sorted(by_entity.items())),
            "canonical_clubs_count": canonical_clubs_count,
        },
        "provenance_summary": {
            "by_source": dict(sorted(by_source.items())),
            "editorial_decisions_active": len(active_editorial),
            "editorial_decisions_superseded": len(superseded_editorial),
        },
        "lifecycle_counts": {
            "collected_observations": raw_observations_count,
            "canonical_evaluated": len(decisions),
            "normalized": sum(1 for d in decisions if d.validation_status != "rejected"),
            "validated": by_validation.get("validated", 0),
            "pending": by_validation.get("pending", 0),
            "divergent": by_validation.get("divergent", 0),
            "rejected": by_validation.get("rejected", 0),
            "editorial_arbitrated": sum(1 for d in decisions if d.editorial_decision_id),
            "publish_eligible": len(eligible),
            "blocked": len(blocked),
            "by_stage": dict(sorted(by_lifecycle.items())),
        },
        "season_status_counts": {
            "verified": by_season_status.get("verified", 0),
            "inferred": by_season_status.get("inferred", 0),
            "unknown": by_season_status.get("unknown", 0),
            "conflicting": by_season_status.get("conflicting", 0),
        },
        "blocking_reasons_summary": [
            {
                "code": code,
                "label_fr": BLOCKING_REASON_LABELS.get(code, code),
                "count": count,
                "entity_types": sorted(reason_entities[code]),
            }
            for code, count in reason_counts.most_common()
        ],
        "open_anomalies": {
            "pending_review_count": len(open_anomalies),
            "total_count": len(anomalies),
            "pending_aliases_count": sum(
                1 for al in pending_aliases if (al.get("validation_status") or al.get("status")) == "proposed"
            ),
        },
        "required_human_arbitrations_preview": required_arbitrations,
        "eligible_candidate_ids": [d.canonical_id for d in eligible],
        "invariants": invariants,
        "checks": checks,
        "final_summary": {
            "all_checks_passed": all(c["passed"] for c in checks),
            "eligible_count": len(eligible),
            "blocked_count": len(blocked),
            "ready_for_controlled_publication": False
            if len(eligible) == 0 or not all(c["passed"] for c in checks)
            else True,
            "simulation_only": True,
        },
    }


def build_manifest_from_staging_snapshot(
    *,
    season: str,
    clubs_identities: Sequence[Mapping[str, Any]],
    aliases: Sequence[Mapping[str, Any]],
    matches: Sequence[Mapping[str, Any]],
    players: Sequence[Mapping[str, Any]],
    standings: Sequence[Mapping[str, Any]],
    staging_clubs: Sequence[Mapping[str, Any]],
    discrepancies: Sequence[Mapping[str, Any]],
    editorial_decisions: Sequence[Mapping[str, Any]],
    anomalies: Sequence[Mapping[str, Any]],
    generated_at: str | None = None,
) -> dict[str, Any]:
    """Build a deterministic prepublication manifest strictly from a read-only STAGING snapshot."""
    disc_objs = [_row_to_discrepancy(d, season) for d in discrepancies]

    pending_alias_slugs = {
        str(al["canonical_slug"])
        for al in aliases
        if (al.get("validation_status") or al.get("status")) == "proposed" and al.get("canonical_slug")
    }
    pending_alias_raw_keys = {
        strip_accents_and_punct(str(al.get("normalized_alias") or al.get("raw_alias") or ""))
        for al in aliases
        if (al.get("validation_status") or al.get("status")) == "proposed"
    }
    pending_alias_raw_keys.discard("")

    open_anomaly_keys = {
        str(a["dedupe_key"])
        for a in anomalies
        if (a.get("proposal_status") or a.get("status")) == "pending_review" and a.get("dedupe_key")
    }

    staged_records: list[MatchRecord | PlayerRecord | StandingRecord | ClubRecord] = [
        *(_row_to_match_record(r, season) for r in matches),
        *(_row_to_player_record(r, season) for r in players),
        *(_row_to_standing_record(r, season) for r in standings),
        *(_row_to_club_record(r, season) for r in staging_clubs),
    ]

    # Detect cross-club player conflicts & missing-matchday ambiguities deterministically
    player_clubs: dict[str, set[str]] = defaultdict(set)
    for rec in staged_records:
        if isinstance(rec, PlayerRecord) and rec.validation_status != ValidationStatus.REJECTED:
            nk = strip_accents_and_punct(rec.full_name)
            if nk and (len(nk.split()) >= 2 or len(nk) >= 5):
                player_clubs[nk].add(rec.club_slug)
    ambiguous_player_keys = {
        rec.dedupe_key
        for rec in staged_records
        if isinstance(rec, PlayerRecord)
        and len(player_clubs.get(strip_accents_and_punct(rec.full_name), set())) > 1
    }

    match_pairs: dict[tuple[str, str], list[MatchRecord]] = defaultdict(list)
    for rec in staged_records:
        if isinstance(rec, MatchRecord):
            match_pairs[(rec.home_club_slug, rec.away_club_slug)].append(rec)
    ambiguous_match_keys = {
        m.dedupe_key
        for grp in match_pairs.values()
        if any(m.matchday is None for m in grp) and len(grp) > 1
        for m in grp
        if m.matchday is None
    }

    active_ed_by_key = {
        str(ed.get("dedupe_key")): str(ed.get("decision_id"))
        for ed in editorial_decisions
        if ed.get("is_active", True) is not False and ed.get("dedupe_key") and ed.get("decision_id")
    }

    grouped: dict[tuple[str, str], list[MatchRecord | PlayerRecord | StandingRecord | ClubRecord]] = defaultdict(list)
    for rec in staged_records:
        etype = (
            "match"
            if isinstance(rec, MatchRecord)
            else "player"
            if isinstance(rec, PlayerRecord)
            else "standing"
            if isinstance(rec, StandingRecord)
            else "club"
        )
        if not rec.editorial_decision_id and rec.dedupe_key in active_ed_by_key:
            rec.editorial_decision_id = active_ed_by_key[rec.dedupe_key]
        grouped[(etype, rec.dedupe_key)].append(rec)

    decisions: list[PrevalidationDecision] = []
    for (_, _), group in sorted(grouped.items(), key=lambda kv: kv[0]):
        rep = sorted(
            group,
            key=lambda r: (
                0 if getattr(r, "editorial_decision_id", None) else 1,
                0 if r.validation_status == ValidationStatus.VALIDATED else 1,
                1 if r.validation_status == ValidationStatus.REJECTED else 0,
            ),
        )[0]
        decisions.append(
            evaluate_record_publication_readiness(
                rep,
                disc_objs,
                pending_alias_slugs=pending_alias_slugs,
                pending_alias_raw_keys=pending_alias_raw_keys,
                open_anomaly_keys=open_anomaly_keys,
                ambiguous_match_keys=ambiguous_match_keys,
                ambiguous_player_keys=ambiguous_player_keys,
            )
        )

    j2_row = next(
        (m for m in matches if m.get("dedupe_key") == f"match:{season}:j2:asec-mimosas-vs-stella-club"),
        None,
    )
    j5_row = next(
        (m for m in matches if m.get("dedupe_key") == f"match:{season}:j5:sol-fc-vs-es-agboville"),
        None,
    )

    return _assemble_manifest(
        season=season,
        environment="staging_readonly",
        decisions=decisions,
        anomalies=anomalies,
        pending_aliases=aliases,
        editorial_decisions=editorial_decisions,
        canonical_clubs_count=len(clubs_identities),
        raw_observations_count=len(staged_records),
        generated_at=generated_at,
        target_project_ref=EXPECTED_STAGING_PROJECT_REF,
        j2_state=dict(j2_row) if j2_row else None,
        j5_state=dict(j5_row) if j5_row else None,
    )


def build_manifest_from_report(
    report: Any,
    *,
    anomalies: Sequence[Any] = (),
    pending_aliases: Sequence[Mapping[str, Any]] = (),
    editorial_decisions: Sequence[Mapping[str, Any]] = (),
    registry: DynamicAliasRegistry | None = None,
    generated_at: str | None = None,
    environment: str = "dry_run",
) -> dict[str, Any]:
    """Build a deterministic prepublication manifest from a local dry-run `ReconciliationReport`."""
    summary = evaluate_bundle_prevalidation(
        report,
        anomalies=anomalies,
        pending_aliases=pending_aliases,
        registry=registry,
    )
    season = report.bundles[0].season if getattr(report, "bundles", None) else "2026-2027"
    anom_dicts = [
        a.to_dict() if hasattr(a, "to_dict") else dict(a)
        for a in anomalies
    ]
    all_matches = [m for b in getattr(report, "bundles", ()) for m in getattr(b, "matches", ())]
    j2_m = next((m for m in all_matches if m.dedupe_key == f"match:{season}:j2:asec-mimosas-vs-stella-club"), None)
    j5_m = next((m for m in all_matches if m.dedupe_key == f"match:{season}:j5:sol-fc-vs-es-agboville"), None)

    return _assemble_manifest(
        season=season,
        environment=environment,
        decisions=summary.decisions,
        anomalies=anom_dicts,
        pending_aliases=pending_aliases,
        editorial_decisions=editorial_decisions,
        canonical_clubs_count=len(CANONICAL_CLUBS),
        raw_observations_count=summary.lifecycle_counts.get("collected", 0),
        generated_at=generated_at,
        target_project_ref=EXPECTED_STAGING_PROJECT_REF,
        j2_state={
            "validation_status": j2_m.validation_status.value,
            "home_score": j2_m.home_score,
            "away_score": j2_m.away_score,
            "status": j2_m.status,
        }
        if j2_m
        else None,
        j5_state={
            "validation_status": j5_m.validation_status.value,
            "home_score": j5_m.home_score,
            "away_score": j5_m.away_score,
            "status": j5_m.status,
        }
        if j5_m
        else None,
    )


def fetch_staging_prepublication_snapshot(
    staging_url: str,
    service_role_key: str,
    *,
    season: str = "2026-2027",
    timeout: float = 15.0,
    transport: Callable[[str, dict[str, str], float], tuple[int, str]] | None = None,
) -> dict[str, Any]:
    """
    Strictly read-only fetch of STAGING governance + staged entities to assemble a
    reproducible prepublication simulation manifest. Refuses Production unconditionally.
    """
    base = (staging_url or "").strip().rstrip("/")
    parsed = urllib.parse.urlparse(base)
    host = parsed.netloc.lower()
    if FORBIDDEN_PRODUCTION_PROJECT_REF in base or FORBIDDEN_PRODUCTION_PROJECT_REF in host:
        raise PermissionError("Refusing Production Supabase target in prepublication snapshot.")
    if EXPECTED_STAGING_PROJECT_REF not in host and not host.startswith(("127.0.0.1", "localhost")):
        raise PermissionError(f"Unrecognized STAGING host '{host}' — expected {EXPECTED_STAGING_PROJECT_REF}.")
    if not (service_role_key or "").strip():
        raise ValueError("STAGING_SUPABASE_SERVICE_ROLE_KEY is required.")

    headers = {
        "apikey": service_role_key.strip(),
        "Authorization": f"Bearer {service_role_key.strip()}",
        "Accept": "application/json",
    }

    def _get(resource: str) -> list[dict[str, Any]]:
        url = f"{base}/rest/v1/{resource}"
        if transport is not None:
            status, body = transport(url, headers, timeout)
        else:
            req = urllib.request.Request(url, headers=headers, method="GET")
            with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as resp:
                status = getattr(resp, "status", 200)
                body = resp.read().decode("utf-8")
        if status != 200:
            raise RuntimeError(f"Read-only STAGING GET {resource} returned HTTP {status}")
        data = json.loads(body or "[]")
        return data if isinstance(data, list) else []

    s_enc = urllib.parse.quote(season, safe="")
    clubs_identities = _get("admin_club_identities?select=canonical_slug,official_name")
    aliases = _get("admin_club_aliases?select=id,canonical_slug,raw_alias,normalized_alias,validation_status")
    matches = _get(
        f"ingest_staging_matches?select=id,source,url,collected_at,season,validation_status,dedupe_key,matchday,home_club_slug,home_club_name,away_club_slug,away_club_name,status,home_score,away_score,kickoff_at,kickoff_time_label,venue,season_verified,detected_season,quarantine_reason,raw_snapshot_id,payload_hash&season=eq.{s_enc}&is_current=eq.true"
    )
    players = _get(
        f"ingest_staging_players?select=id,source,url,collected_at,season,validation_status,dedupe_key,club_slug,club_name,full_name,shirt_number,position_code,position_label,club_ownership_verified,ownership_note,season_verified,detected_season,quarantine_reason,raw_snapshot_id,payload_hash&season=eq.{s_enc}&is_current=eq.true"
    )
    standings = _get(
        f"ingest_staging_standings?select=id,source,url,collected_at,season,validation_status,dedupe_key,club_slug,club_name,rank,played,won,drawn,lost,goals_for,goals_against,goal_diff,points,season_verified,detected_season,quarantine_reason,raw_snapshot_id,payload_hash&season=eq.{s_enc}&is_current=eq.true"
    )
    staging_clubs = _get(
        f"ingest_staging_clubs?select=id,source,url,collected_at,season,validation_status,dedupe_key,canonical_slug,name,season_verified,detected_season,quarantine_reason,raw_snapshot_id,payload_hash&season=eq.{s_enc}&is_current=eq.true"
    )
    discrepancies = _get(
        f"ingest_discrepancies?select=id,season,entity_type,dedupe_key,field_name,primary_source,primary_value,secondary_source,secondary_value,severity,blocks_publication,resolution_status&season=eq.{s_enc}"
    )
    editorial_decisions = _get(
        f"admin_editorial_decisions?select=decision_id,entity_type,dedupe_key,action_type,set_validated,is_active,supersedes_decision_id&season=eq.{s_enc}"
    )
    anomalies = _get(
        f"admin_anomaly_proposals?select=id,season,entity_type,anomaly_type,dedupe_key,proposal_status&season=eq.{s_enc}"
    )

    return build_manifest_from_staging_snapshot(
        season=season,
        clubs_identities=clubs_identities,
        aliases=aliases,
        matches=matches,
        players=players,
        standings=standings,
        staging_clubs=staging_clubs,
        discrepancies=discrepancies,
        editorial_decisions=editorial_decisions,
        anomalies=anomalies,
    )


def format_manifest_markdown(manifest: Mapping[str, Any]) -> str:
    """Render a clean, secret-free French Markdown summary from a prepublication manifest."""
    lc = manifest.get("lifecycle_counts", {})
    sc = manifest.get("season_status_counts", {})
    inv = manifest.get("invariants", {})
    fs = manifest.get("final_summary", {})

    lines = [
        f"# Manifeste de Prépublication ONZE CI — Saison {manifest.get('season')}",
        "",
        f"- **Date de génération** : `{manifest.get('generated_at')}`",
        f"- **Environnement** : `{manifest.get('environment')}` (cible `{manifest.get('target_project_ref')}`)",
        f"- **Publication réelle exécutée** : `{manifest.get('real_publication_executed')}` (simulation exclusivement)",
        f"- **Empreinte déterministe (SHA-256)** : `{manifest.get('deterministic_checksum_sha256')}`",
        "",
        "## 1. Entonnoir du cycle de vie",
        "",
        f"- Observations actives évaluées : **{lc.get('collected_observations', 0)}**",
        f"- Entités canoniques évaluées : **{lc.get('canonical_evaluated', 0)}**",
        f"- Normalisées (non rejetées) : **{lc.get('normalized', 0)}**",
        f"- Validées : **{lc.get('validated', 0)}**",
        f"- En attente : **{lc.get('pending', 0)}**",
        f"- Divergentes : **{lc.get('divergent', 0)}**",
        f"- Rejetées / quarantaine : **{lc.get('rejected', 0)}**",
        f"- Éligibles à la publication (simulation) : **{lc.get('publish_eligible', 0)}**",
        f"- Bloquées : **{lc.get('blocked', 0)}**",
        "",
        "## 2. États de saison (4 états conservés)",
        "",
        f"- `verified` : **{sc.get('verified', 0)}**",
        f"- `inferred` : **{sc.get('inferred', 0)}**",
        f"- `unknown` : **{sc.get('unknown', 0)}**",
        f"- `conflicting` : **{sc.get('conflicting', 0)}**",
        "",
        "## 3. Motifs de blocage",
        "",
    ]
    reasons = manifest.get("blocking_reasons_summary") or []
    if reasons:
        for item in reasons:
            lines.append(
                f"- **{item.get('code')}** ({item.get('label_fr')}) : {item.get('count')} blocage(s) — entités `{', '.join(item.get('entity_types', []))}`"
            )
    else:
        lines.append("- Aucun blocage détecté.")

    lines.extend(
        [
            "",
            "## 4. Invariants et contrôles de sécurité",
            "",
            f"- 21 clubs canoniques : `{inv.get('canonical_clubs_21')}`",
            f"- Alias SOL FC `proposed` conservé : `{inv.get('sol_fc_proposed_alias_preserved')}`",
            f"- J2 ASEC – Stella (0–0, validated) : `{inv.get('j2_validated_0_0')}`",
            f"- J5 SOL FC – ES Agboville (1–1, pending) : `{inv.get('j5_pending_1_1')}`",
            f"- Zéro contact Production : `{inv.get('zero_production_contact')}`",
            f"- API-Football exclu : `{inv.get('api_football_excluded')}`",
            "",
            "## 5. Synthèse finale",
            "",
            f"- Tous les contrôles bloquants réussis : **{fs.get('all_checks_passed')}**",
            f"- Candidats éligibles : **{fs.get('eligible_count')}** / Bloqués : **{fs.get('blocked_count')}**",
            f"- Mode simulation uniquement : **{fs.get('simulation_only')}**",
            "",
        ]
    )
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ONZE CI reproducible prepublication manifest generator")
    parser.add_argument("--season", default="2026-2027", help="Target Ligue 1 season label")
    parser.add_argument(
        "--staging-readonly",
        action="store_true",
        help="Read STAGING tables strictly in read-only mode to emit manifest",
    )
    parser.add_argument("--json-out", default=None, help="Optional file path to write JSON manifest")
    parser.add_argument("--md-out", default=None, help="Optional file path to write Markdown summary")
    args = parser.parse_args(argv)

    load_server_env(candidate_files=(".env.staging", ".env.server", ".env.local"))
    if not args.staging_readonly:
        print(
            json.dumps({"error": "Pass --staging-readonly for live STAGING read-only manifest generation."}),
            file=sys.stderr,
        )
        return 2

    st_url = os.environ.get("STAGING_SUPABASE_URL") or ""
    st_key = os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or ""
    manifest = fetch_staging_prepublication_snapshot(st_url, st_key, season=args.season)

    if args.json_out:
        out_p = Path(args.json_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.md_out:
        md_p = Path(args.md_out)
        md_p.parent.mkdir(parents=True, exist_ok=True)
        md_p.write_text(format_manifest_markdown(manifest), encoding="utf-8")

    print(json.dumps(manifest, indent=2, ensure_ascii=False))
    return 0 if manifest["final_summary"]["all_checks_passed"] else 1


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
