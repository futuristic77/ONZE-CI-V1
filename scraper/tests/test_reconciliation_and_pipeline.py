"""Tests for deduplication, cross-source divergence detection, staging history, and provider swap."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from onze_scraper.canonical import compute_payload_hash, make_standing_dedupe_key
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    SourcePriority,
    SportsDataProvider,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, RetryConfig, RobotsPolicyChecker
from onze_scraper.pipeline import Ligue1IngestionPipeline
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import LocalJsonStagingStorage

FIXTURES_DIR = Path(__file__).parent / "fixtures"


class _AllowRobots(RobotsPolicyChecker):
    def __init__(self) -> None:
        super().__init__("ONZE-Test/1.0")

    def is_allowed(self, url: str) -> bool:
        return True


class _MockProApiProvider(SportsDataProvider):
    """Simulates replacing scraping with a professional sports API without pipeline refactoring."""

    source_name = "pro_sports_api"
    provider_mode = "api_provider"
    priority = SourcePriority.SECONDARY_CONTROL_API

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)
        payload = {"club_slug": "stella-club", "rank": 1, "played": 9, "points": 16}
        bundle.standings.append(
            StandingRecord(
                source=self.source_name,
                url="https://api.example/ligue1/standings",
                season=season,
                club_slug="stella-club",
                club_name="Stella Club",
                dedupe_key=make_standing_dedupe_key(season, "stella-club"),
                payload_hash=compute_payload_hash(payload),
                rank=1,
                played=9,
                won=4,
                drawn=4,
                lost=1,
                goals_for=11,
                goals_against=7,
                goal_diff=4,
                points=16,
            )
        )
        return bundle


class TestReconciliationAndPipeline(unittest.TestCase):
    def _build_fixture_client(self) -> PoliteHttpClient:
        routes = {
            "https://afad.ci/": HttpResponse(
                url="https://afad.ci/",
                status=200,
                body=(FIXTURES_DIR / "afad_standings.html").read_text(encoding="utf-8"),
            ),
            "https://afad.ci/equipe/": HttpResponse(
                url="https://afad.ci/equipe/",
                status=200,
                body=(FIXTURES_DIR / "afad_equipe.html").read_text(encoding="utf-8"),
            ),
            "https://10namic.ci/competitions/ligue-1": HttpResponse(
                url="https://10namic.ci/competitions/ligue-1",
                status=200,
                body=(FIXTURES_DIR / "tennamic_ligue1.html").read_text(encoding="utf-8"),
            ),
        }
        return PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=1, base_delay_seconds=0.0),
            robots_checker=_AllowRobots(),
            transport=lambda u, h, t: routes[u],
            sleep_fn=lambda _: None,
        )

    def test_deduplication_and_cross_source_divergence_blocks_auto_publish(self) -> None:
        client = self._build_fixture_client()
        tennamic = TennamicCollector(http_client=client).collect("2025-2026")
        afad = AfadCollector(http_client=client).collect("2025-2026")

        report = reconcile_bundles([tennamic, afad], auto_validate_uncontested=True)

        # Duplicate player card in afad_equipe.html (and duplicate clubs across standings) collapsed
        self.assertGreaterEqual(report.duplicates_collapsed, 1)

        # ISCA differs between 10NAMIC (rank 2, 12 BP) and AFAD (rank 3, 10 BP)
        isca_diffs = [d for d in report.discrepancies if d.dedupe_key == "standing:2025-2026:isca"]
        self.assertTrue(len(isca_diffs) >= 2)
        self.assertTrue(all(d.blocks_publication for d in isca_diffs))

        isca_records = [
            s
            for b in report.bundles
            for s in b.standings
            if s.dedupe_key == "standing:2025-2026:isca"
        ]
        self.assertTrue(all(r.validation_status == ValidationStatus.DIVERGENT for r in isca_records))
        # Contradictory records MUST NEVER pass the publication gate
        self.assertFalse(can_publish_to_production(isca_records[0], report.discrepancies))

        # Agreeing records across 2 sources (Stella Club, AFAD Plateau) validate when uncontested
        stella_records = [
            s
            for b in report.bundles
            for s in b.standings
            if s.dedupe_key == "standing:2025-2026:stella-club"
        ]
        self.assertTrue(all(r.validation_status == ValidationStatus.VALIDATED for r in stella_records))
        self.assertTrue(can_publish_to_production(stella_records[0], report.discrepancies))

    def test_pending_single_source_never_auto_publishes(self) -> None:
        client = self._build_fixture_client()
        tennamic = TennamicCollector(http_client=client).collect("2025-2026")
        report = reconcile_bundles([tennamic], auto_validate_uncontested=False)

        self.assertEqual(report.validated_count, 0)
        for standing in report.bundles[0].standings:
            self.assertEqual(standing.validation_status, ValidationStatus.PENDING)
            self.assertFalse(can_publish_to_production(standing, report.discrepancies))

    def test_dry_run_staging_persists_history_and_skips_unchanged_duplicates(self) -> None:
        client = self._build_fixture_client()
        with tempfile.TemporaryDirectory() as tmpdir:
            storage = LocalJsonStagingStorage(tmpdir)
            pipeline = Ligue1IngestionPipeline(
                providers=[TennamicCollector(http_client=client), AfadCollector(http_client=client)],
                storage=storage,
            )

            _, first_persist = pipeline.run("2025-2026")
            self.assertGreater(first_persist.snapshots_saved, 0)
            self.assertGreater(first_persist.staging_records_saved, 0)
            self.assertGreater(first_persist.discrepancies_saved, 0)

            # Second identical run skips unchanged records via payload_hash deduplication
            _, second_persist = pipeline.run("2025-2026")
            self.assertEqual(second_persist.staging_records_saved, 0)
            self.assertGreater(second_persist.staging_records_unchanged_skipped, 0)

    def test_provider_swappability_with_pro_api_provider(self) -> None:
        client = self._build_fixture_client()
        with tempfile.TemporaryDirectory() as tmpdir:
            pipeline = Ligue1IngestionPipeline(
                providers=[TennamicCollector(http_client=client), _MockProApiProvider()],
                storage=LocalJsonStagingStorage(tmpdir),
            )
            report, persist = pipeline.run("2025-2026")
            self.assertEqual(persist.discrepancies_saved, 0)
            self.assertGreater(persist.staging_records_saved, 0)
            self.assertEqual(len(report.bundles), 2)

    def test_pipeline_resilience_inaccessible_source_timeout_malformed_html_and_domain_guard(self) -> None:
        # 1. Source inaccessible (HTTP 503), timeout on second URL, changed/malformed HTML on third
        def edge_transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            if url == "https://afad.ci/":
                return HttpResponse(url=url, status=503, body="Service Unavailable")
            if url == "https://afad.ci/equipe/":
                raise TimeoutError("Simulated read timeout")
            if url == "https://10namic.ci/competitions/ligue-1":
                return HttpResponse(url=url, status=200, body="<html><body><h1>Changed Layout</h1></body></html>")
            return HttpResponse(url=url, status=404, body="Not Found")

        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=2, base_delay_seconds=0.0),
            robots_checker=_AllowRobots(),
            transport=edge_transport,
            sleep_fn=lambda _: None,
        )
        afad = AfadCollector(
            http_client=client,
            squad_urls=["https://afad.ci/equipe/", "https://evil.example/equipe/"],
        )
        ten = TennamicCollector(http_client=client)

        with tempfile.TemporaryDirectory() as tmpdir:
            pipeline = Ligue1IngestionPipeline(
                providers=[ten, afad],
                storage=LocalJsonStagingStorage(tmpdir),
            )
            report, persist = pipeline.run("2025-2026")
            self.assertEqual(report.validated_count, 0)
            all_errors = [e for b in report.bundles for e in b.errors]
            error_types = {e.error_type for e in all_errors}
            self.assertIn("HTTP503", error_types)
            self.assertIn("TimeoutError", error_types)
            self.assertIn("NonAfadClubUrlRejected", error_types)
            self.assertTrue(any(e.stage == "parse" for e in all_errors))
            self.assertGreater(persist.errors_saved, 0)

    def test_supabase_connection_loss_is_captured_in_storage_errors(self) -> None:
        from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage

        client = self._build_fixture_client()
        ten_bundle = TennamicCollector(http_client=client).collect("2025-2026")
        report = reconcile_bundles([ten_bundle], auto_validate_uncontested=False)

        # Unreachable closed local port simulates sudden Supabase outage
        storage = SupabasePostgRESTStorage(
            supabase_url="http://127.0.0.1:9",
            service_role_key="dummy-key",
            timeout_seconds=1.0,
        )
        res = storage.persist_report(report, "2025-2026")
        self.assertEqual(len(res.storage_errors), 1)
        self.assertEqual(res.storage_errors[0].stage, "storage")
        self.assertEqual(res.snapshots_saved, 0)


if __name__ == "__main__":
    unittest.main()
