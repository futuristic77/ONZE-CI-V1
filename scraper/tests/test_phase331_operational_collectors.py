"""Phase 3.31 tests: operational free collectors, retries, adaptive cadence, freshness, authority hierarchy, and unlock conditions."""

from __future__ import annotations

from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import unittest

from onze_scraper.canonical import compute_payload_hash, make_match_dedupe_key
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.club_sites import ClubSiteConfig, ClubSitesCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    SportsDataProvider,
    ValidationStatus,
)
from onze_scraper.editorial_decisions import APPROVED_EDITORIAL_DECISIONS
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, RetryConfig, RobotsPolicyChecker
from onze_scraper.pipeline import (
    Ligue1IngestionPipeline,
    build_operational_free_providers,
)
from onze_scraper.prevalidation import evaluate_record_publication_readiness
from onze_scraper.reconciliation import (
    get_authority_weight,
    reconcile_bundles,
    recommend_authority_source,
)
from onze_scraper.scheduler import (
    AdaptiveRefreshScheduler,
    DEFAULT_CADENCE_POLICIES,
    evaluate_record_freshness,
)
from onze_scraper.storage.supabase_staging import LocalJsonStagingStorage


class _StubHttpClient:
    def __init__(self, responses: dict[str, HttpResponse]) -> None:
        self._responses = responses

    def fetch(self, source: str, url: str, **kwargs) -> HttpResponse | None:
        if url in self._responses:
            return self._responses[url]
        return HttpResponse(
            url=url,
            status=404,
            body="",
            headers={},
            attempts=1,
            duration_ms=5.0,
        )


class _BrokenProvider(SportsDataProvider):
    source_name = "broken_source"
    provider_mode = "scraper"

    def collect(self, season: str) -> CollectionBundle:
        raise RuntimeError("Simulated parser crash on unexpected DOM")


class _FailingHttpProvider(SportsDataProvider):
    source_name = "timeout_source"
    provider_mode = "scraper"

    def __init__(self, http_status: int | None = 500, error_type: str = "HTTP500") -> None:
        self.http_status = http_status
        self.error_type = error_type

    def collect(self, season: str) -> CollectionBundle:
        b = CollectionBundle(source=self.source_name, season=season)
        b.errors.append(
            ErrorLogRecord(
                source=self.source_name,
                url="https://example.invalid/feed",
                stage="fetch",
                error_type=self.error_type,
                error_message="Simulated transient upstream outage",
                attempt=3,
                retryable=True,
            )
        )
        return b


