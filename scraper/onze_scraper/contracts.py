"""Canonical contracts and provider-swappable interface for ONZE CI Ligue 1 ingestion."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class ConcurrentPipelineRunError(RuntimeError):
    """Raised when an overlapping local or remote pipeline run holds the active run lock."""


class ValidationStatus(str, Enum):
    PENDING = "pending"
    VALIDATED = "validated"
    DIVERGENT = "divergent"
    REJECTED = "rejected"
    PROMOTED = "promoted"


class SourcePriority(int, Enum):
    """Lower rank number = higher authority during cross-source comparison."""

    OFFICIAL_CLUB_SITE = 1
    LEAGUE_COMPETITION_HUB = 2  # e.g. 10namic.ci for fixtures/results/standings
    AFAD_CLUB_PORTAL = 2  # priority 1 for AFAD itself, secondary for general standings
    SECONDARY_CONTROL_API = 9  # e.g. API-Football (control only, non-priority)


SEASON_VERIFICATION_STATES: tuple[str, ...] = ("verified", "inferred", "unknown", "conflicting")


@dataclass(slots=True)
class SeasonProvenance:
    """Explicit season provenance tracked on collected records without fabricating confirmation."""

    normalized_season: str | None
    source: str
    evidence: str | None
    confidence: float
    collected_at: str = field(default_factory=utc_now_iso)
    verification_status: str = "unknown"  # verified | inferred | unknown | conflicting

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class RawSnapshot:
    source: str
    url: str
    season: str
    content_hash: str
    collected_at: str = field(default_factory=utc_now_iso)
    validation_status: ValidationStatus = ValidationStatus.PENDING
    http_status: int | None = None
    content_type: str | None = None
    raw_html: str | None = None
    raw_json: Any | None = None
    response_headers: dict[str, str] = field(default_factory=dict)
    snapshot_id: str | None = None

    def to_row(self, run_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "source": self.source,
            "url": self.url,
            "collected_at": self.collected_at,
            "season": self.season,
            "validation_status": self.validation_status.value,
            "http_status": self.http_status,
            "content_type": self.content_type,
            "content_hash": self.content_hash,
            "raw_html": self.raw_html,
            "raw_json": self.raw_json,
            "response_headers": self.response_headers,
        }


@dataclass(slots=True)
class ClubRecord:
    source: str
    url: str
    season: str
    canonical_slug: str
    name: str
    dedupe_key: str
    payload_hash: str
    collected_at: str = field(default_factory=utc_now_iso)
    validation_status: ValidationStatus = ValidationStatus.PENDING
    short_name: str | None = None
    city: str | None = None
    stadium: str | None = None
    coach: str | None = None
    crest_url: str | None = None
    official_website: str | None = None
    raw_snapshot_hash: str | None = None
    season_verified: bool = False
    detected_season: str | None = None
    season_status: str = "unknown"  # verified | inferred | unknown | conflicting
    season_provenance: dict[str, Any] | None = None
    quarantine_reason: str | None = None
    governance_origin: str = "normalized"  # raw | normalized | verified | editorial_arbitrated | quarantined | unverified
    editorial_decision_id: str | None = None
    source_published_at: str | None = None
    last_verified_at: str | None = None
    stale_after_seconds: int | None = None

    def to_row(self, run_id: str | None = None, raw_snapshot_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "raw_snapshot_id": raw_snapshot_id,
            "source": self.source,
            "url": self.url,
            "collected_at": self.collected_at,
            "season": self.season,
            "validation_status": self.validation_status.value,
            "dedupe_key": self.dedupe_key,
            "payload_hash": self.payload_hash,
            "canonical_slug": self.canonical_slug,
            "name": self.name,
            "short_name": self.short_name,
            "city": self.city,
            "stadium": self.stadium,
            "coach": self.coach,
            "crest_url": self.crest_url,
            "official_website": self.official_website,
            "season_verified": bool(self.season_verified),
            "detected_season": self.detected_season,
            "quarantine_reason": self.quarantine_reason,
        }


@dataclass(slots=True)
class PlayerRecord:
    source: str
    url: str
    season: str
    club_slug: str
    club_name: str
    full_name: str
    dedupe_key: str
    payload_hash: str
    club_ownership_verified: bool
    collected_at: str = field(default_factory=utc_now_iso)
    validation_status: ValidationStatus = ValidationStatus.PENDING
    ownership_note: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    shirt_number: int | None = None
    position_code: str | None = None
    position_label: str | None = None
    nationality: str | None = None
    date_of_birth: str | None = None
    portrait_url: str | None = None
    profile_url: str | None = None
    stats_json: dict[str, Any] = field(default_factory=dict)
    raw_snapshot_hash: str | None = None
    season_verified: bool = False
    detected_season: str | None = None
    season_status: str = "unknown"  # verified | inferred | unknown | conflicting
    season_provenance: dict[str, Any] | None = None
    quarantine_reason: str | None = None
    governance_origin: str = "normalized"
    editorial_decision_id: str | None = None
    source_published_at: str | None = None
    last_verified_at: str | None = None
    stale_after_seconds: int | None = None

    def to_row(self, run_id: str | None = None, raw_snapshot_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "raw_snapshot_id": raw_snapshot_id,
            "source": self.source,
            "url": self.url,
            "collected_at": self.collected_at,
            "season": self.season,
            "validation_status": self.validation_status.value,
            "dedupe_key": self.dedupe_key,
            "payload_hash": self.payload_hash,
            "club_slug": self.club_slug,
            "club_name": self.club_name,
            "club_ownership_verified": self.club_ownership_verified,
            "ownership_note": self.ownership_note,
            "full_name": self.full_name,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "shirt_number": self.shirt_number,
            "position_code": self.position_code,
            "position_label": self.position_label,
            "nationality": self.nationality,
            "date_of_birth": self.date_of_birth,
            "portrait_url": self.portrait_url,
            "profile_url": self.profile_url,
            "stats_json": self.stats_json,
            "season_verified": bool(self.season_verified),
            "detected_season": self.detected_season,
            "quarantine_reason": self.quarantine_reason,
        }


@dataclass(slots=True)
class MatchRecord:
    source: str
    url: str
    season: str
    home_club_slug: str
    home_club_name: str
    away_club_slug: str
    away_club_name: str
    status: str
    dedupe_key: str
    payload_hash: str
    competition: str = "Ligue 1"
    matchday: int | None = None
    kickoff_at: str | None = None
    kickoff_time_label: str | None = None
    home_score: int | None = None
    away_score: int | None = None
    venue: str | None = None
    collected_at: str = field(default_factory=utc_now_iso)
    validation_status: ValidationStatus = ValidationStatus.PENDING
    raw_snapshot_hash: str | None = None
    season_verified: bool = False
    detected_season: str | None = None
    season_status: str = "unknown"  # verified | inferred | unknown | conflicting
    season_provenance: dict[str, Any] | None = None
    quarantine_reason: str | None = None
    governance_origin: str = "normalized"
    editorial_decision_id: str | None = None
    source_published_at: str | None = None
    last_verified_at: str | None = None
    stale_after_seconds: int | None = None

    def to_row(self, run_id: str | None = None, raw_snapshot_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "raw_snapshot_id": raw_snapshot_id,
            "source": self.source,
            "url": self.url,
            "collected_at": self.collected_at,
            "season": self.season,
            "validation_status": self.validation_status.value,
            "dedupe_key": self.dedupe_key,
            "payload_hash": self.payload_hash,
            "competition": self.competition,
            "matchday": self.matchday,
            "home_club_slug": self.home_club_slug,
            "home_club_name": self.home_club_name,
            "away_club_slug": self.away_club_slug,
            "away_club_name": self.away_club_name,
            "kickoff_at": self.kickoff_at,
            "kickoff_time_label": self.kickoff_time_label,
            "status": self.status,
            "home_score": self.home_score,
            "away_score": self.away_score,
            "venue": self.venue,
            "season_verified": bool(self.season_verified),
            "detected_season": self.detected_season,
            "quarantine_reason": self.quarantine_reason,
        }


@dataclass(slots=True)
class StandingRecord:
    source: str
    url: str
    season: str
    club_slug: str
    club_name: str
    dedupe_key: str
    payload_hash: str
    rank: int | None = None
    played: int | None = None
    won: int | None = None
    drawn: int | None = None
    lost: int | None = None
    goals_for: int | None = None
    goals_against: int | None = None
    goal_diff: int | None = None
    points: int | None = None
    collected_at: str = field(default_factory=utc_now_iso)
    validation_status: ValidationStatus = ValidationStatus.PENDING
    raw_snapshot_hash: str | None = None
    standing_indicator: str | None = None
    points_adjustment: int = 0
    points_adjustment_reason: str | None = None
    season_verified: bool = False
    detected_season: str | None = None
    season_status: str = "unknown"  # verified | inferred | unknown | conflicting
    season_provenance: dict[str, Any] | None = None
    quarantine_reason: str | None = None
    governance_origin: str = "normalized"
    editorial_decision_id: str | None = None
    source_published_at: str | None = None
    last_verified_at: str | None = None
    stale_after_seconds: int | None = None

    def to_row(self, run_id: str | None = None, raw_snapshot_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "raw_snapshot_id": raw_snapshot_id,
            "source": self.source,
            "url": self.url,
            "collected_at": self.collected_at,
            "season": self.season,
            "validation_status": self.validation_status.value,
            "dedupe_key": self.dedupe_key,
            "payload_hash": self.payload_hash,
            "club_slug": self.club_slug,
            "club_name": self.club_name,
            "rank": self.rank,
            "played": self.played,
            "won": self.won,
            "drawn": self.drawn,
            "lost": self.lost,
            "goals_for": self.goals_for,
            "goals_against": self.goals_against,
            "goal_diff": self.goal_diff,
            "points": self.points,
            "standing_indicator": self.standing_indicator,
            "points_adjustment": int(self.points_adjustment),
            "points_adjustment_reason": self.points_adjustment_reason,
            "season_verified": bool(self.season_verified),
            "detected_season": self.detected_season,
            "quarantine_reason": self.quarantine_reason,
        }


@dataclass(slots=True)
class DiscrepancyRecord:
    season: str
    entity_type: str  # club | player | match | standing
    dedupe_key: str
    field_name: str
    primary_source: str
    primary_value: str | None
    secondary_source: str
    secondary_value: str | None
    severity: str = "warning"  # info | warning | blocking
    blocks_publication: bool = True
    resolution_status: str = "open"
    detected_at: str = field(default_factory=utc_now_iso)
    resolution_notes: str | None = None
    reopened_from_id: str | None = None

    def deduplication_key(self) -> str:
        from onze_scraper.canonical import make_discrepancy_dedupe_key

        return make_discrepancy_dedupe_key(
            season=self.season,
            entity_type=self.entity_type,
            dedupe_key=self.dedupe_key,
            field_name=self.field_name,
            primary_source=self.primary_source,
            primary_value=self.primary_value,
            secondary_source=self.secondary_source,
            secondary_value=self.secondary_value,
        )

    def to_row(self, run_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "discrepancy_key": self.deduplication_key(),
            "season": self.season,
            "entity_type": self.entity_type,
            "dedupe_key": self.dedupe_key,
            "field_name": self.field_name,
            "primary_source": self.primary_source,
            "primary_value": self.primary_value,
            "secondary_source": self.secondary_source,
            "secondary_value": self.secondary_value,
            "severity": self.severity,
            "blocks_publication": bool(self.blocks_publication),
            "resolution_status": self.resolution_status,
            "detected_at": self.detected_at,
            "resolution_notes": self.resolution_notes,
            "reopened_from_id": self.reopened_from_id,
        }


@dataclass(slots=True)
class ErrorLogRecord:
    source: str
    stage: str  # robots | fetch | parse | ownership_guard | normalize | reconcile | storage
    error_type: str
    error_message: str
    url: str | None = None
    attempt: int = 1
    retryable: bool = False
    occurred_at: str = field(default_factory=utc_now_iso)
    context: dict[str, Any] = field(default_factory=dict)

    def to_row(self, run_id: str | None = None) -> dict[str, Any]:
        return {
            "run_id": run_id,
            "source": self.source,
            "url": self.url,
            "stage": self.stage,
            "error_type": self.error_type,
            "error_message": self.error_message,
            "attempt": self.attempt,
            "retryable": self.retryable,
            "occurred_at": self.occurred_at,
            "context": self.context,
        }


@dataclass(slots=True)
class CollectionBundle:
    source: str
    season: str
    provider_mode: str = "scraper"  # scraper | api_provider
    snapshots: list[RawSnapshot] = field(default_factory=list)
    clubs: list[ClubRecord] = field(default_factory=list)
    players: list[PlayerRecord] = field(default_factory=list)
    matches: list[MatchRecord] = field(default_factory=list)
    standings: list[StandingRecord] = field(default_factory=list)
    errors: list[ErrorLogRecord] = field(default_factory=list)
    detected_season: str | None = None
    season_verification_status: str = "unverified"  # verified | unverified | contradictory
    season_governance_status: str = "unknown"  # verified | inferred | unknown | conflicting
    season_diagnostics: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "source": self.source,
            "season": self.season,
            "provider_mode": self.provider_mode,
            "detected_season": self.detected_season,
            "season_verification_status": self.season_verification_status,
            "season_governance_status": self.season_governance_status,
            "season_diagnostics": self.season_diagnostics,
            "snapshots": [asdict(item) for item in self.snapshots],
            "clubs": [asdict(item) for item in self.clubs],
            "players": [asdict(item) for item in self.players],
            "matches": [asdict(item) for item in self.matches],
            "standings": [asdict(item) for item in self.standings],
            "errors": [asdict(item) for item in self.errors],
        }


@dataclass(slots=True)
class SourceCollectionOutcome:
    """Structured per-source execution outcome persisted in ingest_runs metadata."""

    source: str
    provider_mode: str
    status: str  # success | partial | empty | inaccessible | parse_error | unknown_structure | rejected | skipped
    duration_ms: float = 0.0
    http_status: int | None = None
    robots_allowed: bool | None = None
    urls_attempted: list[str] = field(default_factory=list)
    snapshots_count: int = 0
    records_count: int = 0
    collected_count: int = 0
    normalized_count: int = 0
    rejected_count: int = 0
    unverified_count: int = 0
    verified_season_count: int = 0
    inferred_season_count: int = 0
    unknown_season_count: int = 0
    conflicting_season_count: int = 0
    errors_count: int = 0
    error_types: list[str] = field(default_factory=list)
    season_verification_status: str = "unverified"
    season_governance_status: str = "unknown"
    retry_count: int = 0
    freshness_status: str = "unknown"  # fresh | stale | unknown
    source_published_at: str | None = None
    last_success_at: str | None = None
    consecutive_failures: int = 0
    stale_after_seconds: int | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class SportsDataProvider(ABC):
    """
    Provider-swappable abstraction for ONZE CI Ligue 1 ingestion.

    Scraping collectors (AFAD, 10NAMIC, club websites) and paid API providers
    (e.g., API-Football or a future official FTF/Opta feed) both implement this
    exact contract, allowing seamless replacement without changing reconciliation
    or Supabase staging persistence.
    """

    source_name: str
    provider_mode: str = "scraper"
    priority: SourcePriority = SourcePriority.LEAGUE_COMPETITION_HUB

    @abstractmethod
    def collect(self, season: str) -> CollectionBundle:
        """Collect raw payloads and emit normalized staging records for Ligue 1."""
        raise NotImplementedError


def resolve_season_status(
    record: ClubRecord | PlayerRecord | MatchRecord | StandingRecord,
) -> str:
    """
    Resolve explicit 4-state season governance status without inventing confirmation:
    - verified: explicit season_verified=True matching record.season
    - conflicting: detected_season contradicts record.season or explicit season_status=='conflicting'
    - inferred: explicit season_status=='inferred' or detected_season==record.season with season_verified=False
    - unknown: no verifiable or inferred season evidence
    """
    if getattr(record, "season_verified", False):
        return "verified"
    explicit = getattr(record, "season_status", "unknown")
    detected = getattr(record, "detected_season", None)
    requested = getattr(record, "season", None)
    quarantine = str(getattr(record, "quarantine_reason", "") or "").lower()
    if (
        explicit == "conflicting"
        or (detected is not None and requested is not None and detected != requested)
        or "contradict" in quarantine
        or "not requested" in quarantine
    ):
        return "conflicting"
    if explicit == "inferred" or (detected is not None and detected == requested):
        return "inferred"
    return "unknown"


def resolve_governance_state(
    record: ClubRecord | PlayerRecord | MatchRecord | StandingRecord,
) -> str:
    """
    Distinguish clearly between:
    - editorial_arbitrated: explicit human-authorized editorial decision applied
    - quarantined: rejected or carrying a quarantine_reason
    - verified: validated with season_verified=True without editorial override
    - unverified: season_verified=False and not rejected
    - normalized: season_verified=True pending cross-source confirmation
    """
    if getattr(record, "editorial_decision_id", None):
        return "editorial_arbitrated"
    if (
        getattr(record, "validation_status", None) == ValidationStatus.REJECTED
        or bool(getattr(record, "quarantine_reason", None))
    ):
        return "quarantined"
    if not getattr(record, "season_verified", False):
        return "unverified"
    if getattr(record, "validation_status", None) == ValidationStatus.VALIDATED:
        return "verified"
    return "normalized"
