"""Audited editorial arbitration registry and deterministic protection for ONZE CI."""

from __future__ import annotations

import json
import ssl
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Sequence

from onze_scraper.canonical import compute_payload_hash, make_discrepancy_dedupe_key
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    StandingRecord,
    ValidationStatus,
)


@dataclass(frozen=True, slots=True)
class DiscrepancyLock:
    """Identifies an editorially arbitrated cross-source discrepancy that must not auto-reopen."""

    discrepancy_id: str
    season: str
    entity_type: str
    dedupe_key: str
    field_name: str
    primary_source: str
    primary_value: str
    secondary_source: str
    secondary_value: str
    resolution_status: str
    retained_value: str
    resolved_by: str
    resolved_at: str
    dossier_ref: str
    reason: str
    evidence_urls: tuple[str, ...]

    def discrepancy_key(self) -> str:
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

    def to_resolution_notes(self) -> str:
        return json.dumps(
            {
                "editorial_arbitration": True,
                "prevent_auto_reopen": True,
                "discrepancy_id": self.discrepancy_id,
                "initial_primary": {"source": self.primary_source, "value": self.primary_value},
                "initial_secondary": {"source": self.secondary_source, "value": self.secondary_value},
                "retained_value": self.retained_value,
                "resolution_status": self.resolution_status,
                "resolved_by": self.resolved_by,
                "resolved_at": self.resolved_at,
                "dossier": self.dossier_ref,
                "reason": self.reason,
                "evidence": list(self.evidence_urls),
            },
            ensure_ascii=False,
        )


@dataclass(frozen=True, slots=True)
class EditorialDecision:
    """
    Explicitly approved editorial arbitration rule applied deterministically during
    reconciliation ONLY when the source record still matches its audited pre-condition.
    If future matchdays change the underlying stats/scores, the rule does NOT blindly
    overwrite new data.
    """

    decision_id: str
    season: str
    entity_type: str  # "standing" | "match"
    dedupe_key: str
    legacy_dedupe_keys: tuple[str, ...] = ()
    target_sources: tuple[str, ...] = ()
    expected_played: int | None = None
    expected_points: int | None = None
    expected_raw_values: dict[str, Any] = field(default_factory=dict)
    retained_values: dict[str, Any] = field(default_factory=dict)
    set_validated: bool = True
    approved_by: str = "system:editorial-arbitration-phase-3.14b"
    approved_at: str = "2026-12-16T17:45:00Z"
    dossier_ref: str = "docs/audits/phase-3.13-arbitrage-editorial.md"
    reason: str = ""
    evidence_urls: tuple[str, ...] = ()
    provenance_notes: dict[str, Any] = field(default_factory=dict)
    source_expected_values: dict[str, dict[str, Any]] = field(default_factory=dict)