class TestPhase331OperationalCollectors(unittest.TestCase):
    SEASON = "2026-2027"

    def test_01_http_client_retries_transient_503_and_recovers_with_attempt_telemetry(self) -> None:
        calls = {"n": 0}

        def fake_transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
            calls["n"] += 1
            if calls["n"] < 3:
                return HttpResponse(url=url, status=503, body="Busy", headers={"Retry-After": "0"})
            return HttpResponse(
                url=url,
                status=200,
                body="<html><body>OK</body></html>",
                headers={"last-modified": "Sun, 20 Dec 2026 18:00:00 GMT"},
            )

        robots = RobotsPolicyChecker(
            "ONZE-Test/1.0",
            transport=lambda u, h, t: HttpResponse(url=u, status=200, body="User-agent: *\nAllow: /\n"),
            sleep_fn=lambda _: None,
        )
        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=3, base_delay_seconds=0.0, max_delay_seconds=0.0),
            robots_checker=robots,
            transport=fake_transport,
            sleep_fn=lambda _: None,
        )
        errors: list[ErrorLogRecord] = []
        resp = client.fetch("10namic", "https://10namic.ci/competitions/ligue-1", errors_out=errors)

        self.assertIsNotNone(resp)
        assert resp is not None
        self.assertEqual(resp.status, 200)
        self.assertEqual(resp.attempts, 3)
        self.assertEqual(resp.headers.get("last-modified"), "Sun, 20 Dec 2026 18:00:00 GMT")
        self.assertEqual(len(errors), 2)
        self.assertTrue(all(e.retryable for e in errors))

    def test_02_http_client_fails_closed_on_robots_and_403_without_bypass(self) -> None:
        robots = RobotsPolicyChecker(
            "ONZE-Test/1.0",
            transport=lambda u, h, t: HttpResponse(url=u, status=403, body="Forbidden"),
            sleep_fn=lambda _: None,
        )
        client = PoliteHttpClient(
            min_delay_seconds=0.0,
            retry_config=RetryConfig(max_attempts=2, base_delay_seconds=0.0, max_delay_seconds=0.0),
            robots_checker=robots,
            sleep_fn=lambda _: None,
        )
        errors: list[ErrorLogRecord] = []
        resp = client.fetch("fifciv", "https://www.fifciv.com/", errors_out=errors)
        self.assertIsNone(resp)
        self.assertEqual(len(errors), 1)
        self.assertEqual(errors[0].stage, "robots")
        self.assertEqual(errors[0].error_type, "RobotsHTTP403")

    def test_03_free_collectors_attach_provenance_without_inventing_missing_dates(self) -> None:
        html_10namic = """
        <html><head><title>Ligue 1 2026-2027</title></head>
        <body>
          <table>
            <tr><th>Pos</th><th>Club</th><th>MJ</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>Diff</th><th>Pts</th></tr>
            <tr><td>1</td><td>ASEC Mimosas</td><td>10</td><td>7</td><td>2</td><td>1</td><td>18</td><td>6</td><td>12</td><td>23</td></tr>
          </table>
        </body></html>
        """
        html_afad = """
        <html><head><meta property="article:modified_time" content="2026-12-20T14:30:00Z" /><title>Effectif AFAD 2026-2027</title></head>
        <body>
          <table class="sp-player-list">
            <tr><th>No</th><th>Nom</th><th>Poste</th></tr>
            <tr><td>8</td><td><a href="https://afad.ci/player/bamba-lassina/">Bamba Lassina</a></td><td>Milieu</td></tr>
          </table>
        </body></html>
        """
        html_asec = """
        <html><head><title>ASEC Mimosas 2026-2027</title></head>
        <body>
          <table>
            <tr><th>Pos</th><th>Club</th><th>MJ</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>Diff</th><th>Pts</th></tr>
            <tr><td>1</td><td>ASEC Mimosas</td><td>10</td><td>7</td><td>2</td><td>1</td><td>18</td><td>6</td><td>12</td><td>23</td></tr>
          </table>
        </body></html>
        """
        stub = _StubHttpClient(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1",
                    status=200,
                    headers={},  # Intentionally missing Last-Modified
                    body=html_10namic,
                    attempts=2,
                    duration_ms=42.5,
                ),
                "https://10namic.ci/competitions/ligue-1/journee/1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1/journee/1",
                    status=404,
                    headers={},
                    body="",
                ),
                "https://afad.ci/equipe/": HttpResponse(
                    url="https://afad.ci/equipe/",
                    status=200,
                    headers={},
                    body=html_afad,
                    attempts=1,
                    duration_ms=30.0,
                ),
                "https://www.asec.ci/season/ranking": HttpResponse(
                    url="https://www.asec.ci/season/ranking",
                    status=200,
                    headers={"last-modified": "Sun, 20 Dec 2026 19:00:00 GMT"},
                    body=html_asec,
                    attempts=1,
                    duration_ms=28.0,
                ),
                "https://www.asec.ci/season/results": HttpResponse(
                    url="https://www.asec.ci/season/results",
                    status=200,
                    headers={},
                    body="<html><body>2026-2027</body></html>",
                ),
                "https://www.asec.ci/season/team": HttpResponse(
                    url="https://www.asec.ci/season/team",
                    status=200,
                    headers={},
                    body="<html><body>Effectif</body></html>",
                ),
            }
        )

        b_ten = TennamicCollector(http_client=stub).collect(self.SEASON)
        self.assertEqual(len(b_ten.standings), 1)
        self.assertIsNone(b_ten.standings[0].source_published_at)  # Never invented
        self.assertIsNone(b_ten.standings[0].last_verified_at)
        self.assertEqual(b_ten.standings[0].stale_after_seconds, 43200)
        self.assertEqual(b_ten.snapshots[0].response_headers.get("x-onze-attempts"), "2")

        b_afad = AfadCollector(http_client=stub).collect(self.SEASON)
        self.assertEqual(len(b_afad.players), 1)
        self.assertEqual(b_afad.players[0].source_published_at, "2026-12-20T14:30:00Z")
        self.assertIsNone(b_afad.players[0].last_verified_at)

        b_asec = AsecCollector(http_client=stub).collect(self.SEASON)
        self.assertEqual(len(b_asec.standings), 1)
        self.assertEqual(b_asec.standings[0].source_published_at, "2026-12-20T19:00:00Z")

        # ClubSitesCollector also preserves provenance without fabricating missing dates
        club_cfg = ClubSiteConfig(
            club_slug="stella-club",
            club_name="Stella Club",
            squad_url="https://stellaclub.ci/effectif",
        )
        stub._responses["https://stellaclub.ci/effectif"] = HttpResponse(
            url="https://stellaclub.ci/effectif",
            status=200,
            headers={},
            body="<html><body>2026-2027<div class='squad-player'><h3>Kone Moussa</h3></div></body></html>",
        )
        b_club = ClubSitesCollector(club_configs=[club_cfg], http_client=stub).collect(self.SEASON)
        self.assertEqual(len(b_club.players), 1)
        self.assertIsNone(b_club.players[0].source_published_at)

    def test_04_adaptive_scheduler_cadence_live_disabled_cooldown_and_prolonged_failure_alerts(self) -> None:
        live_pol = DEFAULT_CADENCE_POLICIES["live_match"]
        self.assertFalse(live_pol.enabled)
        self.assertFalse(live_pol.supports_live_feed)
        self.assertEqual(live_pol.mode, "disabled_no_realtime_source")

        with tempfile.TemporaryDirectory() as tmp:
            state_path = Path(tmp) / "scheduler_state.json"
            sched = AdaptiveRefreshScheduler(state_file=state_path, failure_alert_threshold=3)

            # Live match scope always returns False cleanly
            run_live, reason_live, _ = sched.should_run_scope("10namic", "live_match", matchday_active=True)
            self.assertFalse(run_live)
            self.assertIn("Désactivé", reason_live)

            # Initial success -> cooldown deduplication prevents immediate rerun
            t0 = datetime(2026, 12, 22, 10, 0, 0, tzinfo=timezone.utc)
            sched.record_success("10namic", "results", now=t0, records_count=12, http_status=200)
            due_5m, reason_5m, _ = sched.should_run_scope(
                "10namic", "results", now=datetime(2026, 12, 22, 10, 5, 0, tzinfo=timezone.utc), matchday_active=True
            )
            self.assertFalse(due_5m)
            self.assertIn("Déduplication", reason_5m)

            # After 16m on matchday (matchday interval = 900s) -> due!
            due_16m, _, _ = sched.should_run_scope(
                "10namic", "results", now=datetime(2026, 12, 22, 10, 16, 0, tzinfo=timezone.utc), matchday_active=True
            )
            self.assertTrue(due_16m)
            # Outside matchday (normal interval = 14400s) -> not due yet
            due_normal, _, _ = sched.should_run_scope(
                "10namic", "results", now=datetime(2026, 12, 22, 10, 16, 0, tzinfo=timezone.utc), matchday_active=False
            )
            self.assertFalse(due_normal)

            # 3 consecutive failures on afad -> alert triggered, last_success_at preserved!
            sched.record_success("afad", "standings", now=t0, records_count=5, http_status=200)
            for i in range(1, 4):
                sched.record_failure(
                    "afad",
                    "standings",
                    f"HTTP500 #{i}",
                    now=datetime(2026, 12, 22, 11 + i, 0, 0, tzinfo=timezone.utc),
                    http_status=500,
                )
            alerts = sched.get_alerts()
            self.assertEqual(len(alerts), 1)
            self.assertEqual(alerts[0].source, "afad")
            self.assertEqual(alerts[0].consecutive_failures, 3)
            self.assertEqual(alerts[0].last_success_at, "2026-12-22T10:00:00Z")

            # Reload from disk and verify clean recovery clears alert
            sched2 = AdaptiveRefreshScheduler(state_file=state_path, failure_alert_threshold=3)
            self.assertEqual(len(sched2.get_alerts()), 1)
            sched2.record_success(
                "afad",
                "standings",
                now=datetime(2026, 12, 22, 15, 0, 0, tzinfo=timezone.utc),
                records_count=14,
                http_status=200,
            )
            self.assertEqual(sched2.get_alerts(), [])
            self.assertEqual(sched2.get_state("afad", "standings").consecutive_failures, 0)

    def test_05_freshness_staleness_gate_and_unlock_conditions(self) -> None:
        fresh = evaluate_record_freshness(
            fetched_at="2026-12-22T10:00:00Z",
            scope="results",
            now="2026-12-22T11:00:00Z",
        )
        self.assertEqual(fresh.freshness_status, "fresh")
        self.assertFalse(fresh.is_stale)

        aging = evaluate_record_freshness(
            fetched_at="2026-12-22T10:00:00Z",
            scope="results",  # TTL 21600s -> 75% = 16200s = 4h30
            now="2026-12-22T15:00:00Z",
        )
        self.assertEqual(aging.freshness_status, "aging")
        self.assertFalse(aging.is_stale)

        stale = evaluate_record_freshness(
            fetched_at="2026-12-22T02:00:00Z",
            scope="results",
            now="2026-12-22T12:00:00Z",
        )
        self.assertEqual(stale.freshness_status, "stale")
        self.assertTrue(stale.is_stale)

        dk = make_match_dedupe_key(self.SEASON, 4, "asec-mimosas", "afad-plateau")
        m = MatchRecord(
            source="10namic",
            url="https://10namic.ci/",
            season=self.SEASON,
            matchday=4,
            home_club_slug="asec-mimosas",
            home_club_name="ASEC Mimosas",
            away_club_slug="afad-plateau",
            away_club_name="AFAD Plateau",
            status="finished",
            home_score=1,
            away_score=0,
            dedupe_key=dk,
            payload_hash=compute_payload_hash({"dk": dk}),
            validation_status=ValidationStatus.VALIDATED,
            season_verified=True,
            season_status="verified",
            collected_at="2026-12-20T00:00:00Z",
            stale_after_seconds=21600,
        )
        dec = evaluate_record_publication_readiness(
            m,
            reference_now="2026-12-22T12:00:00Z",
        )
        self.assertFalse(dec.publish_eligible)
        self.assertIn("STALE_DATA", [r.code for r in dec.blocking_reasons])
        self.assertTrue(any("Relancer le collecteur" in cond for cond in dec.unlock_conditions))

    def test_06_authority_hierarchy_never_newest_wins_and_preserves_human_arbitration(self) -> None:
        # Newer afad (weight 0.80) vs older 10namic (weight 0.90) -> 10namic recommended, never auto-resolved
        rec_adv = recommend_authority_source(
            "afad",
            "10namic",
            "match",
            "match:2026-2027:j5:sol-fc-vs-es-agboville",
        )
        self.assertEqual(rec_adv["recommended_source"], "10namic")
        self.assertEqual(rec_adv["rule"], "authority_hierarchy_advisory_never_newest_wins")
        self.assertFalse(rec_adv["auto_resolved"])
        self.assertTrue(rec_adv["requires_human_arbitration"])
        self.assertEqual(get_authority_weight("human_arbitration", "match"), 1.0)

        # J5 (1-1 10namic vs 1-2 afad, afad newer timestamp) stays DIVERGENT/PENDING, never auto-resolved!
        dk = make_match_dedupe_key(self.SEASON, 5, "sol-fc", "es-agboville")
        b_ten = CollectionBundle(source="10namic", season=self.SEASON)
        b_ten.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/",
                season=self.SEASON,
                matchday=5,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="es-agboville",
                away_club_name="ES Agboville",
                status="finished",
                home_score=1,
                away_score=1,
                collected_at="2026-12-20T09:00:00Z",
                dedupe_key=dk,
                payload_hash=compute_payload_hash({"dk": dk, "hs": 1, "as": 1}),
                season_verified=True,
                season_status="verified",
            )
        )
        b_afad = CollectionBundle(source="afad", season=self.SEASON)
        b_afad.matches.append(
            MatchRecord(
                source="afad",
                url="https://afad.ci/",
                season=self.SEASON,
                matchday=5,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="es-agboville",
                away_club_name="ES Agboville",
                status="finished",
                home_score=1,
                away_score=2,
                collected_at="2026-12-22T09:00:00Z",  # Newer timestamp MUST NOT win
                dedupe_key=dk,
                payload_hash=compute_payload_hash({"dk": dk, "hs": 1, "as": 2}),
                season_verified=True,
                season_status="verified",
            )
        )
        rep = reconcile_bundles([b_ten, b_afad], auto_validate_uncontested=False)
        self.assertEqual(len(rep.discrepancies), 1)
        self.assertEqual(rep.discrepancies[0].resolution_status, "open")
        notes = json.loads(rep.discrepancies[0].resolution_notes or "{}")
        advisory = notes.get("authority_advisory", notes)
        self.assertEqual(advisory.get("recommended_source"), "10namic")
        self.assertFalse(advisory.get("auto_resolved"))
        self.assertNotEqual(b_ten.matches[0].validation_status, ValidationStatus.VALIDATED)

        # J2 editorial arbitration still strictly protects 0-0
        dk_j2 = make_match_dedupe_key(self.SEASON, 2, "asec-mimosas", "stella-club")
        b_j2 = CollectionBundle(source="10namic", season=self.SEASON)
        b_j2.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/",
                season=self.SEASON,
                matchday=2,
                home_club_slug="asec-mimosas",
                home_club_name="ASEC Mimosas",
                away_club_slug="stella-club",
                away_club_name="Stella Club",
                status="finished",
                home_score=1,
                away_score=1,
                dedupe_key=dk_j2,
                payload_hash=compute_payload_hash({"dk": dk_j2, "hs": 1, "as": 1}),
                season_verified=True,
                season_status="verified",
            )
        )
        reconcile_bundles([b_j2], editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        self.assertEqual(b_j2.matches[0].home_score, 0)
        self.assertEqual(b_j2.matches[0].away_score, 0)
        self.assertEqual(b_j2.matches[0].validation_status, ValidationStatus.VALIDATED)

    def test_07_operational_providers_exclude_api_football_and_isolate_failures(self) -> None:
        free_providers = build_operational_free_providers()
        names = [p.source_name for p in free_providers]
        self.assertEqual(names, ["10namic", "afad", "asec"])
        self.assertNotIn("api_football", names)

        with tempfile.TemporaryDirectory() as tmp:
            sched = AdaptiveRefreshScheduler(state_file=Path(tmp) / "sched.json", failure_alert_threshold=1)
            storage = LocalJsonStagingStorage(Path(tmp) / "dry")
            ok_provider = TennamicCollector(
                http_client=_StubHttpClient(
                    {
                        "https://10namic.ci/competitions/ligue-1": HttpResponse(
                            url="https://10namic.ci/competitions/ligue-1",
                            status=200,
                            headers={},
                            body="<html><body>Ligue 1 2026-2027</body></html>",
                        )
                    }
                ),
            )
            pipe = Ligue1IngestionPipeline(
                providers=[_BrokenProvider(), _FailingHttpProvider(), ok_provider],
                storage=storage,
                scheduler=sched,
                enable_run_lock=False,
            )
            report, persist = pipe.run(self.SEASON)
            self.assertTrue(persist.run_status_confirmed)
            self.assertEqual(len(report.bundles), 3)
            self.assertTrue(any(al["source"] == "broken_source" for al in report.alerts))
            self.assertIn("sources_by_freshness", report.freshness_summary)
            self.assertFalse(report.cadence_summary["policies"]["live_match"]["enabled"])


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
