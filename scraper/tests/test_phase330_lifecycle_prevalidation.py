"""Phase 3.30 tests: data lifecycle transitions, prevalidation gate, arbitration protection, and manifests."""

from __future__ import annotations

import json
import unittest

from onze_scraper.anomalies import AnomalyProposal, detect_anomalies
from onze_scraper.canonical import (
    AliasRule,
    DynamicAliasRegistry,
    compute_payload_hash,
    make_match_dedupe_key,
    make_player_dedupe_key,
    make_standing_dedupe_key,
)
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    MatchRecord,
    PlayerRecord,
    RawSnapshot,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.editorial_decisions import (
    APPROVED_EDITORIAL_DECISIONS,
    EditorialDecision,
    load_active_editorial_decisions_from_postgrest,
)
from onze_scraper.prepublication import (
    EXPECTED_STAGING_PROJECT_REF,
    FORBIDDEN_PRODUCTION_PROJECT_REF,
    build_manifest_from_report,
    build_manifest_from_staging_snapshot,
    fetch_staging_prepublication_snapshot,
    format_manifest_markdown,
)
from onze_scraper.prevalidation import (
    LifecycleTransitionError,
    evaluate_bundle_prevalidation,
    evaluate_record_publication_readiness,
    validate_lifecycle_transition,
)
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles


class TestPhase330LifecycleAndPrevalidation(unittest.TestCase):
    SEASON = "2026-2027"

    @staticmethod
    def _match(
        *,
        source: str = "10namic",
        matchday: int | None = 3,
        home_slug: str = "asec-mimosas",
        home_name: str = "ASEC Mimosas",
        away_slug: str = "afad-plateau",
        away_name: str = "AFAD Plateau",
        status: str = "finished",
        home_score: int | None = 2,
        away_score: int | None = 1,
        validation_status: ValidationStatus = ValidationStatus.PENDING,
        season_verified: bool = True,
        detected_season: str | None = "2026-2027",
        season_status: str = "verified",
        quarantine_reason: str | None = None,
        editorial_decision_id: str | None = None,
    ) -> MatchRecord:
        dedupe = make_match_dedupe_key("2026-2027", matchday, home_slug, away_slug)
        return MatchRecord(
            source=source,
            url=f"https://{source}.ci/match",
            season="2026-2027",
            matchday=matchday,
            home_club_slug=home_slug,
            home_club_name=home_name,
            away_club_slug=away_slug,
            away_club_name=away_name,
            status=status,
            home_score=home_score,
            away_score=away_score,
            dedupe_key=dedupe,
            payload_hash=compute_payload_hash({"dedupe": dedupe, "hs": home_score, "as": away_score}),
            validation_status=validation_status,
            raw_snapshot_hash=f"snap-{source}",
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            quarantine_reason=quarantine_reason,
            editorial_decision_id=editorial_decision_id,
        )

    @staticmethod
    def _player(
        *,
        source: str = "afad",
        club_slug: str = "afad-plateau",
        club_name: str = "AFAD Plateau",
        full_name: str = "Bamba Lassina",
        ownership_verified: bool = True,
        ownership_note: str | None = "https://afad.ci/equipe/",
        season_verified: bool = True,
        detected_season: str | None = "2026-2027",
        season_status: str = "verified",
        validation_status: ValidationStatus = ValidationStatus.PENDING,
        quarantine_reason: str | None = None,
    ) -> PlayerRecord:
        dk = make_player_dedupe_key("2026-2027", club_slug, full_name)
        return PlayerRecord(
            source=source,
            url=f"https://{source}.ci/equipe/",
            season="2026-2027",
            club_slug=club_slug,
            club_name=club_name,
            full_name=full_name,
            dedupe_key=dk,
            payload_hash=compute_payload_hash({"dk": dk}),
            club_ownership_verified=ownership_verified,
            ownership_note=ownership_note,
            validation_status=validation_status,
            raw_snapshot_hash=f"snap-{source}",
            season_verified=season_verified,
            detected_season=detected_season,
            season_status=season_status,
            quarantine_reason=quarantine_reason,
        )

    def test_explicit_lifecycle_transitions_block_illegal_jumps(self) -> None:
        # Legal steps
        validate_lifecycle_transition("raw_collected", "normalized")
        validate_lifecycle_transition("normalized", "reconciled_pending")
        ok_match = self._match(validation_status=ValidationStatus.VALIDATED, season_verified=True)
        validate_lifecycle_transition("reconciled_pending", "validated", record=ok_match)
        validate_lifecycle_transition("validated", "publish_eligible", record=ok_match)

        # Forbidden jump: normalized -> publish_eligible
        with self.assertRaises(LifecycleTransitionError):
            validate_lifecycle_transition("normalized", "publish_eligible", record=ok_match)

        # Forbidden jump: rejected_quarantined -> validated or publish_eligible
        rej_match = self._match(
            validation_status=ValidationStatus.REJECTED,
            quarantine_reason="Tag saison 2024-2025",
            season_verified=False,
            season_status="conflicting",
        )
        with self.assertRaises(LifecycleTransitionError):
            validate_lifecycle_transition("rejected_quarantined", "validated", record=rej_match)
        with self.assertRaises(LifecycleTransitionError):
            validate_lifecycle_transition("rejected_quarantined", "publish_eligible", record=rej_match)

        # Forbidden: inferred / unknown / conflicting -> validated
        for bad_season in ("inferred", "unknown", "conflicting"):
            m_bad = self._match(
                season_verified=False,
                detected_season="2026-2027" if bad_season == "inferred" else None,
                season_status=bad_season,
            )
            with self.assertRaises(LifecycleTransitionError):
                validate_lifecycle_transition("reconciled_pending", "validated", record=m_bad)

        # Forbidden: standings arithmetic alone cannot validate a match
        with self.assertRaises(LifecycleTransitionError) as ctx:
            validate_lifecycle_transition(
                "reconciled_pending",
                "validated",
                record=ok_match,
                derived_from_standings_only=True,
            )
        self.assertEqual(ctx.exception.code, "STANDINGS_AUTO_VALIDATE_FORBIDDEN")

    def test_prevalidation_gate_blocks_all_invalid_states_and_emits_explicit_reasons(self) -> None:
        # 1. Validated + verified + clean -> eligible
        eligible = self._match(
            validation_status=ValidationStatus.VALIDATED,
            editorial_decision_id="DEC-ADMIN-VALID1",
        )
        d_ok = evaluate_record_publication_readiness(eligible)
        self.assertTrue(d_ok.publish_eligible)
        self.assertEqual(d_ok.blocking_reasons, [])
        self.assertTrue(can_publish_to_production(eligible, []))

        # 2. Inferred season -> strictly blocked (never collapsed into verified)
        inferred_m = self._match(
            validation_status=ValidationStatus.VALIDATED,
            season_verified=False,
            detected_season="2026-2027",
            season_status="inferred",
        )
        d_inf = evaluate_record_publication_readiness(inferred_m)
        self.assertFalse(d_inf.publish_eligible)
        self.assertEqual(d_inf.season_status, "inferred")
        self.assertIn("SEASON_INFERRED_UNCONFIRMED", [r.code for r in d_inf.blocking_reasons])

        # 3. Ignored blocking discrepancy -> still blocked!
        diff = DiscrepancyRecord(
            season=self.SEASON,
            entity_type="match",
            dedupe_key=eligible.dedupe_key,
            field_name="home_score",
            primary_source="10namic",
            primary_value="2",
            secondary_source="afad",
            secondary_value="1",
            severity="blocking",
            blocks_publication=True,
            resolution_status="ignored",
        )
        d_ign = evaluate_record_publication_readiness(eligible, [diff])
        self.assertFalse(d_ign.publish_eligible)
        self.assertIn("IGNORED_BLOCKING_DISCREPANCY", [r.code for r in d_ign.blocking_reasons])
        self.assertFalse(can_publish_to_production(eligible, [diff]))

        # 4. Pending SOL FC alias -> blocks records involving sol-fc until human validation
        sol_match = self._match(
            home_slug="sol-fc",
            home_name="SOL FC",
            away_slug="es-agboville",
            away_name="ES Agboville",
            validation_status=ValidationStatus.VALIDATED,
        )
        d_sol = evaluate_record_publication_readiness(
            sol_match,
            pending_alias_slugs={"sol-fc"},
        )
        self.assertFalse(d_sol.publish_eligible)
        self.assertIn("PENDING_CLUB_ALIAS", [r.code for r in d_sol.blocking_reasons])

        # 5. Cross-club player conflict + unverified ownership
        p_ok = self._player(validation_status=ValidationStatus.VALIDATED)
        d_p_conflict = evaluate_record_publication_readiness(
            p_ok,
            ambiguous_player_keys={p_ok.dedupe_key},
        )
        self.assertFalse(d_p_conflict.publish_eligible)
        self.assertIn("PLAYER_CROSS_CLUB_CONFLICT", [r.code for r in d_p_conflict.blocking_reasons])

    def test_human_editorial_arbitration_survives_secondary_source_and_preserves_discrepancy_history(self) -> None:
        # Mock an admin arbitration row loaded from PostgREST with multi-source provenance_notes
        row = {
            "decision_id": "DEC-ADMIN-J8TEST",
            "season": self.SEASON,
            "entity_type": "match",
            "dedupe_key": "match:2026-2027:j8:co-korhogo-vs-racing-club",
            "target_sources": ["10namic", "afad"],
            "expected_raw_values": {"status": "finished", "homeScore": 2, "awayScore": 1},
            "retained_values": {"status": "finished", "home_score": 2, "away_score": 1},
            "set_validated": True,
            "decided_by": "admin@onze-ci.local",
            "decided_at": "2026-12-22T08:00:00Z",
            "justification": "Feuille officielle FTF confirme 2-1",
            "evidence_urls": ["https://10namic.ci/competitions/ligue-1"],
            "provenance_notes": {
                "source_observations": [
                    {"source": "10namic", "status": "finished", "home_score": 2, "away_score": 1},
                    {"source": "afad", "status": "finished", "home_score": 1, "away_score": 1},
                ]
            },
        }
        decisions = load_active_editorial_decisions_from_postgrest(
            f"https://{EXPECTED_STAGING_PROJECT_REF}.supabase.co",
            "test-service-key",
            season=self.SEASON,
            transport=lambda *_: (200, json.dumps([row])),
        )
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        afad = CollectionBundle(source="afad", season=self.SEASON)
        asec_3rd = CollectionBundle(source="asec", season=self.SEASON)
        ten.matches.append(
            self._match(
                source="10namic",
                matchday=8,
                home_slug="co-korhogo",
                home_name="CO Korhogo",
                away_slug="racing-club",
                away_name="Racing Club",
                home_score=2,
                away_score=1,
            )
        )
        afad.matches.append(
            self._match(
                source="afad",
                matchday=8,
                home_slug="co-korhogo",
                home_name="CO Korhogo",
                away_slug="racing-club",
                away_name="Racing Club",
                home_score=1,
                away_score=1,
            )
        )
        # Reconcile with both arbitrated sources: both converge to 2-1, ZERO false discrepancy!
        report1 = reconcile_bundles([ten, afad], editorial_decisions=decisions)
        self.assertEqual(report1.discrepancies, [])
        self.assertEqual(ten.matches[0].validation_status, ValidationStatus.VALIDATED)
        self.assertEqual(ten.matches[0].editorial_decision_id, "DEC-ADMIN-J8TEST")

        # Now a 3rd un-arbitrated source reports an unexpected new score 3-1 -> human decision MUST NOT
        # be erased/downgraded to DIVERGENT, while the new discrepancy IS preserved in history!
        ten2 = CollectionBundle(source="10namic", season=self.SEASON)
        ten2.matches.append(
            self._match(
                source="10namic",
                matchday=8,
                home_slug="co-korhogo",
                home_name="CO Korhogo",
                away_slug="racing-club",
                away_name="Racing Club",
                home_score=2,
                away_score=1,
            )
        )
        asec_3rd.matches.append(
            self._match(
                source="asec",
                matchday=8,
                home_slug="co-korhogo",
                home_name="CO Korhogo",
                away_slug="racing-club",
                away_name="Racing Club",
                home_score=3,
                away_score=1,
            )
        )
        report2 = reconcile_bundles([ten2, asec_3rd], editorial_decisions=decisions)
        self.assertEqual(ten2.matches[0].validation_status, ValidationStatus.VALIDATED)
        self.assertEqual(ten2.matches[0].editorial_decision_id, "DEC-ADMIN-J8TEST")
        self.assertEqual(len(report2.discrepancies), 1)
        self.assertEqual(report2.discrepancies[0].resolution_status, "open")
        self.assertTrue(
            any(e.error_type == "EditorialArbitrationProtected" for e in ten2.errors)
        )
        # Because a brand new un-arbitrated open discrepancy exists, publication gate safely holds!
        self.assertFalse(can_publish_to_production(ten2.matches[0], report2.discrepancies))

    def test_idempotent_reconciliation_and_prevalidation_summary(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        ten.matches = [
            self._match(matchday=2, home_slug="asec-mimosas", away_slug="stella-club", home_score=1, away_score=1),
            self._match(matchday=5, home_slug="sol-fc", home_name="SOL FC", away_slug="es-agboville", away_name="ES Agboville", home_score=1, away_score=1),
        ]
        # Repeat evaluation twice on fresh identical copies -> identical deterministic output
        ten_copy = CollectionBundle(source="10namic", season=self.SEASON)
        ten_copy.matches = [
            self._match(matchday=2, home_slug="asec-mimosas", away_slug="stella-club", home_score=1, away_score=1),
            self._match(matchday=5, home_slug="sol-fc", home_name="SOL FC", away_slug="es-agboville", away_name="ES Agboville", home_score=1, away_score=1),
        ]
        rep1 = reconcile_bundles([ten], editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        rep2 = reconcile_bundles([ten_copy], editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        m1 = build_manifest_from_report(rep1, generated_at="2026-12-22T09:00:00Z")
        m2 = build_manifest_from_report(rep2, generated_at="2026-12-22T09:00:00Z")
        self.assertEqual(m1["deterministic_checksum_sha256"], m2["deterministic_checksum_sha256"])
        self.assertFalse(m1["real_publication_executed"])
        self.assertEqual(m1["lifecycle_counts"]["publish_eligible"], 1)  # J2 validated 0-0
        self.assertEqual(m1["lifecycle_counts"]["blocked"], 1)  # J5 pending

    def test_prepublication_staging_snapshot_manifest_and_production_refusal(self) -> None:
        # Refuses forbidden Production ref unconditionally
        with self.assertRaises(PermissionError):
            fetch_staging_prepublication_snapshot(
                f"https://{FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co",
                "dummy-key",
            )

        manifest = build_manifest_from_staging_snapshot(
            season=self.SEASON,
            clubs_identities=[{"canonical_slug": f"c{i}", "official_name": f"Club {i}"} for i in range(21)],
            aliases=[
                {
                    "id": "al-sol",
                    "canonical_slug": "sol-fc",
                    "raw_alias": "Stars Olympic Football Club d'Abobo",
                    "normalized_alias": "stars olympic football club dabobo",
                    "validation_status": "proposed",
                }
            ],
            matches=[
                {
                    "id": "m-j2",
                    "source": "10namic",
                    "season": self.SEASON,
                    "validation_status": "validated",
                    "dedupe_key": "match:2026-2027:j2:asec-mimosas-vs-stella-club",
                    "matchday": 2,
                    "home_club_slug": "asec-mimosas",
                    "home_club_name": "ASEC Mimosas",
                    "away_club_slug": "stella-club",
                    "away_club_name": "Stella Club",
                    "status": "finished",
                    "home_score": 0,
                    "away_score": 0,
                    "season_verified": True,
                },
                {
                    "id": "m-j5",
                    "source": "10namic",
                    "season": self.SEASON,
                    "validation_status": "pending",
                    "dedupe_key": "match:2026-2027:j5:sol-fc-vs-es-agboville",
                    "matchday": 5,
                    "home_club_slug": "sol-fc",
                    "home_club_name": "SOL FC",
                    "away_club_slug": "es-agboville",
                    "away_club_name": "ES Agboville",
                    "status": "finished",
                    "home_score": 1,
                    "away_score": 1,
                    "season_verified": True,
                },
            ],
            players=[
                {
                    "id": "p-old",
                    "source": "afad",
                    "season": self.SEASON,
                    "validation_status": "rejected",
                    "dedupe_key": "player:2026-2027:afad-plateau:old",
                    "club_slug": "afad-plateau",
                    "club_name": "AFAD Plateau",
                    "full_name": "Joueur Ancien",
                    "club_ownership_verified": True,
                    "ownership_note": "https://afad.ci/",
                    "season_verified": False,
                    "detected_season": "2024-2025",
                    "quarantine_reason": "Player card tagged only for season(s) ['2024-2025'], not requested '2026-2027'",
                }
            ],
            standings=[],
            staging_clubs=[],
            discrepancies=[],
            editorial_decisions=[
                {
                    "decision_id": "DEC-ADMIN-OLD",
                    "entity_type": "match",
                    "dedupe_key": "match:2026-2027:j8:co-korhogo-vs-rca",
                    "is_active": False,
                }
            ],
            anomalies=[],
            generated_at="2026-12-22T09:10:00Z",
        )
        self.assertTrue(manifest["invariants"]["canonical_clubs_21"])
        self.assertTrue(manifest["invariants"]["sol_fc_proposed_alias_preserved"])
        self.assertTrue(manifest["invariants"]["j2_validated_0_0"])
        self.assertTrue(manifest["invariants"]["j5_pending_1_1"])
        self.assertTrue(manifest["invariants"]["zero_production_contact"])
        self.assertFalse(manifest["invariants"]["real_publication_executed"])
        self.assertTrue(manifest["invariants"]["api_football_excluded"])
        self.assertEqual(manifest["provenance_summary"]["editorial_decisions_superseded"], 1)
        self.assertEqual(manifest["lifecycle_counts"]["publish_eligible"], 1)
        self.assertEqual(manifest["lifecycle_counts"]["blocked"], 2)
        md = format_manifest_markdown(manifest)
        self.assertIn("Manifeste de Prépublication ONZE CI", md)
        self.assertIn("Publication réelle exécutée", md)


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