# Phase 3.14B & Phase 3.16B explicitly authorized editorial decisions ONLY.
# NOTE: J5 SOL-ES Agboville remains EXPLICITLY EXCLUDED (not authorized, stays pending).
APPROVED_DISCREPANCY_LOCKS: tuple[DiscrepancyLock, ...] = (
    DiscrepancyLock(
        discrepancy_id="44c833f7-5905-4887-835a-20e18853a945",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:isca",
        field_name="goals_for",
        primary_source="10namic",
        primary_value="12",
        secondary_source="afad",
        secondary_value="10",
        resolution_status="accepted_secondary",
        retained_value="10",
        resolved_by="system:editorial-arbitration-phase-3.14b",
        resolved_at="2026-12-16T17:45:00Z",
        dossier_ref="docs/audits/phase-3.13-arbitrage-editorial.md",
        reason=(
            "Arbitrage éditorial autorisé (Plan A1) : la somme des 9 matchs d'ISCA "
            "(10namic et afad.ci/club/isca/) totalise BP=10, confirmé par asec.ci/season/ranking "
            "et afad.ci (DB=+1)."
        ),
        evidence_urls=(
            "https://afad.ci/",
            "https://afad.ci/club/isca/",
            "https://www.asec.ci/season/ranking",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="17362feb-eaab-40f0-8510-d8b3b85b0bed",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:isca",
        field_name="rank",
        primary_source="10namic",
        primary_value="2",
        secondary_source="afad",
        secondary_value="3",
        resolution_status="accepted_secondary",
        retained_value="3",
        resolved_by="system:editorial-arbitration-phase-3.14b",
        resolved_at="2026-12-16T17:45:00Z",
        dossier_ref="docs/audits/phase-3.13-arbitrage-editorial.md",
        reason=(
            "Arbitrage éditorial autorisé (Plan A2) : avec BP=10 (DB=+1) à 14 pts, "
            "ISCA est 3e derrière Stade d'Abidjan (DB=+2), confirmé par afad.ci et asec.ci/season/ranking."
        ),
        evidence_urls=(
            "https://afad.ci/",
            "https://www.asec.ci/season/ranking",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="e86376a4-e404-4a9c-b4e3-fc60ae5eb380",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:stade-abidjan",
        field_name="rank",
        primary_source="10namic",
        primary_value="3",
        secondary_source="afad",
        secondary_value="2",
        resolution_status="accepted_secondary",
        retained_value="2",
        resolved_by="system:editorial-arbitration-phase-3.14b",
        resolved_at="2026-12-16T17:45:00Z",
        dossier_ref="docs/audits/phase-3.13-arbitrage-editorial.md",
        reason=(
            "Arbitrage éditorial autorisé (Plan A3) : Stade d'Abidjan (14 pts, DB=+2, 13-11) "
            "occupe le rang 2 devant ISCA (DB=+1), confirmé par afad.ci et asec.ci/season/ranking."
        ),
        evidence_urls=(
            "https://afad.ci/",
            "https://afad.ci/club/stade-dbidjan/",
            "https://www.asec.ci/season/ranking",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="4deceebc-cec4-4b2e-96d3-67c66fabec57",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:es-agboville",
        field_name="goals_against",
        primary_source="10namic",
        primary_value="7",
        secondary_source="afad",
        secondary_value="8",
        resolution_status="accepted_primary",
        retained_value="7",
        resolved_by="system:editorial-arbitration-phase-3.14b",
        resolved_at="2026-12-16T17:45:00Z",
        dossier_ref="docs/audits/phase-3.13-arbitrage-editorial.md",
        reason=(
            "Arbitrage éditorial autorisé (Plan A4) : BC=7 (DB=+1) est confirmé par le classement "
            "10namic, asec.ci/season/ranking et la somme des 8 fiches de matchs d'afad.ci/club/es-dagboville/."
        ),
        evidence_urls=(
            "https://10namic.ci/competitions/ligue-1",
            "https://www.asec.ci/season/ranking",
            "https://afad.ci/club/es-dagboville/",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="lock-316b-j2-home-afad-10namic",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        field_name="home_score",
        primary_source="afad",
        primary_value="0",
        secondary_source="10namic",
        secondary_value="1",
        resolution_status="accepted_primary",
        retained_value="0",
        resolved_by="system:editorial-arbitration-phase-3.16b",
        resolved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Arbitrage éditorial autorisé (Phase 3.16B) : J2 ASEC Mimosas 0-0 Stella Club confirmé "
            "par asec.ci/season/results, afad.ci et l'arithmétique des classements ; divergence 10namic 1-1 écartée."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
            "https://www.asec.ci/season/ranking",
            "https://afad.ci/classement/classement-ligue1/",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="lock-316b-j2-away-afad-10namic",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        field_name="away_score",
        primary_source="afad",
        primary_value="0",
        secondary_source="10namic",
        secondary_value="1",
        resolution_status="accepted_primary",
        retained_value="0",
        resolved_by="system:editorial-arbitration-phase-3.16b",
        resolved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Arbitrage éditorial autorisé (Phase 3.16B) : J2 ASEC Mimosas 0-0 Stella Club confirmé "
            "par asec.ci/season/results, afad.ci et l'arithmétique des classements ; divergence 10namic 1-1 écartée."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
            "https://www.asec.ci/season/ranking",
            "https://afad.ci/classement/classement-ligue1/",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="lock-316b-j2-home-10namic-asec",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        field_name="home_score",
        primary_source="10namic",
        primary_value="1",
        secondary_source="asec",
        secondary_value="0",
        resolution_status="accepted_secondary",
        retained_value="0",
        resolved_by="system:editorial-arbitration-phase-3.16b",
        resolved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Arbitrage éditorial autorisé (Phase 3.16B) : J2 ASEC Mimosas 0-0 Stella Club confirmé "
            "par asec.ci/season/results, afad.ci et l'arithmétique des classements ; divergence 10namic 1-1 écartée."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
    DiscrepancyLock(
        discrepancy_id="lock-316b-j2-away-10namic-asec",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        field_name="away_score",
        primary_source="10namic",
        primary_value="1",
        secondary_source="asec",
        secondary_value="0",
        resolution_status="accepted_secondary",
        retained_value="0",
        resolved_by="system:editorial-arbitration-phase-3.16b",
        resolved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Arbitrage éditorial autorisé (Phase 3.16B) : J2 ASEC Mimosas 0-0 Stella Club confirmé "
            "par asec.ci/season/results, afad.ci et l'arithmétique des classements ; divergence 10namic 1-1 écartée."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
)


APPROVED_EDITORIAL_DECISIONS: tuple[EditorialDecision, ...] = (
    EditorialDecision(
        decision_id="DEC-314B-A1A2-ISCA-10NAMIC",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:isca",
        target_sources=("10namic",),
        expected_played=9,
        expected_points=14,
        expected_raw_values={"goals_for": 12, "rank": 2},
        retained_values={"goals_for": 10, "goal_diff": 1, "rank": 3},
        reason="Correction éditoriale ISCA (BP=10, DB=+1, rang=3) validée en Phase 3.14B (Plan A1/A2).",
        evidence_urls=(
            "https://afad.ci/",
            "https://afad.ci/club/isca/",
            "https://www.asec.ci/season/ranking",
        ),
    ),
    EditorialDecision(
        decision_id="DEC-314B-A1A2-ISCA-CORROBORATED",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:isca",
        target_sources=("afad", "asec"),
        expected_played=9,
        expected_points=14,
        expected_raw_values={"goals_for": 10, "rank": 3},
        retained_values={"goals_for": 10, "goal_diff": 1, "rank": 3},
        reason="Validation éditoriale ISCA (BP=10, DB=+1, rang=3) sur sources concordantes (Plan A1/A2).",
        evidence_urls=("https://afad.ci/", "https://www.asec.ci/season/ranking"),
    ),
    EditorialDecision(
        decision_id="DEC-314B-A3-STADE-10NAMIC",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:stade-abidjan",
        target_sources=("10namic",),
        expected_played=9,
        expected_points=14,
        expected_raw_values={"rank": 3, "goal_diff": 2},
        retained_values={"rank": 2},
        reason="Correction éditoriale Stade d'Abidjan (rang=2) validée en Phase 3.14B (Plan A3).",
        evidence_urls=("https://afad.ci/", "https://www.asec.ci/season/ranking"),
    ),
    EditorialDecision(
        decision_id="DEC-314B-A3-STADE-CORROBORATED",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:stade-abidjan",
        target_sources=("afad", "asec"),
        expected_played=9,
        expected_points=14,
        expected_raw_values={"rank": 2, "goal_diff": 2},
        retained_values={"rank": 2},
        reason="Validation éditoriale Stade d'Abidjan (rang=2) sur sources concordantes (Plan A3).",
        evidence_urls=("https://afad.ci/", "https://www.asec.ci/season/ranking"),
    ),
    EditorialDecision(
        decision_id="DEC-314B-A4-AGBOVILLE-AFAD",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:es-agboville",
        target_sources=("afad",),
        expected_played=8,
        expected_points=12,
        expected_raw_values={"goals_against": 8},
        retained_values={"goals_against": 7, "goal_diff": 1},
        reason="Correction éditoriale ES Agboville (BC=7, DB=+1) validée en Phase 3.14B (Plan A4).",
        evidence_urls=(
            "https://10namic.ci/competitions/ligue-1",
            "https://www.asec.ci/season/ranking",
            "https://afad.ci/club/es-dagboville/",
        ),
    ),
    EditorialDecision(
        decision_id="DEC-314B-A4-AGBOVILLE-CORROBORATED",
        season="2026-2027",
        entity_type="standing",
        dedupe_key="standing:2026-2027:es-agboville",
        target_sources=("10namic", "asec"),
        expected_played=8,
        expected_points=12,
        expected_raw_values={"goals_against": 7},
        retained_values={"goals_against": 7, "goal_diff": 1},
        reason="Validation éditoriale ES Agboville (BC=7, DB=+1) sur sources concordantes (Plan A4).",
        evidence_urls=("https://10namic.ci/competitions/ligue-1", "https://www.asec.ci/season/ranking"),
    ),
    EditorialDecision(
        decision_id="DEC-314B-B-J1-YAMOUSSOUKRO-ASEC",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas",
        legacy_dedupe_keys=("match:2026-2027:j1:yakro-fc-vs-asec-mimosas",),
        target_sources=("10namic", "afad", "asec"),
        expected_raw_values={"home_score": 1, "away_score": 0},
        retained_values={
            "status": "finished",
            "home_score": 1,
            "away_score": 0,
            "kickoff_at": "2026-09-26T15:30:00Z",
            "venue": "Stade Charles Konan Banny",
            "season_verified": True,
            "quarantine_reason": None,
        },
        reason=(
            "Requalification éditoriale autorisée (Plan B) : J1 Yamoussoukro FC 1-0 ASEC Mimosas "
            "confirmé terminé le 26/09/2026 15h30 GMT au Stade Charles Konan Banny (asec.ci, afad.ci)."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/club/asec-mimosas/",
            "https://afad.ci/club/yamoussoukro-fc/",
            "https://10namic.ci/competitions/ligue-1",
        ),
    ),
    EditorialDecision(
        decision_id="DEC-316B-J2-ASEC-STELLA-10NAMIC",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        target_sources=("10namic",),
        expected_raw_values={"status": "finished", "home_score": 1, "away_score": 1},
        retained_values={
            "status": "finished",
            "home_score": 0,
            "away_score": 0,
            "kickoff_at": "2026-10-04T00:00:00Z",
            "venue": "Stade Alassane Ouattara d'Ebimpé",
            "season_verified": True,
            "quarantine_reason": None,
        },
        approved_by="system:editorial-arbitration-phase-3.16b",
        approved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Arbitrage éditorial autorisé (Phase 3.16B) : J2 ASEC Mimosas 0-0 Stella Club confirmé par "
            "le site officiel de l'ASEC Mimosas, corroboré par AFAD et les classements indépendants ; "
            "divergence 10NAMIC 1-1 écartée. Stade retenu depuis le calendrier officiel ASEC avec "
            "réserve documentaire (des sources secondaires indiquent d'autres stades ; non vérifié "
            "indépendamment sur le terrain)."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
            "https://afad.ci/classement/classement-ligue1/",
            "https://www.asec.ci/season/ranking",
            "https://10namic.ci/competitions/ligue-1",
        ),
        provenance_notes={
            "venue_value": "Stade Alassane Ouattara d'Ebimpé",
            "venue_source": "Calendrier officiel de l'ASEC Mimosas (https://www.asec.ci/season/results)",
            "venue_documentary_reserve": (
                "Des sources secondaires indiquent d'autres stades (ex. Stade Robert-Champroux sur afad.ci)."
            ),
            "venue_verified_independently_on_ground": False,
        },
    ),
    EditorialDecision(
        decision_id="DEC-316B-J2-ASEC-STELLA-CORROBORATED",
        season="2026-2027",
        entity_type="match",
        dedupe_key="match:2026-2027:j2:asec-mimosas-vs-stella-club",
        target_sources=("afad", "asec"),
        expected_raw_values={"status": "finished", "home_score": 0, "away_score": 0},
        retained_values={
            "status": "finished",
            "home_score": 0,
            "away_score": 0,
            "venue": "Stade Alassane Ouattara d'Ebimpé",
            "season_verified": True,
            "quarantine_reason": None,
        },
        approved_by="system:editorial-arbitration-phase-3.16b",
        approved_at="2026-12-17T03:40:00Z",
        dossier_ref="docs/audits/phase-3.16b-arbitrage-j2.md",
        reason=(
            "Validation éditoriale J2 ASEC Mimosas 0-0 Stella Club sur sources concordantes (Phase 3.16B). "
            "Stade retenu depuis le calendrier officiel ASEC avec réserve documentaire."
        ),
        evidence_urls=(
            "https://www.asec.ci/season/results",
            "https://afad.ci/match/j2-asec-vs-stella/",
        ),
        provenance_notes={
            "venue_value": "Stade Alassane Ouattara d'Ebimpé",
            "venue_source": "Calendrier officiel de l'ASEC Mimosas (https://www.asec.ci/season/results)",
            "venue_documentary_reserve": (
                "Des sources secondaires indiquent d'autres stades (ex. Stade Robert-Champroux sur afad.ci)."
            ),
            "venue_verified_independently_on_ground": False,
        },
    ),
)


def recompute_standing_payload_hash(rec: StandingRecord) -> str:
    payload = {
        "club_slug": rec.club_slug,
        "rank": rec.rank,
        "played": rec.played,
        "won": rec.won,
        "drawn": rec.drawn,
        "lost": rec.lost,
        "goals_for": rec.goals_for,
        "goals_against": rec.goals_against,
        "goal_diff": rec.goal_diff,
        "points": rec.points,
    }
    return compute_payload_hash(payload)


def recompute_match_payload_hash(rec: MatchRecord) -> str:
    payload = {
        "matchday": rec.matchday,
        "home_club_slug": rec.home_club_slug,
        "away_club_slug": rec.away_club_slug,
        "status": rec.status,
        "home_score": rec.home_score,
        "away_score": rec.away_score,
    }
    return compute_payload_hash(payload)


def _matches_decision(rec: StandingRecord | MatchRecord | PlayerRecord, dec: EditorialDecision) -> bool:
    if rec.season != dec.season:
        return False
    allowed_keys = {dec.dedupe_key, *dec.legacy_dedupe_keys}
    if rec.dedupe_key not in allowed_keys:
        return False
    if dec.target_sources and rec.source not in dec.target_sources:
        return False
    if isinstance(rec, StandingRecord):
        if dec.expected_played is not None and rec.played != dec.expected_played:
            return False
        if dec.expected_points is not None and rec.points != dec.expected_points:
            return False
    expected_map = (
        dec.source_expected_values.get(rec.source)
        if dec.source_expected_values and rec.source in dec.source_expected_values
        else dec.expected_raw_values
    )
    for field_name, expected_val in expected_map.items():
        if getattr(rec, field_name, None) != expected_val:
            return False
    return True


def apply_editorial_decisions(
    bundles: Sequence[CollectionBundle],
    decisions: Sequence[EditorialDecision] = APPROVED_EDITORIAL_DECISIONS,
) -> list[dict[str, Any]]:
    """
    Apply ONLY explicitly authorized editorial decisions before cross-source comparison,
    preserving raw snapshots intact and recording an audit trail entry in `bundle.errors`.
    """
    applied: list[dict[str, Any]] = []
    if not decisions:
        return applied

    for bundle in bundles:
        for st in bundle.standings:
            for dec in decisions:
                if dec.entity_type != "standing" or not _matches_decision(st, dec):
                    continue
                initial_snapshot = {k: getattr(st, k, None) for k in dec.retained_values}
                for field_name, val in dec.retained_values.items():
                    setattr(st, field_name, val)
                if dec.retained_values.get("season_verified") is True:
                    st.season_status = "verified"
                if dec.set_validated:
                    st.validation_status = ValidationStatus.VALIDATED
                    st.quarantine_reason = None
                st.governance_origin = "editorial_arbitrated"
                st.editorial_decision_id = dec.decision_id
                st.payload_hash = recompute_standing_payload_hash(st)
                audit_ctx = {
                    "editorial": True,
                    "decision_id": dec.decision_id,
                    "entity_type": "standing",
                    "dedupe_key": st.dedupe_key,
                    "initial_values": initial_snapshot,
                    "retained_values": dict(dec.retained_values),
                    "approved_by": dec.approved_by,
                    "approved_at": dec.approved_at,
                    "dossier": dec.dossier_ref,
                    "reason": dec.reason,
                    "evidence_urls": list(dec.evidence_urls),
                    "raw_snapshot_hash": st.raw_snapshot_hash,
                }
                applied.append(audit_ctx)
                bundle.errors.append(
                    ErrorLogRecord(
                        source=st.source,
                        url=st.url,
                        stage="reconcile",
                        error_type="EditorialArbitrationApplied",
                        error_message=f"[{dec.decision_id}] {st.dedupe_key}: {dec.reason}",
                        context=audit_ctx,
                    )
                )
                break

        for m in bundle.matches:
            for dec in decisions:
                if dec.entity_type != "match" or not _matches_decision(m, dec):
                    continue
                initial_snapshot = {
                    "status": m.status,
                    "home_score": m.home_score,
                    "away_score": m.away_score,
                    "validation_status": m.validation_status.value,
                    "quarantine_reason": m.quarantine_reason,
                }
                for field_name, val in dec.retained_values.items():
                    setattr(m, field_name, val)
                if dec.retained_values.get("season_verified") is True:
                    m.season_status = "verified"
                if dec.set_validated:
                    m.validation_status = ValidationStatus.VALIDATED
                    m.quarantine_reason = None
                m.governance_origin = "editorial_arbitrated"
                m.editorial_decision_id = dec.decision_id
                m.payload_hash = recompute_match_payload_hash(m)
                audit_ctx = {
                    "editorial": True,
                    "decision_id": dec.decision_id,
                    "entity_type": "match",
                    "dedupe_key": m.dedupe_key,
                    "initial_values": initial_snapshot,
                    "retained_values": dict(dec.retained_values),
                    "approved_by": dec.approved_by,
                    "approved_at": dec.approved_at,
                    "dossier": dec.dossier_ref,
                    "reason": dec.reason,
                    "evidence_urls": list(dec.evidence_urls),
                    "raw_snapshot_hash": m.raw_snapshot_hash,
                    **({"provenance_notes": dict(dec.provenance_notes)} if dec.provenance_notes else {}),
                }
                applied.append(audit_ctx)
                bundle.errors.append(
                    ErrorLogRecord(
                        source=m.source,
                        url=m.url,
                        stage="reconcile",
                        error_type="EditorialArbitrationApplied",
                        error_message=f"[{dec.decision_id}] {m.dedupe_key}: {dec.reason}",
                        context=audit_ctx,
                    )
                )
                break

        for p in bundle.players:
            for dec in decisions:
                if dec.entity_type != "player" or not _matches_decision(p, dec):
                    continue
                initial_snapshot = {
                    "full_name": p.full_name,
                    "club_slug": p.club_slug,
                    "shirt_number": p.shirt_number,
                    "position_code": p.position_code,
                    "club_ownership_verified": p.club_ownership_verified,
                    "season_verified": p.season_verified,
                    "validation_status": p.validation_status.value,
                }
                for field_name, val in dec.retained_values.items():
                    if field_name == "season_stats" and isinstance(val, dict):
                        p.stats_json.update({k: v for k, v in val.items() if v is not None})
                    elif hasattr(p, field_name):
                        setattr(p, field_name, val)
                if dec.retained_values.get("season_verified") is True:
                    p.season_status = "verified"
                if dec.set_validated and p.club_ownership_verified and p.season_verified:
                    p.validation_status = ValidationStatus.VALIDATED
                    p.quarantine_reason = None
                p.governance_origin = "editorial_arbitrated"
                p.editorial_decision_id = dec.decision_id
                p.payload_hash = compute_payload_hash(
                    {
                        "club_slug": p.club_slug,
                        "full_name": p.full_name,
                        "shirt_number": p.shirt_number,
                        "position_code": p.position_code,
                        "nationality": p.nationality,
                        "stats": p.stats_json,
                    }
                )
                audit_ctx = {
                    "editorial": True,
                    "decision_id": dec.decision_id,
                    "entity_type": "player",
                    "dedupe_key": p.dedupe_key,
                    "initial_values": initial_snapshot,
                    "retained_values": dict(dec.retained_values),
                    "approved_by": dec.approved_by,
                    "approved_at": dec.approved_at,
                    "dossier": dec.dossier_ref,
                    "reason": dec.reason,
                    "evidence_urls": list(dec.evidence_urls),
                    "raw_snapshot_hash": p.raw_snapshot_hash,
                }
                applied.append(audit_ctx)
                bundle.errors.append(
                    ErrorLogRecord(
                        source=p.source,
                        url=p.url,
                        stage="reconcile",
                        error_type="EditorialArbitrationApplied",
                        error_message=f"[{dec.decision_id}] {p.dedupe_key}: {dec.reason}",
                        context=audit_ctx,
                    )
                )
                break

    return applied


_APPROVED_LOCK_KEYS: frozenset[str] = frozenset(lock.discrepancy_key() for lock in APPROVED_DISCREPANCY_LOCKS)


def is_editorial_discrepancy_protected(
    diff: DiscrepancyRecord,
    existing_rows: Sequence[dict[str, Any]],
    *,
    approved_locks: Sequence[DiscrepancyLock] = APPROVED_DISCREPANCY_LOCKS,
) -> dict[str, Any] | None:
    """
    Return the resolved row protecting `diff` from automatic reopening when:
    - `existing_rows` already contains a resolved row (`accepted_primary`, `accepted_secondary`, `resolved`)
      for the exact same `discrepancy_key` (same conflicting raw values), AND
    - either its `resolution_notes` carry an editorial arbitration lock (`editorial_arbitration: true` /
      `prevent_auto_reopen: true`) OR its `discrepancy_key` is registered in `approved_locks` AND
      `resolved_by` matches an authorized editorial arbitration actor (`system:editorial-arbitration*`).

    Non-editorial manual resolutions (without editorial lock) keep legacy reopening behavior intact.
    """
    d_key = diff.deduplication_key()
    registered_keys = {lock.discrepancy_key() for lock in approved_locks}

    for row in existing_rows:
        if row.get("discrepancy_key") != d_key:
            continue
        if row.get("resolution_status") not in {"accepted_primary", "accepted_secondary", "resolved"}:
            continue
        notes = str(row.get("resolution_notes") or "")
        has_editorial_note_lock = False
        if notes.strip().startswith("{"):
            try:
                parsed = json.loads(notes)
                if isinstance(parsed, dict) and (
                    parsed.get("editorial_arbitration") is True
                    or parsed.get("prevent_auto_reopen") is True
                ):
                    has_editorial_note_lock = True
            except ValueError:
                pass
        resolved_by = str(row.get("resolved_by") or "")
        has_editorial_actor = d_key in registered_keys and resolved_by.startswith("system:editorial-arbitration")
        if has_editorial_note_lock or has_editorial_actor:
            return row
    return None


PROTECTED_PHASE317_MATCH_KEYS: frozenset[str] = frozenset(
    {
        "match:2026-2027:j2:asec-mimosas-vs-stella-club",
        "match:2026-2027:j5:sol-fc-vs-es-agboville",
    }
)


def validate_editorial_decision_safety(
    decision: EditorialDecision,
    *,
    protect_phase317_invariants: bool = True,
) -> None:
    """
    Validate that an editorial decision respects human-governance safeguards:
    - Non-empty justification (>= 8 chars).
    - Never auto-validates a match score purely from standings arithmetic.
    - Protects J2 and J5 baseline Phase 3.17 invariants when guard is enabled.
    """
    if len((decision.reason or "").strip()) < 8:
        raise ValueError("Editorial decision requires an explicit human justification (>= 8 characters).")
    if str(decision.approved_by or "").strip().lower() in {"", "auto", "standings_arithmetic"}:
        raise ValueError("Editorial decision must be attributed to a human administrator, never automatic arithmetic.")
    if decision.provenance_notes.get("derived_from_standings_only") is True and decision.set_validated:
        raise ValueError("Forbidden: cannot auto-validate a match score from standings arithmetic alone.")
    if protect_phase317_invariants and decision.dedupe_key in PROTECTED_PHASE317_MATCH_KEYS:
        if decision.decision_id not in {d.decision_id for d in APPROVED_EDITORIAL_DECISIONS}:
            raise ValueError(
                f"Protected Phase 3.17 invariant '{decision.dedupe_key}' cannot be modified during development."
            )


def merge_editorial_decisions(
    dynamic_decisions: Sequence[EditorialDecision] = (),
    *,
    base_decisions: Sequence[EditorialDecision] = APPROVED_EDITORIAL_DECISIONS,
    protect_phase317_invariants: bool = True,
) -> tuple[EditorialDecision, ...]:
    merged: dict[str, EditorialDecision] = {d.decision_id: d for d in base_decisions}
    for dec in dynamic_decisions:
        validate_editorial_decision_safety(dec, protect_phase317_invariants=protect_phase317_invariants)
        merged[dec.decision_id] = dec
    return tuple(merged.values())


def export_editorial_registry_snapshot() -> dict[str, Any]:
    return {
        "decisions": [
            {
                "decision_id": d.decision_id,
                "season": d.season,
                "entity_type": d.entity_type,
                "dedupe_key": d.dedupe_key,
                "target_sources": list(d.target_sources),
                "expected_raw_values": dict(d.expected_raw_values),
                "retained_values": dict(d.retained_values),
                "set_validated": d.set_validated,
                "approved_by": d.approved_by,
                "approved_at": d.approved_at,
                "dossier_ref": d.dossier_ref,
                "reason": d.reason,
                "evidence_urls": list(d.evidence_urls),
                "provenance_notes": dict(d.provenance_notes),
            }
            for d in APPROVED_EDITORIAL_DECISIONS
        ],
        "locks": [
            {
                "discrepancy_id": lk.discrepancy_id,
                "season": lk.season,
                "entity_type": lk.entity_type,
                "dedupe_key": lk.dedupe_key,
                "field_name": lk.field_name,
                "primary_source": lk.primary_source,
                "primary_value": lk.primary_value,
                "secondary_source": lk.secondary_source,
                "secondary_value": lk.secondary_value,
                "resolution_status": lk.resolution_status,
                "retained_value": lk.retained_value,
                "resolved_by": lk.resolved_by,
                "resolved_at": lk.resolved_at,
                "reason": lk.reason,
                "evidence_urls": list(lk.evidence_urls),
            }
            for lk in APPROVED_DISCREPANCY_LOCKS
        ],
    }


def load_active_editorial_decisions_from_postgrest(
    supabase_url: str,
    service_role_key: str,
    *,
    season: str = "2026-2027",
    timeout: float = 8.0,
    transport: Callable[[str, dict[str, str], float], tuple[int, str]] | None = None,
) -> tuple[EditorialDecision, ...]:
    """
    Fetch active human editorial decisions from `admin_editorial_decisions` in STAGING
    and merge safely with `APPROVED_EDITORIAL_DECISIONS` so human arbitrations survive re-scrapes.
    """
    base = supabase_url.strip().rstrip("/")
    if not base.startswith("https://") and not base.startswith("http://127.0.0.1"):
        raise ValueError(f"Refusing non-HTTPS Supabase URL for editorial decisions: {base}")

    q = urllib.parse.urlencode(
        {
            "select": (
                "decision_id,season,entity_type,dedupe_key,target_sources,"
                "expected_raw_values,retained_values,set_validated,decided_by,"
                "decided_at,justification,evidence_urls,provenance_notes"
            ),
            "season": f"eq.{season}",
            "is_active": "eq.true",
            "order": "decided_at.desc",
        }
    )
    url = f"{base}/rest/v1/admin_editorial_decisions?{q}"
    headers = {
        "apikey": service_role_key.strip(),
        "Authorization": f"Bearer {service_role_key.strip()}",
        "Accept": "application/json",
    }
    if transport is not None:
        status, body = transport(url, headers, timeout)
    else:
        req = urllib.request.Request(url, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=timeout, context=ssl.create_default_context()) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8")

    if status != 200:
        raise RuntimeError(f"admin_editorial_decisions fetch returned HTTP {status}")

    rows = json.loads(body or "[]")
    if not isinstance(rows, list):
        raise RuntimeError("Invalid admin_editorial_decisions payload structure")

    dynamic: list[EditorialDecision] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        decision_id = str(row.get("decision_id") or "").strip()
        dedupe_key = str(row.get("dedupe_key") or "").strip()
        entity_type = str(row.get("entity_type") or "match").strip()
        if not decision_id or not dedupe_key or entity_type not in {"match", "standing", "player"}:
            continue
        raw_sources = row.get("target_sources") or []
        target_sources = tuple(str(s) for s in raw_sources if s) if isinstance(raw_sources, list) else ()
        raw_ev = row.get("evidence_urls") or []
        evidence_urls = tuple(str(u) for u in raw_ev if u) if isinstance(raw_ev, list) else ()
        expected_raw = row.get("expected_raw_values")
        normalized_expected: dict[str, Any] = {}
        if isinstance(expected_raw, dict):
            key_map = {
                "homeScore": "home_score",
                "awayScore": "away_score",
                "matchday": "matchday",
                "status": "status",
            }
            for k, v in expected_raw.items():
                if k == "validationStatus":
                    continue
                normalized_expected[key_map.get(k, k)] = v
        retained_raw = row.get("retained_values")
        prov_raw = row.get("provenance_notes")
        source_expected: dict[str, dict[str, Any]] = {}
        if isinstance(prov_raw, dict) and isinstance(prov_raw.get("source_observations"), list):
            for obs in prov_raw["source_observations"]:
                if not isinstance(obs, dict):
                    continue
                src_name = str(obs.get("source") or "").strip()
                if not src_name:
                    continue
                expected_for_src: dict[str, Any] = {}
                if "status" in obs:
                    expected_for_src["status"] = obs["status"]
                if "home_score" in obs:
                    expected_for_src["home_score"] = obs["home_score"]
                elif "homeScore" in obs:
                    expected_for_src["home_score"] = obs["homeScore"]
                if "away_score" in obs:
                    expected_for_src["away_score"] = obs["away_score"]
                elif "awayScore" in obs:
                    expected_for_src["away_score"] = obs["awayScore"]
                if expected_for_src:
                    source_expected[src_name] = expected_for_src
        dynamic.append(
            EditorialDecision(
                decision_id=decision_id,
                season=str(row.get("season") or season),
                entity_type=entity_type,
                dedupe_key=dedupe_key,
                target_sources=target_sources,
                expected_raw_values=normalized_expected,
                retained_values=retained_raw if isinstance(retained_raw, dict) else {},
                set_validated=bool(row.get("set_validated", True)),
                approved_by=str(row.get("decided_by") or "admin:staging"),
                approved_at=str(row.get("decided_at") or ""),
                dossier_ref="admin_editorial_decisions",
                reason=str(row.get("justification") or ""),
                evidence_urls=evidence_urls,
                provenance_notes=prov_raw if isinstance(prov_raw, dict) else {},
                source_expected_values=source_expected,
            )
        )

    return merge_editorial_decisions(dynamic, protect_phase317_invariants=True)

