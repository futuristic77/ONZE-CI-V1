"""Local unit & integration tests for ONZE CI Phases 3.9.1 & 3.9.2 hardening."""

from __future__ import annotations

import json
import tempfile
import unittest
import urllib.error
from pathlib import Path

from onze_scraper.canonical import CANONICAL_CLUBS, make_match_dedupe_key, make_standing_dedupe_key, normalize_club_name
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    MatchRecord,
    RawSnapshot,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, RetryConfig, RobotsPolicyChecker
from onze_scraper.pipeline import ConcurrentPipelineRunError, Ligue1IngestionPipeline, PipelineRunLock
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import LocalJsonStagingStorage, SupabasePostgRESTStorage

try:
    from test_supabase_staging_contract import _MockPostgRESTState, _start_mock_postgrest
except ImportError:  # pragma: no cover
    from tests.test_supabase_staging_contract import _MockPostgRESTState, _start_mock_postgrest

FIXTURES_DIR = Path(__file__).parent / "fixtures"


class _AllowRobots(RobotsPolicyChecker):
    def __init__(self) -> None:
        super().__init__("ONZE-Test/1.0")

    def is_allowed(self, url: str) -> bool:
        return True


def _mock_client(routes: dict[str, HttpResponse]) -> PoliteHttpClient:
    return PoliteHttpClient(
        min_delay_seconds=0.0,
        retry_config=RetryConfig(max_attempts=1, base_delay_seconds=0.0),
        robots_checker=_AllowRobots(),
        transport=lambda url, headers, timeout: routes[url],
        sleep_fn=lambda _: None,
    )


