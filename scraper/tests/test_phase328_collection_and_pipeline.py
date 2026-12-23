"""Phase 3.28 comprehensive regression tests for collection, parsing, normalization,
reconciliation, editorial preservation, and pipeline fault isolation.
"""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from onze_scraper.canonical import (
    AliasRule,
    DynamicAliasRegistry,
    normalize_club_name,
    parse_optional_int,
    strip_accents_and_punct,
)
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    ClubRecord,
    ErrorLogRecord,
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
    merge_editorial_decisions,
)
from onze_scraper.http_client import decode_response_bytes
from onze_scraper.pipeline import Ligue1IngestionPipeline
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import LocalJsonStagingStorage


class Phase328CollectionAndPipelineTests(unittest.TestCase):
    def test_charset_aware_http_decoding(self) -> None:
        raw = "Stade d’Abidjan — Équipe ASEC".encode("cp1252")
        decoded_header = decode_response_bytes(raw, "text/html; charset=windows-1252")
        self.assertIn("Équipe ASEC", decoded_header)

        html_meta = b'<html><head><meta charset="iso-8859-1"></head><body><h1>Bouak\xe9 FC</h1></body></html>'
        decoded_meta = decode_response_bytes(html_meta, "text/html")
        self.assertIn("Bouaké FC", decoded_meta)

        utf8_bytes = "Côte d'Ivoire · 2026-2027".encode("utf-8")
        self.assertIn("Côte d'Ivoire", decode_response_bytes(utf8_bytes, "text/html"))

    def test_structure_drift_parse_errors_emitted(self) -> None:
        ten = TennamicCollector()
        errors_ten: list[ErrorLogRecord] = []
        matches = ten.parse_competition_html(
            "<html><title>Ligue 1 2026-2027</title><body><p>Empty body</p></body></html>",
            url="https://10namic.ci/competitions/ligue-1",
            season="2026-2027",
            errors_out=errors_ten,
        )[2]
        self.assertEqual(matches, [])
        self.assertTrue(any(e.error_type == "MatchesSectionMissing" for e in errors_ten))

        afad = AfadCollector()
        errors_afad_m: list[ErrorLogRecord] = []
        afad.parse_club_matches_html(
            "<html><title>AFAD</title><body><div>Nothing</div></body></html>",
            url="https://afad.ci/club/afad-plateau/",
            season="2026-2027",
            errors_out=errors_afad_m,
        )
        self.assertTrue(any(e.error_type == "EventBlocksMissing" for e in errors_afad_m))

        errors_afad_p: list[ErrorLogRecord] = []
        afad.parse_squad_html(
            "<html><title>Effectif AFAD</title><body><div>No cards or table</div></body></html>",
            url="https://afad.ci/equipe/",
            season="2026-2027",
            errors_out=errors_afad_p,
        )
        self.assertTrue(any(e.error_type == "SquadMarkupMissing" for e in errors_afad_p))

        asec = AsecCollector()
        errors_asec_r: list[ErrorLogRecord] = []
        asec.parse_results_html(
            "<html><title>ASEC</title><body><div>No cards</div></body></html>",
            url="https://www.asec.ci/season/results",
            season="2026-2027",
            errors_out=errors_asec_r,
        )
        self.assertTrue(any(e.error_type == "ResultsCardsMissing" for e in errors_asec_r))

    def test_afad_ownership_guard_and_sp_player_list_surname_safety(self) -> None:
        afad = AfadCollector()
        errors_foreign_url: list[ErrorLogRecord] = []
        self.assertEqual(
            afad.parse_squad_html(
                "<html><body></body></html>",
                url="https://afad.ci/club/es-dagboville/",
                season="2026-2027",
                errors_out=errors_foreign_url,
            ),
            [],
        )
        self.assertTrue(any(e.error_type == "NonAfadClubUrlRejected" for e in errors_foreign_url))

        # A valid AFAD player whose surname contains "Korhogo" must NOT trigger false-positive rejection
        # when the club column (or AFAD /equipe/ row) does not name another club.
        html_sp = """
        <html>
          <head><title>Effectif AFAD - Saison 2026-2027</title></head>
          <body>
            <table class="sp-player-list">
              <thead><tr><th>#</th><th>Joueur</th><th>Club</th><th>Position</th></tr></thead>
              <tbody>
                <tr><td>7</td><td><a href="/player/mamadou-korhogo/">Mamadou Korhogo</a></td><td>AFAD Plateau</td><td>Milieu</td></tr>
                <tr><td>9</td><td><a href="/player/jean-dupont/">Jean Dupont</a></td><td>CO Korhogo</td><td>Attaquant</td></tr>
              </tbody>
            </table>
          </body>
        </html>
        """
        errors_sp: list[ErrorLogRecord] = []
        players = afad.parse_squad_html(
            html_sp,
            url="https://afad.ci/equipe/",
            season="2026-2027",
            errors_out=errors_sp,
        )
        self.assertEqual(len(players), 2)
        valid_players = [p for p in players if p.validation_status != ValidationStatus.REJECTED]
        rejected_players = [p for p in players if p.validation_status == ValidationStatus.REJECTED]
        self.assertEqual(len(valid_players), 1)
        self.assertEqual(valid_players[0].full_name, "Mamadou Korhogo")
        self.assertEqual(valid_players[0].club_slug, "afad-plateau")
        self.assertTrue(valid_players[0].club_ownership_verified)
        self.assertEqual(len(rejected_players), 1)
        self.assertEqual(rejected_players[0].full_name, "Jean Dupont")
        self.assertEqual(rejected_players[0].club_slug, "co-korhogo")
        self.assertFalse(rejected_players[0].club_ownership_verified)
        self.assertTrue(any(e.error_type == "OtherClubPlayerRejected" for e in errors_sp))

        self.assertTrue(afad._is_staff_role("Entraîneur principal"))
        self.assertFalse(afad._is_staff_role("Milieu de terrain"))

    def test_canonical_aliases_zero_vs_none_and_publication_gate(self) -> None:
        self.assertEqual(parse_optional_int("0"), 0)
        self.assertIsNone(parse_optional_int(""))
        self.assertIsNone(parse_optional_int("-"))
        self.assertIsNone(parse_optional_int("N/A"))

        base_reg = DynamicAliasRegistry()
        res_sol = base_reg.resolve("Stars Olympic Football Club d'Abobo")
        self.assertEqual(res_sol.canonical_slug, "sol-fc")
        self.assertEqual(res_sol.normalized_key, "stars olympic football club dabobo")

        slug_yakro, _ = normalize_club_name("Yakro FC")
        self.assertEqual(slug_yakro, "yamoussoukro-fc")

        reg = DynamicAliasRegistry(
            dynamic_rules=[
                AliasRule(
                    raw_alias="SO Armée",
                    normalized_alias="so armee",
                    canonical_slug="soa",
                    status="approved",
                )
            ]
        )
        collision = reg.detect_collision("SO Armée", "rca")
        self.assertTrue(collision["collision"])
        self.assertEqual(collision["existing_slug"], "soa")

        # Season-unverified player must NEVER pass publication gate
        unverified_player = PlayerRecord(
            source="asec",
            url="https://www.asec.ci/season/team",
            season="2026-2027",
            club_slug="asec-mimosas",
            club_name="ASEC Mimosas",
            full_name="Test Player",
            dedupe_key="player:2026-2027:asec-mimosas:test-player",
            payload_hash="p-unv",
            validation_status=ValidationStatus.VALIDATED,
            club_ownership_verified=True,
            ownership_note="asec.ci",
            season_verified=False,
        )
        self.assertFalse(can_publish_to_production(unverified_player, []))

    def test_reconciliation_ambiguity_guard_kickoff_and_status_discrepancies(self) -> None:
        b1 = CollectionBundle(source="10namic", season="2026-2027")
        b1.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season="2026-2027",
                matchday=None,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="soa",
                away_club_name="SOA",
                kickoff_at="2026-11-10T16:00:00Z",
                status="finished",
                home_score=1,
                away_score=0,
                dedupe_key="match:2026-2027:tbd:sol-fc-vs-soa",
                payload_hash="m-tbd-1",
                season_verified=True,
            )
        )
        b2 = CollectionBundle(source="afad", season="2026-2027")
        b2.matches.append(
            MatchRecord(
                source="afad",
                url="https://afad.ci/club/sol-fc/",
                season="2026-2027",
                matchday=None,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="soa",
                away_club_name="SOA",
                kickoff_at="2026-11-10T16:00:00Z",
                status="postponed",
                home_score=None,
                away_score=None,
                dedupe_key="match:2026-2027:tbd:sol-fc-vs-soa",
                payload_hash="m-tbd-2",
                season_verified=True,
            )
        )
        b3 = CollectionBundle(source="asec", season="2026-2027")
        b3.matches.append(
            MatchRecord(
                source="asec",
                url="https://www.asec.ci/season/results",
                season="2026-2027",
                matchday=None,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="soa",
                away_club_name="SOA",
                kickoff_at="2026-11-12T16:00:00Z",
                status="finished",
                home_score=1,
                away_score=0,
                dedupe_key="match:2026-2027:tbd:sol-fc-vs-soa",
                payload_hash="m-tbd-3",
                season_verified=True,
            )
        )

        report = reconcile_bundles([b1, b2, b3], auto_validate_uncontested=True)
        # No auto-validation allowed when matchday is None / ambiguous / contradictory!
        for b in report.bundles:
            for m in b.matches:
                self.assertNotEqual(m.validation_status, ValidationStatus.VALIDATED)
        self.assertTrue(any(d.field_name == "status" and d.severity == "blocking" for d in report.discrepancies))
        self.assertTrue(any(d.field_name == "kickoff_date" for d in report.discrepancies))
        self.assertTrue(any(e.error_type == "MatchAmbiguousIdentity" for b in report.bundles for e in b.errors))

    def test_pipeline_provider_isolation_and_source_outcomes(self) -> None:
        class CrashingProvider:
            source_name = "broken_site"
            provider_mode = "scraper"

            def collect(self, season: str) -> CollectionBundle:
                raise RuntimeError("Unexpected DOM crash")

        class SkippedApiProvider:
            source_name = "api_football"
            provider_mode = "api_provider"

            def collect(self, season: str) -> CollectionBundle:
                b = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)
                b.errors.append(
                    ErrorLogRecord(
                        source=self.source_name,
                        url="https://v3.football.api-sports.io",
                        stage="fetch",
                        error_type="ApiKeyNotConfigured",
                        error_message="Missing key",
                    )
                )
                return b

        class HealthyProvider:
            source_name = "10namic"
            provider_mode = "scraper"

            def collect(self, season: str) -> CollectionBundle:
                b = CollectionBundle(
                    source=self.source_name,
                    season=season,
                    detected_season=season,
                    season_verification_status="verified",
                )
                b.snapshots.append(
                    RawSnapshot(
                        source=self.source_name,
                        url="https://10namic.ci/competitions/ligue-1",
                        season=season,
                        http_status=200,
                        content_type="text/html",
                        content_hash="abc123",
                        raw_html="<html></html>",
                    )
                )
                b.clubs.append(
                    ClubRecord(
                        source=self.source_name,
                        url="https://10namic.ci/competitions/ligue-1",
                        season=season,
                        canonical_slug="asec-mimosas",
                        name="ASEC Mimosas",
                        dedupe_key=f"club:{season}:asec-mimosas",
                        payload_hash="h-asec",
                        season_verified=True,
                        detected_season=season,
                    )
                )
                return b

        with tempfile.TemporaryDirectory() as tmpdir:
            storage = LocalJsonStagingStorage(Path(tmpdir))
            pipe = Ligue1IngestionPipeline(
                [CrashingProvider(), SkippedApiProvider(), HealthyProvider()],
                storage,
                enable_run_lock=False,
            )
            report, _persist_res = pipe.run(season="2026-2027")
            summary_file = Path(tmpdir) / "staging_run_2026-2027.json"
            self.assertTrue(summary_file.exists())
            summary_json = json.loads(summary_file.read_text(encoding="utf-8"))
            self.assertIn("source_outcomes", summary_json["summary"])

        self.assertEqual(report.source_outcomes["broken_site"]["status"], "inaccessible")
        self.assertEqual(report.source_outcomes["api_football"]["status"], "skipped")
        self.assertEqual(report.source_outcomes["10namic"]["status"], "success")
        self.assertEqual(report.source_outcomes["10namic"]["http_status"], 200)

    def test_editorial_decisions_postgrest_normalization_and_j2_j5_invariants(self) -> None:
        fake_rows = [
            {
                "decision_id": "DEC-ADMIN-TEST-J8",
                "season": "2026-2027",
                "entity_type": "match",
                "dedupe_key": "match:2026-2027:j8:co-korhogo-vs-rca",
                "target_sources": ["10namic", "afad"],
                "expected_raw_values": {"homeScore": 2, "awayScore": 1, "status": "finished", "validationStatus": "divergent"},
                "retained_values": {"status": "finished", "home_score": 2, "away_score": 1},
                "set_validated": True,
                "decided_by": "admin@onze-ci.ci",
                "decided_at": "2026-12-21T12:00:00Z",
                "justification": "Test normalisation camelCase -> snake_case",
                "evidence_urls": ["https://10namic.ci/competitions/ligue-1"],
                "provenance_notes": {"derived_from_standings_only": False},
            },
            {
                # Attempt to override protected J2 invariant MUST be filtered out!
                "decision_id": "DEC-ILLEGAL-J2",
                "season": "2026-2027",
                "entity_type": "match",
                "dedupe_key": "match:2026-2027:j2:asec-mimosas-vs-stella-club",
                "target_sources": ["10namic"],
                "expected_raw_values": {"homeScore": 1, "awayScore": 1},
                "retained_values": {"status": "finished", "home_score": 1, "away_score": 1},
                "set_validated": True,
                "decided_by": "rogue",
                "decided_at": "2026-12-21T12:00:00Z",
                "justification": "Should be ignored",
                "evidence_urls": [],
                "provenance_notes": {},
            },
        ]

        merged = load_active_editorial_decisions_from_postgrest(
            "https://rolpapzbszmfdhrfqkfy.supabase.co",
            "dummy_key",
            season="2026-2027",
            transport=lambda _u, _h, _t: (200, json.dumps([fake_rows[0]])),
        )
        j8 = next((d for d in merged if d.decision_id == "DEC-ADMIN-TEST-J8"), None)
        self.assertIsNotNone(j8)
        assert j8 is not None
        self.assertEqual(j8.expected_raw_values.get("home_score"), 2)
        self.assertEqual(j8.expected_raw_values.get("away_score"), 1)
        self.assertNotIn("validationStatus", j8.expected_raw_values)
        # Static Phase 3.16B J2 remains intact and J5 remains explicitly excluded from validation overrides
        self.assertTrue(any(d.dedupe_key == "match:2026-2027:j2:asec-mimosas-vs-stella-club" for d in merged))
        self.assertFalse(any(d.dedupe_key == "match:2026-2027:j5:sol-fc-vs-es-agboville" for d in merged))

        # Any attempt to alter protected J2/J5 invariants MUST fail closed with ValueError
        with self.assertRaises(ValueError):
            load_active_editorial_decisions_from_postgrest(
                "https://rolpapzbszmfdhrfqkfy.supabase.co",
                "dummy_key",
                season="2026-2027",
                transport=lambda _u, _h, _t: (200, json.dumps([fake_rows[1]])),
            )

        # Test merge_editorial_decisions keeps baseline invariants if empty dynamic tuple
        self.assertEqual(len(merge_editorial_decisions(())), len(APPROVED_EDITORIAL_DECISIONS))


if __name__ == "__main__":
    unittest.main()
