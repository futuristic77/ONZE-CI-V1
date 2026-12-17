"""Deduplication, history versioning, cross-source comparison, and anti-auto-publish guard."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterable, Sequence

from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    DiscrepancyRecord,
    MatchRecord,
    PlayerRecord,
    SourcePriority,
    StandingRecord,
    ValidationStatus,
    resolve_governance_state,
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
    "api_football": SourcePriority.SECONDARY_CONTROL_API.value,
}


def get_source_rank(source: str) -> int:
    if source.startswith("club_site:"):
        return SourcePriority.OFFICIAL_CLUB_SITE.value
    return SOURCE_PRIORITY_RANK.get(source, 5)


@dataclass(slots=True)
class ReconciliationReport:
    bundles: list[CollectionBundle]
    discrepancies: list[DiscrepancyRecord] = field(default_factory=list)
    duplicates_collapsed: int = 0
    rejected_count: int = 0
    divergent_count: int = 0
    pending_review_count: int = 0
    validated_count: int = 0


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
        v1 = getattr(primary_obj, field_name, None)
        v2 = getattr(secondary_obj, field_name, None)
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
                "club_slug",
            } else "warning"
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

    _reconcile_entity_group(
        all_standings,
        "standing",
        ("rank", "played", "won", "drawn", "lost", "goals_for", "goals_against", "points"),
    )
    _reconcile_entity_group(
        all_matches,
        "match",
        ("status", "home_score", "away_score"),
    )
    _reconcile_entity_group(
        all_players,
        "player",
        ("club_slug", "shirt_number", "position_code"),
        is_rejected_fn=lambda p: (not p.club_ownership_verified) or p.validation_status == ValidationStatus.REJECTED,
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
) -> bool:
    """
    Strict publication gate: NEVER auto-publish contradictory, rejected, quarantined,
    season-unverified, mathematically inconsistent, or ownership-unverified data.
    Blocking discrepancies cannot be bypassed by setting resolution_status='ignored'.
    """
    if record.validation_status != ValidationStatus.VALIDATED:
        return False
    if getattr(record, "quarantine_reason", None):
        return False
    if not getattr(record, "season_verified", False):
        return False

    if isinstance(record, PlayerRecord):
        if not record.club_ownership_verified or not (record.ownership_note or "").strip():
            return False
        if record.source == "afad" and record.club_slug != "afad-plateau":
            return False

    if isinstance(record, StandingRecord):
        scratch_errors: list = []
        validate_standing_records([record], scratch_errors)
        if scratch_errors:
            return False

    if isinstance(record, MatchRecord):
        scratch_errors = []
        validate_match_records([record], scratch_errors)
        if scratch_errors:
            return False

    for diff in discrepancies:
        if (
            diff.dedupe_key == record.dedupe_key
            and diff.season == record.season
            and diff.blocks_publication
        ):
            if diff.resolution_status == "open":
                return False
            if diff.severity == "blocking" and diff.resolution_status == "ignored":
                return False
    return True