class TestPhase39Hardening(unittest.TestCase):
    def test_tennamic_dom_separates_club_names_and_indicators(self) -> None:
        html = (FIXTURES_DIR / "tennamic_ligue1_dom_indicators.html").read_text(encoding="utf-8")
        client = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=html,
                )
            }
        )
        bundle = TennamicCollector(http_client=client).collect("2026-2027")

        self.assertEqual(bundle.season_verification_status, "verified")
        self.assertEqual(bundle.detected_season, "2026-2027")

        by_slug = {s.club_slug: s for s in bundle.standings}
        for slug, expected_name in (
            ("bouake-fc", "Bouaké FC"),
            ("es-agboville", "ES Agboville"),
            ("zoman-fc", "Zoman FC"),
            ("us-tchologo", "US Tchologo"),
        ):
            self.assertIn(slug, by_slug)
            self.assertEqual(by_slug[slug].club_name, expected_name)
            self.assertEqual(by_slug[slug].standing_indicator, "-1")
            self.assertTrue(by_slug[slug].season_verified)

        # Yakro FC must remain independent from Yamoussoukro FC
        self.assertIn("yakro-fc", by_slug)
        self.assertEqual(by_slug["yakro-fc"].club_name, "Yakro FC")
        self.assertIsNone(by_slug["yakro-fc"].standing_indicator)
        self.assertNotIn("yamoussoukro-fc", by_slug)

        # Legitimate numeric club names must never be stripped of trailing numbers
        self.assertIn("fc-105", by_slug)
        self.assertEqual(by_slug["fc-105"].club_name, "FC 105")
        self.assertIn("as-abidjan-2", by_slug)
        self.assertEqual(by_slug["as-abidjan-2"].club_name, "AS Abidjan 2")

        # Ambiguous match status must NOT be converted automatically to 'finished'
        ambiguous_match = next(m for m in bundle.matches if m.home_club_slug == "us-tchologo")
        self.assertEqual(ambiguous_match.away_club_slug, "yakro-fc")
        self.assertEqual(ambiguous_match.status, "unknown")
        self.assertEqual(ambiguous_match.home_score, 2)
        self.assertEqual(ambiguous_match.away_score, 0)

    def test_club_normalization_aliases_numeric_names_and_distinct_yakro(self) -> None:
        self.assertEqual(normalize_club_name("Bouaké FC"), ("bouake-fc", "Bouaké FC"))
        self.assertEqual(normalize_club_name("Bouaké"), ("bouake-fc", "Bouaké FC"))
        self.assertEqual(normalize_club_name("ES Agboville"), ("es-agboville", "ES Agboville"))
        self.assertEqual(normalize_club_name("ES d'Agboville"), ("es-agboville", "ES Agboville"))
        self.assertEqual(normalize_club_name("Zoman FC"), ("zoman-fc", "Zoman FC"))
        self.assertEqual(normalize_club_name("US Tchologo"), ("us-tchologo", "US Tchologo"))
        self.assertIn("us-tchologo", CANONICAL_CLUBS)

        # Yakro FC and Yamoussoukro FC must NEVER auto-merge
        yakro = normalize_club_name("Yakro FC")
        yamoussoukro = normalize_club_name("Yamoussoukro FC")
        self.assertEqual(yakro, ("yakro-fc", "Yakro FC"))
        self.assertEqual(yamoussoukro, ("yamoussoukro-fc", "Yamoussoukro FC"))
        self.assertNotEqual(yakro[0], yamoussoukro[0])

        # Names containing legitimate numbers or suffixes remain intact
        self.assertEqual(normalize_club_name("FC 105"), ("fc-105", "FC 105"))
        self.assertEqual(normalize_club_name("AS Abidjan 2"), ("as-abidjan-2", "AS Abidjan 2"))
        self.assertEqual(normalize_club_name("Olympique 1984"), ("olympique-1984", "Olympique 1984"))

    def _build_divergent_report(self, season: str = "2026-2027"):
        b1 = CollectionBundle(source="10namic", season=season)
        b1.snapshots.append(
            RawSnapshot(source="10namic", url="https://10namic.ci/", season=season, content_hash="h1", raw_html="<html/>")
        )
        b1.standings.append(
            StandingRecord(
                source="10namic",
                url="https://10namic.ci/",
                season=season,
                club_slug="isca",
                club_name="ISCA",
                dedupe_key=make_standing_dedupe_key(season, "isca"),
                payload_hash="p1",
                rank=2,
                played=9,
                won=4,
                drawn=2,
                lost=3,
                goals_for=12,
                goals_against=9,
                goal_diff=3,
                points=14,
                season_verified=True,
                detected_season=season,
            )
        )
        b2 = CollectionBundle(source="afad", season=season)
        b2.snapshots.append(
            RawSnapshot(source="afad", url="https://afad.ci/", season=season, content_hash="h2", raw_html="<html/>")
        )
        b2.standings.append(
            StandingRecord(
                source="afad",
                url="https://afad.ci/",
                season=season,
                club_slug="isca",
                club_name="ISCA",
                dedupe_key=make_standing_dedupe_key(season, "isca"),
                payload_hash="p2",
                rank=3,
                played=9,
                won=4,
                drawn=2,
                lost=3,
                goals_for=10,
                goals_against=9,
                goal_diff=1,
                points=14,
                season_verified=True,
                detected_season=season,
            )
        )
        return reconcile_bundles([b1, b2], auto_validate_uncontested=False)

    def test_discrepancy_deduplication_and_reopening_in_local_json_storage(self) -> None:
        report = self._build_divergent_report("2026-2027")
        expected_diff_count = len(report.discrepancies)
        self.assertGreaterEqual(expected_diff_count, 2)

        with tempfile.TemporaryDirectory() as tmpdir:
            storage = LocalJsonStagingStorage(tmpdir)
            res1 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res1.discrepancies_saved, expected_diff_count)
            self.assertEqual(res1.discrepancies_unchanged_skipped, 0)

            # Second identical run must NOT reinsert open discrepancies
            res2 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res2.discrepancies_saved, 0)
            self.assertEqual(res2.discrepancies_unchanged_skipped, expected_diff_count)

            # Simulate human resolution on one discrepancy (never automatic)
            state_file = Path(tmpdir) / "discrepancies_state.json"
            events = json.loads(state_file.read_text(encoding="utf-8"))
            resolved_target_id = events[0]["id"]
            events[0]["resolution_status"] = "accepted_primary"
            events[0]["resolved_by"] = "admin@onze-ci"
            events[0]["resolved_at"] = "2026-12-15T12:00:00Z"
            state_file.write_text(json.dumps(events, indent=2), encoding="utf-8")

            # Run 3: resolved discrepancy reoccurs -> old row preserved intact + new open event created
            res3 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res3.discrepancies_reopened, 1)
            self.assertEqual(res3.discrepancies_saved, 1)
            self.assertEqual(res3.discrepancies_unchanged_skipped, expected_diff_count - 1)

            after_events = json.loads(state_file.read_text(encoding="utf-8"))
            self.assertEqual(len(after_events), expected_diff_count + 1)
            preserved = next(e for e in after_events if e["id"] == resolved_target_id)
            self.assertEqual(preserved["resolution_status"], "accepted_primary")
            self.assertEqual(preserved["resolved_by"], "admin@onze-ci")
            reopened = after_events[-1]
            self.assertEqual(reopened["resolution_status"], "open")
            self.assertEqual(reopened["reopened_from_id"], resolved_target_id)
            self.assertIn(resolved_target_id, reopened["resolution_notes"])

    def test_discrepancy_deduplication_and_reopening_against_postgrest_mock(self) -> None:
        report = self._build_divergent_report("2026-2027")
        expected_diff_count = len(report.discrepancies)
        state = _MockPostgRESTState()
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret")
            res1 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res1.discrepancies_saved, expected_diff_count)
            self.assertEqual(len(state.tables["ingest_discrepancies"]), expected_diff_count)

            # Repeat run: identical open discrepancies are skipped
            res2 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res2.discrepancies_saved, 0)
            self.assertEqual(res2.discrepancies_unchanged_skipped, expected_diff_count)
            self.assertEqual(len(state.tables["ingest_discrepancies"]), expected_diff_count)

            # Human resolves row 0
            resolved_row = state.tables["ingest_discrepancies"][0]
            resolved_id = resolved_row["id"]
            resolved_row["resolution_status"] = "resolved"
            resolved_row["resolved_by"] = "auditor@onze-ci"
            resolved_row["resolved_at"] = "2026-12-15T12:30:00Z"

            # Reoccurrence creates a NEW open row and keeps old resolved row untouched
            res3 = storage.persist_report(report, "2026-2027")
            self.assertEqual(res3.discrepancies_reopened, 1)
            self.assertEqual(res3.discrepancies_saved, 1)
            self.assertEqual(len(state.tables["ingest_discrepancies"]), expected_diff_count + 1)
            self.assertEqual(state.tables["ingest_discrepancies"][0]["resolution_status"], "resolved")
            self.assertEqual(state.tables["ingest_discrepancies"][-1]["resolution_status"], "open")
            self.assertIn(resolved_id, state.tables["ingest_discrepancies"][-1]["resolution_notes"])
        finally:
            server.shutdown()
            server.server_close()

    def test_standing_math_and_duplicate_rank_quarantine_without_auto_correction(self) -> None:
        html = (FIXTURES_DIR / "tennamic_anomalies.html").read_text(encoding="utf-8")
        client = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=html,
                )
            }
        )
        bundle = TennamicCollector(http_client=client).collect("2026-2027")
        report = reconcile_bundles([bundle], auto_validate_uncontested=True)

        standings_by_slug = {s.club_slug: s for s in report.bundles[0].standings}
        # All 4 anomaly rows must be REJECTED/quarantined & never auto-corrected
        self.assertEqual(standings_by_slug["stella-club"].played, 10)
        self.assertEqual(standings_by_slug["stella-club"].validation_status, ValidationStatus.REJECTED)
        self.assertIn("played (10) != won+drawn+lost", standings_by_slug["stella-club"].quarantine_reason or "")

        self.assertEqual(standings_by_slug["isca"].points, 20)
        self.assertEqual(standings_by_slug["isca"].validation_status, ValidationStatus.REJECTED)
        self.assertIn("Duplicate rank 2", standings_by_slug["isca"].quarantine_reason or "")
        self.assertIn("points (20) != 3*won+drawn", standings_by_slug["isca"].quarantine_reason or "")

        self.assertEqual(standings_by_slug["afad-plateau"].goal_diff, 9)
        self.assertEqual(standings_by_slug["afad-plateau"].validation_status, ValidationStatus.REJECTED)
        self.assertIn("goal_diff (9) != goals_for-goals_against", standings_by_slug["afad-plateau"].quarantine_reason or "")

        self.assertEqual(standings_by_slug["soa"].points, -3)
        self.assertEqual(standings_by_slug["soa"].validation_status, ValidationStatus.REJECTED)

        error_types = {e.error_type for e in report.bundles[0].errors}
        self.assertIn("StandingPlayedMismatch", error_types)
        self.assertIn("StandingNegativeOrInvalidValue", error_types)

        # Even if forcibly marked VALIDATED, publication gate refuses corrupted standing
        for rec in standings_by_slug.values():
            rec.validation_status = ValidationStatus.VALIDATED
            self.assertFalse(can_publish_to_production(rec, report.discrepancies))

    def test_match_consistency_checks_and_no_ambiguous_confirmation(self) -> None:
        html = (FIXTURES_DIR / "tennamic_anomalies.html").read_text(encoding="utf-8")
        client = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=html,
                )
            }
        )
        bundle = TennamicCollector(http_client=client).collect("2026-2027")

        # Also add negative score, invalid ISO date, and ambiguous status directly to cover all match checks
        bundle.matches.extend(
            [
                MatchRecord(
                    source="10namic",
                    url="https://10namic.ci/",
                    season="2026-2027",
                    matchday=1,
                    home_club_slug="soa",
                    home_club_name="SOA",
                    away_club_slug="isca",
                    away_club_name="ISCA",
                    status="finished",
                    home_score=-1,
                    away_score=2,
                    dedupe_key=make_match_dedupe_key("2026-2027", 1, "soa", "isca"),
                    payload_hash="m-neg",
                    season_verified=True,
                ),
                MatchRecord(
                    source="10namic",
                    url="https://10namic.ci/",
                    season="2026-2027",
                    matchday=2,
                    home_club_slug="soa",
                    home_club_name="SOA",
                    away_club_slug="rca",
                    away_club_name="RCA",
                    status="scheduled",
                    kickoff_at="not-a-valid-date",
                    dedupe_key=make_match_dedupe_key("2026-2027", 2, "soa", "rca"),
                    payload_hash="m-date",
                    season_verified=True,
                ),
                MatchRecord(
                    source="10namic",
                    url="https://10namic.ci/",
                    season="2026-2027",
                    matchday=3,
                    home_club_slug="stella-club",
                    home_club_name="Stella Club",
                    away_club_slug="zoman-fc",
                    away_club_name="Zoman FC",
                    status="unknown",
                    home_score=1,
                    away_score=0,
                    dedupe_key=make_match_dedupe_key("2026-2027", 3, "stella-club", "zoman-fc"),
                    payload_hash="m-unk",
                    season_verified=True,
                ),
            ]
        )

        report = reconcile_bundles([bundle], auto_validate_uncontested=True)
        for m in report.bundles[0].matches:
            self.assertEqual(m.validation_status, ValidationStatus.REJECTED)
            self.assertIsNotNone(m.quarantine_reason)
            self.assertFalse(can_publish_to_production(m, report.discrepancies))

        error_types = {e.error_type for e in report.bundles[0].errors}
        self.assertTrue(
            {
                "MatchFinishedWithoutScore",
                "MatchScheduledWithScore",
                "MatchPostponedOrCancelledWithScore",
                "MatchSameTeam",
                "MatchNegativeScore",
                "MatchInvalidDate",
                "MatchAmbiguousStatus",
            }.issubset(error_types)
        )

    def test_missing_or_contradictory_season_blocks_promotion_and_quarantines(self) -> None:
        # 1. Missing season metadata -> unverified, no season invented, blocks promotion even if 2 sources agree
        missing_html = (FIXTURES_DIR / "tennamic_missing_season.html").read_text(encoding="utf-8")
        client1 = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=missing_html,
                ),
                "https://afad.ci/": HttpResponse(
                    url="https://afad.ci/",
                    status=200,
                    body="""
                    <html><body>
                    <table class="sp-league-table">
                      <tr><td>1</td><td>Stella Club</td><td>9</td><td>4</td><td>4</td><td>1</td><td>11</td><td>7</td><td>4</td><td>16</td></tr>
                    </table>
                    </body></html>
                    """,
                ),
                "https://afad.ci/equipe/": HttpResponse(url="https://afad.ci/equipe/", status=404, body=""),
            }
        )
        ten_missing = TennamicCollector(http_client=client1).collect("2026-2027")
        afad_missing = AfadCollector(http_client=client1, squad_urls=[]).collect("2026-2027")

        self.assertEqual(ten_missing.season_verification_status, "unverified")
        self.assertIsNone(ten_missing.detected_season)
        self.assertTrue(any(e.error_type == "SeasonUnverified" for e in ten_missing.errors))
        self.assertFalse(ten_missing.standings[0].season_verified)

        report_unverified = reconcile_bundles([ten_missing, afad_missing], auto_validate_uncontested=True)
        self.assertEqual(report_unverified.validated_count, 0)
        for s in report_unverified.bundles[0].standings:
            self.assertEqual(s.validation_status, ValidationStatus.PENDING)
            self.assertFalse(can_publish_to_production(s, report_unverified.discrepancies))

        # 2. Contradictory season (HTML is 2026-2027, --season requested is 2025-2026) -> quarantined
        html_2627 = (FIXTURES_DIR / "tennamic_ligue1_dom_indicators.html").read_text(encoding="utf-8")
        client2 = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=html_2627,
                )
            }
        )
        contradictory_bundle = TennamicCollector(http_client=client2).collect("2025-2026")
        self.assertEqual(contradictory_bundle.season_verification_status, "contradictory")
        self.assertEqual(contradictory_bundle.detected_season, "2026-2027")
        self.assertTrue(any(e.error_type == "SeasonMismatchQuarantine" for e in contradictory_bundle.errors))
        self.assertTrue(
            all(
                r.validation_status == ValidationStatus.REJECTED and "contradicts" in (r.quarantine_reason or "")
                for r in [*contradictory_bundle.standings, *contradictory_bundle.matches, *contradictory_bundle.clubs]
            )
        )

    def test_robots_txt_500_and_network_error_fail_closed_after_limited_retries(self) -> None:
        # 1. HTTP 500 on robots.txt must retry limited times and quarantine origin (NEVER allow)
        robots_calls = 0
        page_called = False

        def transport_500(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            nonlocal robots_calls, page_called
            if url.endswith("/robots.txt"):
                robots_calls += 1
                return HttpResponse(url=url, status=500, body="Internal Server Error")
            page_called = True
            return HttpResponse(url=url, status=200, body="<html>should not fetch</html>")

        sleeps: list[float] = []
        checker_500 = RobotsPolicyChecker(
            "ONZE-Test/1.0",
            max_attempts=2,
            retry_delay_seconds=0.1,
            transport=transport_500,
            sleep_fn=sleeps.append,
        )
        client_500 = PoliteHttpClient(
            min_delay_seconds=0.0,
            robots_checker=checker_500,
            transport=transport_500,
            sleep_fn=sleeps.append,
        )
        errors_500 = []
        resp = client_500.fetch("fifciv", "https://fifciv.com/competitions", errors_out=errors_500)
        self.assertIsNone(resp)
        self.assertFalse(page_called)
        self.assertEqual(robots_calls, 2)
        self.assertEqual(len(sleeps), 1)
        self.assertEqual(len(errors_500), 1)
        self.assertEqual(errors_500[0].stage, "robots")
        self.assertEqual(errors_500[0].error_type, "RobotsHTTP500")
        self.assertTrue(errors_500[0].context.get("quarantined"))

        # 2. Network error on robots.txt must fail closed after limited retries
        net_calls = 0

        def transport_net_err(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            nonlocal net_calls
            if url.endswith("/robots.txt"):
                net_calls += 1
                raise TimeoutError("robots timeout")
            raise AssertionError("Target page must not be fetched when robots.txt fails")

        checker_net = RobotsPolicyChecker(
            "ONZE-Test/1.0",
            max_attempts=2,
            retry_delay_seconds=0.0,
            transport=transport_net_err,
            sleep_fn=lambda _: None,
        )
        res_net = checker_net.check_allowed("https://unreachable.example/ligue-1")
        self.assertFalse(res_net.allowed)
        self.assertTrue(res_net.quarantined)
        self.assertEqual(net_calls, 2)
        self.assertEqual(res_net.error_type, "RobotsTimeoutError")

        # 3. HTTP 404 on robots.txt remains allowed per RFC 9309
        checker_404 = RobotsPolicyChecker(
            "ONZE-Test/1.0",
            max_attempts=2,
            transport=lambda u, h, t: HttpResponse(url=u, status=404, body="Not Found"),
            sleep_fn=lambda _: None,
        )
        self.assertTrue(checker_404.is_allowed("https://10namic.ci/competitions/ligue-1"))

    def test_concurrent_pipeline_run_lock_blocks_overlap_and_releases_cleanly(self) -> None:
        html = (FIXTURES_DIR / "tennamic_ligue1_dom_indicators.html").read_text(encoding="utf-8")
        client = _mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    body=html,
                )
            }
        )

        with tempfile.TemporaryDirectory() as lock_dir, tempfile.TemporaryDirectory() as out_dir:
            storage = LocalJsonStagingStorage(out_dir)
            scope = storage.lock_scope("2026-2027")

            # Holding lock simulates an already-running pipeline execution
            with PipelineRunLock(scope, season="2026-2027", lock_dir=lock_dir):
                pipeline = Ligue1IngestionPipeline(
                    providers=[TennamicCollector(http_client=client)],
                    storage=storage,
                    enable_run_lock=True,
                    lock_dir=lock_dir,
                )
                with self.assertRaises(ConcurrentPipelineRunError):
                    pipeline.run("2026-2027")

        # Once lock is released, subsequent pipeline run succeeds cleanly
            pipeline_after = Ligue1IngestionPipeline(
                providers=[TennamicCollector(http_client=client)],
                storage=storage,
                enable_run_lock=True,
                lock_dir=lock_dir,
            )
            report, persist = pipeline_after.run("2026-2027")
            self.assertGreater(persist.staging_records_saved, 0)
            self.assertGreater(len(report.bundles[0].standings), 0)
            self.assertTrue(persist.run_status_confirmed)

    def test_shared_python_sql_sha256_vectors_and_null_vs_empty(self) -> None:
        from onze_scraper.canonical import make_discrepancy_dedupe_key

        expected_vectors = {
            "119588de0cfd484d1f8f60b17720eb030ca1680dfc3e5548b2baf6151a54cf1f": dict(
                season="2026-2027",
                entity_type="standing",
                dedupe_key="standing:2026-2027:isca",
                field_name="points",
                primary_source="10namic",
                primary_value="19",
                secondary_source="afad",
                secondary_value="14",
            ),
            "72f4d1e5116fa9bad66f01dd9d24961044e6372ce1da9bf1c2757ef8d1c98c80": dict(
                season="2026-2027",
                entity_type="club",
                dedupe_key="club:2026-2027:bouake-fc",
                field_name="stadium",
                primary_source="10namic",
                primary_value=None,
                secondary_source="afad",
                secondary_value="Stade de la Paix",
            ),
            "eeb70c9fbcbf6a11dccbb3b2ef89bbd763bd097ec36c62e1c14b64b1dac13089": dict(
                season="2026-2027",
                entity_type="club",
                dedupe_key="club:2026-2027:bouake-fc",
                field_name="stadium",
                primary_source="10namic",
                primary_value="",
                secondary_source="afad",
                secondary_value="Stade de la Paix",
            ),
            "a9f73e39aa6cd359ed4ef7328a9c799d910d8051c0ff4db057de25037e0f982e": dict(
                season="2026-2027",
                entity_type="club",
                dedupe_key="club:2026-2027:stade-abidjan",
                field_name="name",
                primary_source="club_site:stade",
                primary_value='Stade d’Abidjan | Élite "A"',
                secondary_source="10namic",
                secondary_value="Stade Abidjan\nL1",
            ),
            "eb3b451e9a5f6473cb8065934ded6c8ff553566990a800264a1a7515c56dca15": dict(
                season="2026-2027",
                entity_type="match",
                dedupe_key="match:2026-2027:j5:yakro-fc-vs-us-tchologo",
                field_name="venue",
                primary_source="10namic",
                primary_value="N|S:123|\\",
                secondary_source="afad",
                secondary_value="S:|N",
            ),
        }

        post_verify_sql = (
            Path(__file__).resolve().parents[2]
            / "supabase"
            / "proposals"
            / "20261215000001_ligue1_staging_hardening_post_verify.sql"
        ).read_text(encoding="utf-8")

        for expected_hash, kwargs in expected_vectors.items():
            actual = make_discrepancy_dedupe_key(**kwargs)
            self.assertEqual(actual, expected_hash)
            self.assertIn(expected_hash, post_verify_sql)

    def test_all_to_row_serializations_and_ftf_points_adjustment(self) -> None:
        from onze_scraper.contracts import ClubRecord, PlayerRecord

        club = ClubRecord(
            source="10namic",
            url="https://10namic.ci/",
            season="2026-2027",
            canonical_slug="us-tchologo",
            name="US Tchologo",
            dedupe_key="club:2026-2027:us-tchologo",
            payload_hash="ch1",
            season_verified=True,
            detected_season="2026-2027",
            quarantine_reason=None,
        ).to_row("run-1", "snap-1")
        self.assertIs(club["season_verified"], True)
        self.assertEqual(club["detected_season"], "2026-2027")
        self.assertIsNone(club["quarantine_reason"])

        player = PlayerRecord(
            source="afad",
            url="https://afad.ci/equipe/",
            season="2026-2027",
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name="Test Joueur",
            dedupe_key="player:2026-2027:afad-plateau:test-joueur",
            payload_hash="ph1",
            club_ownership_verified=True,
            ownership_note="Verified",
            season_verified=False,
            detected_season=None,
            quarantine_reason="Season unverified",
        ).to_row("run-1", "snap-2")
        self.assertIs(player["season_verified"], False)
        self.assertEqual(player["quarantine_reason"], "Season unverified")

        match = MatchRecord(
            source="10namic",
            url="https://10namic.ci/",
            season="2026-2027",
            home_club_slug="bouake-fc",
            home_club_name="Bouaké FC",
            away_club_slug="zoman-fc",
            away_club_name="Zoman FC",
            status="finished",
            home_score=2,
            away_score=1,
            dedupe_key="match:2026-2027:j1:bouake-fc-vs-zoman-fc",
            payload_hash="mh1",
            season_verified=True,
            detected_season="2026-2027",
        ).to_row("run-1", "snap-3")
        self.assertIs(match["season_verified"], True)
        self.assertEqual(match["detected_season"], "2026-2027")
        self.assertIn("quarantine_reason", match)

        # Documented official FTF sanction (-3 pts) passes validation; undocumented fails
        ftf_sanctioned = StandingRecord(
            source="10namic",
            url="https://10namic.ci/",
            season="2026-2027",
            club_slug="zoman-fc",
            club_name="Zoman FC",
            dedupe_key="standing:2026-2027:zoman-fc",
            payload_hash="sh1",
            rank=5,
            played=4,
            won=2,
            drawn=1,
            lost=1,
            goals_for=5,
            goals_against=3,
            goal_diff=2,
            points=4,  # 3*2 + 1 - 3 = 4
            standing_indicator="-1",
            points_adjustment=-3,
            points_adjustment_reason="Décision FTF -3 pts",
            season_verified=True,
            detected_season="2026-2027",
            validation_status=ValidationStatus.VALIDATED,
        )
        s_row = ftf_sanctioned.to_row("run-1", "snap-4")
        self.assertEqual(s_row["standing_indicator"], "-1")
        self.assertEqual(s_row["points_adjustment"], -3)
        self.assertEqual(s_row["points_adjustment_reason"], "Décision FTF -3 pts")
        self.assertTrue(can_publish_to_production(ftf_sanctioned, []))

        ftf_unjustified = StandingRecord(
            source="10namic",
            url="https://10namic.ci/",
            season="2026-2027",
            club_slug="rca",
            club_name="RCA",
            dedupe_key="standing:2026-2027:rca",
            payload_hash="sh2",
            rank=6,
            played=4,
            won=2,
            drawn=1,
            lost=1,
            goals_for=5,
            goals_against=3,
            goal_diff=2,
            points=4,
            points_adjustment=-3,
            points_adjustment_reason=None,
            season_verified=True,
            validation_status=ValidationStatus.VALIDATED,
        )
        self.assertFalse(can_publish_to_production(ftf_unjustified, []))

        disc_row = DiscrepancyRecord(
            season="2026-2027",
            entity_type="standing",
            dedupe_key="standing:2026-2027:isca",
            field_name="points",
            primary_source="10namic",
            primary_value="19",
            secondary_source="afad",
            secondary_value="14",
            reopened_from_id="00000000-0000-0000-0000-000000000001",
        ).to_row("run-1")
        self.assertEqual(len(disc_row["discrepancy_key"]), 64)
        self.assertEqual(disc_row["reopened_from_id"], "00000000-0000-0000-0000-000000000001")

    def test_concurrent_discrepancy_409_and_reopen_fk_in_postgrest_mock(self) -> None:
        report = self._build_divergent_report("2026-2027")
        state = _MockPostgRESTState()
        state.simulate_concurrent_open_discrepancy_race = True
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret")
            # First discrepancy hits a simulated 409 race where peer already inserted open row -> unchanged_skipped
            res_race = storage.persist_report(report, "2026-2027")
            self.assertEqual(res_race.storage_errors, [])
            self.assertEqual(res_race.discrepancies_unchanged_skipped, 1)
            self.assertEqual(res_race.discrepancies_saved, len(report.discrepancies) - 1)

            # Resolve row 0 and re-run -> reopened_from_id is populated cleanly
            target_row = state.tables["ingest_discrepancies"][0]
            target_id = target_row["id"]
            target_row["resolution_status"] = "resolved"
            target_row["resolved_by"] = "auditor@onze-ci"
            target_row["resolved_at"] = "2026-12-15T13:00:00Z"

            res_reopen = storage.persist_report(report, "2026-2027")
            self.assertEqual(res_reopen.discrepancies_reopened, 1)
            reopened_row = state.tables["ingest_discrepancies"][-1]
            self.assertEqual(reopened_row["reopened_from_id"], target_id)
            self.assertEqual(reopened_row["discrepancy_key"], target_row["discrepancy_key"])

            # Unrelated 409 (no open row exists for discrepancy_key) must NOT be masked!
            state.force_unrelated_409_on_discrepancy = True
            target_row2 = state.tables["ingest_discrepancies"][1]
            target_row2["resolution_status"] = "resolved"
            target_row2["resolved_by"] = "auditor@onze-ci"
            target_row2["resolved_at"] = "2026-12-15T13:05:00Z"
            res_err = storage.persist_report(report, "2026-2027")
            self.assertTrue(any(e.error_type == "HTTP409" for e in res_err.storage_errors))
            self.assertEqual(res_err.run_status, "failed")
        finally:
            server.shutdown()
            server.server_close()

    def test_pipeline_cli_write_requires_explicit_staging_isolation(self) -> None:
        import os
        from contextlib import redirect_stderr
        from io import StringIO
        from onze_scraper import pipeline

        saved = {
            k: os.environ.get(k)
            for k in (
                "SUPABASE_URL",
                "SUPABASE_SERVICE_ROLE_KEY",
                "STAGING_SUPABASE_URL",
                "STAGING_SUPABASE_SERVICE_ROLE_KEY",
                "STAGING_SUPABASE_PUBLISHABLE_KEY",
            )
        }
        try:
            os.environ["SUPABASE_URL"] = "https://prodref12345.supabase.co"
            os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "prod-svc-secret"
            os.environ["STAGING_SUPABASE_URL"] = "https://prodref12345.supabase.co"
            os.environ["STAGING_SUPABASE_SERVICE_ROLE_KEY"] = "stg-svc-secret"
            os.environ["STAGING_SUPABASE_PUBLISHABLE_KEY"] = "stg-pub-secret"

            # Default storage must NEVER fall back to SUPABASE_URL (Production)
            default_storage = SupabasePostgRESTStorage()
            self.assertEqual(default_storage.supabase_url, "https://prodref12345.supabase.co")

            os.environ.pop("STAGING_SUPABASE_URL", None)
            os.environ.pop("STAGING_SUPABASE_SERVICE_ROLE_KEY", None)
            default_no_staging = SupabasePostgRESTStorage()
            self.assertEqual(default_no_staging.supabase_url, "")
            self.assertFalse(default_no_staging.is_configured())

            # Neither --dry-run nor --write -> refused
            err_buf = StringIO()
            with redirect_stderr(err_buf):
                rc1 = pipeline.main(["--season", "2025-2026"])
            self.assertEqual(rc1, 2)

            # --write without --confirm-isolated-staging -> refused
            err_buf2 = StringIO()
            with redirect_stderr(err_buf2):
                rc2 = pipeline.main(["--season", "2025-2026", "--write"])
            self.assertEqual(rc2, 2)
            self.assertIn("confirm-isolated-staging", err_buf2.getvalue())

            # --write --confirm-isolated-staging when STAGING_SUPABASE_URL matches PROD -> refused
            os.environ["STAGING_SUPABASE_URL"] = "https://prodref12345.supabase.co"
            os.environ["STAGING_SUPABASE_SERVICE_ROLE_KEY"] = "prod-svc-secret"
            os.environ["STAGING_SUPABASE_PUBLISHABLE_KEY"] = "stg-pub-secret"
            err_buf3 = StringIO()
            with redirect_stderr(err_buf3):
                rc3 = pipeline.main(["--season", "2025-2026", "--write", "--confirm-isolated-staging"])
            self.assertEqual(rc3, 2)
            self.assertIn("isolation check failed", err_buf3.getvalue())
        finally:
            for k, v in saved.items():
                if v is not None:
                    os.environ[k] = v
                else:
                    os.environ.pop(k, None)

    def test_python_pg_ssl_verify_full_and_ca_pinning(self) -> None:
        from onze_scraper.run_staging_postgres_validation import (
            SUPABASE_ROOT_2021_CA_SHA256,
            build_pg_ssl_kwargs,
            verify_staging_isolation,
        )

        kwargs = build_pg_ssl_kwargs(
            "postgresql://postgres.stagingref99999:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres"
        )
        self.assertEqual(kwargs["sslmode"], "verify-full")
        ca_path = Path(kwargs["sslrootcert"])
        self.assertTrue(ca_path.exists())
        import hashlib

        self.assertEqual(hashlib.sha256(ca_path.read_bytes()).hexdigest(), SUPABASE_ROOT_2021_CA_SHA256)

        with self.assertRaises(RuntimeError):
            build_pg_ssl_kwargs("postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=disable")

        ok, errs, _ = verify_staging_isolation(
            {
                "SUPABASE_URL": "https://prodprojref12345.supabase.co",
                "STAGING_PG_DSN": "postgresql://postgres.stagingref99999:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=prefer",
            }
        )
        self.assertFalse(ok)
        self.assertTrue(any("insecure sslmode" in e for e in errs))


if __name__ == "__main__":
    unittest.main()
