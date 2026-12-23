"""Phase 3.29 non-regression tests: public source resilience, 4-state season governance, and reconciliation."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from onze_scraper.anomalies import detect_anomalies
from onze_scraper.canonical import compute_payload_hash, make_match_dedupe_key, make_player_dedupe_key
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    ValidationStatus,
    resolve_season_status,
)
from onze_scraper.http_client import HttpResponse
from onze_scraper.pipeline import Ligue1IngestionPipeline
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import LocalJsonStagingStorage
from onze_scraper.validation import (
    apply_page_season_verification,
    infer_season_from_kickoff_dates,
    normalize_season_label,
    season_window_for_date,
)


class _MapHttpClient:
    def __init__(self, responses: dict[str, HttpResponse]) -> None:
        self._responses = responses

    def fetch(self, url: str, *, source: str = "", **_: object) -> HttpResponse:
        if url not in self._responses:
            raise AssertionError(f"Unexpected URL fetched in test ({source}): {url}")
        return self._responses[url]


class _BlockedRobotsProvider:
    source_name = "fifciv"
    provider_mode = "scraper"

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(source=self.source_name, season=season, provider_mode=self.provider_mode)
        bundle.errors.append(
            ErrorLogRecord(
                source="fifciv",
                url="https://www.fifciv.com/robots.txt",
                stage="robots",
                error_type="RobotsHTTP500",
                error_message="HTTP 500 fetching robots.txt — strict fail-closed quarantine.",
                retryable=True,
            )
        )
        return bundle


class TestPhase329SeasonGovernanceAndResilience(unittest.TestCase):
    SEASON = "2026-2027"

    def test_four_state_season_governance_and_provenance(self) -> None:
        self.assertEqual(normalize_season_label("Ligue 1 2026 / 2027"), "2026-2027")
        self.assertIsNone(normalize_season_label("2025-2027"))
        self.assertEqual(season_window_for_date("2026-09-26T15:30:00Z"), "2026-2027")
        self.assertEqual(season_window_for_date("2027-03-14T15:30:00Z"), "2026-2027")
        self.assertEqual(season_window_for_date("2026-05-10T15:30:00Z"), "2025-2026")

        bundle = CollectionBundle(source="asec", season=self.SEASON)
        match_rec = MatchRecord(
            source="asec",
            url="https://www.asec.ci/season/results",
            season=self.SEASON,
            home_club_slug="asec-mimosas",
            home_club_name="ASEC Mimosas",
            away_club_slug="stella-club",
            away_club_name="Stella Club",
            kickoff_at="2026-10-04T16:00:00Z",
            status="finished",
            home_score=0,
            away_score=0,
            matchday=2,
            dedupe_key=make_match_dedupe_key(self.SEASON, 2, "asec-mimosas", "stella-club"),
            payload_hash="h1",
        )
        inferred = infer_season_from_kickoff_dates([match_rec.kickoff_at], self.SEASON)
        self.assertEqual(inferred.verification_status, "inferred")
        self.assertEqual(inferred.detected_season, self.SEASON)

        legacy_status = apply_page_season_verification(
            bundle,
            url="https://www.asec.ci/season/results",
            requested_season=self.SEASON,
            detection=inferred,
            records=[match_rec],
        )
        self.assertEqual(legacy_status, "unverified")
        self.assertEqual(bundle.season_governance_status, "inferred")
        self.assertFalse(match_rec.season_verified)
        self.assertEqual(match_rec.season_status, "inferred")
        self.assertEqual(resolve_season_status(match_rec), "inferred")
        self.assertIsNotNone(match_rec.season_provenance)
        self.assertEqual(match_rec.season_provenance["verification_status"], "inferred")
        self.assertTrue(any(e.error_type == "SeasonInferredUnconfirmed" for e in bundle.errors))

        # Inferred records must NEVER pass publication gate even if marked validated artificially
        match_rec.validation_status = ValidationStatus.VALIDATED
        self.assertFalse(can_publish_to_production(match_rec, []))

    def test_tennamic_rsc_kickoff_enrichment_without_fabrication(self) -> None:
        html = """
        <html>
          <head><title>Ligue 1 Côte d'Ivoire 2026-2027 - 10NAMIC</title></head>
          <body>
            <h1>Ligue 1 2026-2027</h1>
            <table>
              <tr><th>Pos</th><th>Club</th><th>J</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>DB</th><th>Pts</th></tr>
              <tr><td>1</td><td>ASEC Mimosas</td><td>10</td><td>7</td><td>2</td><td>1</td><td>15</td><td>5</td><td>10</td><td>23</td></tr>
              <tr><td>2</td><td>AFAD Plateau</td><td>10</td><td>6</td><td>2</td><td>2</td><td>12</td><td>6</td><td>6</td><td>20</td></tr>
            </table>
            <section aria-labelledby="journee-10">
              <h3 id="journee-10">Journée 10</h3>
              <ul>
                <li><span>ASEC Mimosas</span><span><span>15:30</span><span>À venir</span></span><span>AFAD Plateau</span></li>
                <li><span>SOL FC</span><span><span>18:00</span><span>À venir</span></span><span>ISCA</span></li>
              </ul>
            </section>
            <script>self.__next_f.push([1,"{\\"matches\\":[{\\"matchday\\":10,\\"kickoff_at\\":\\"2026-12-18T15:30:00Z\\",\\"competition\\":{\\"slug\\":\\"ligue-1\\"},\\"home\\":{\\"name\\":\\"ASEC Mimosas\\"},\\"away\\":{\\"name\\":\\"AFAD Plateau\\"}}]}"])</script>
          </body>
        </html>
        """
        collector = TennamicCollector(
            http_client=_MapHttpClient(
                {"https://10namic.ci/competitions/ligue-1": HttpResponse(url="https://10namic.ci/competitions/ligue-1", status=200, body=html)}
            )
        )
        bundle = collector.collect(self.SEASON)
        self.assertEqual(bundle.season_governance_status, "verified")
        self.assertEqual(len(bundle.matches), 2)
        m_asec = next(m for m in bundle.matches if m.home_club_slug == "asec-mimosas")
        m_sol = next(m for m in bundle.matches if m.home_club_slug == "sol-fc")
        self.assertEqual(m_asec.kickoff_at, "2026-12-18T15:30:00Z")
        self.assertEqual(m_asec.season_status, "verified")
        # Timestamp absent from RSC remains None (never fabricated)
        self.assertIsNone(m_sol.kickoff_at)

    def test_afad_french_date_matches_and_card_level_season_taxonomy(self) -> None:
        home_html = """
        <html>
          <head><title>AFAD - Ligue 1 - Saison 2026-2027</title></head>
          <body>
            <h1>Ligue 1 - Saison 2026-2027</h1>
            <table class="sp-league-table">
              <tr><th>Pos</th><th>Club</th><th>J</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>DB</th><th>Pts</th></tr>
              <tr><td>1</td><td>AFAD Plateau</td><td>1</td><td>1</td><td>0</td><td>0</td><td>2</td><td>0</td><td>2</td><td>3</td></tr>
            </table>
            <table class="sp-event-blocks">
              <tr class="sp-post">
                <td class="sp-event-date-cell"><time class="sp-event-date">décembre 28, 2026 15:30</time></td>
                <td class="sp-event-league">Ligue 1</td>
                <td class="sp-event-season">2026-2027</td>
                <td class="logo-odd" title="AFAD Plateau"></td>
                <td class="logo-even" title="SOL FC"></td>
                <td class="sp-event-title"><a href="https://afad.ci/event/j11-afad-sol/">J11 - AFAD vs SOL FC</a></td>
                <td class="sp-event-results">15:30</td>
              </tr>
              <tr class="sp-post">
                <td class="sp-event-league">Coupe Nationale</td>
                <td class="sp-event-season">2026-2027</td>
                <td class="sp-event-title">Coupe - AFAD vs X</td>
              </tr>
            </table>
          </body>
        </html>
        """
        squad_html = """
        <html>
          <head><title>Effectif - AFAD</title></head>
          <body>
            <div class="sc_blogger_item sp_season-2026-2027">
              <h6 class="entry-title"><a href="https://afad.ci/player/kone-salif/">Koné Salif</a></h6>
              <span class="item-role">Attaquant</span>
            </div>
            <div class="sc_blogger_item sp_season-2025-2026">
              <h6 class="entry-title"><a href="https://afad.ci/player/ancien-joueur/">Ancien Joueur</a></h6>
              <span class="item-role">Défenseur</span>
            </div>
            <div class="sc_blogger_item sp_season-2026-2027">
              <h6 class="entry-title"><a href="https://afad.ci/staff/coach-ndiaye/">N'Diaye Coach</a></h6>
              <span class="item-role">Entraîneur principal</span>
            </div>
          </body>
        </html>
        """
        collector = AfadCollector(
            http_client=_MapHttpClient(
                {
                    "https://afad.ci/": HttpResponse(url="https://afad.ci/", status=200, body=home_html),
                    "https://afad.ci/equipe/": HttpResponse(url="https://afad.ci/equipe/", status=200, body=squad_html),
                }
            ),
            club_match_urls=["https://afad.ci/"],
        )
        bundle = collector.collect(self.SEASON)
        self.assertEqual(len(bundle.matches), 1)
        self.assertEqual(bundle.matches[0].kickoff_at, "2026-12-28T15:30:00Z")
        self.assertEqual(bundle.matches[0].season_status, "verified")

        # Staff excluded -> 2 players left: current 2026-2027 verified, archived 2025-2026 conflicting+rejected
        self.assertEqual(len(bundle.players), 2)
        current_p = next(p for p in bundle.players if p.full_name == "Koné Salif")
        old_p = next(p for p in bundle.players if p.full_name == "Ancien Joueur")
        self.assertTrue(current_p.season_verified)
        self.assertEqual(resolve_season_status(current_p), "verified")
        self.assertFalse(old_p.season_verified)
        self.assertEqual(old_p.validation_status, ValidationStatus.REJECTED)
        self.assertEqual(resolve_season_status(old_p), "conflicting")

    def test_asec_results_inferred_vs_team_unknown(self) -> None:
        ranking_html = """
        <html><body>
          <h2>Ligue 1 : SAISON 2026-2027</h2>
          <table>
            <tr><th>Pos</th><th>Club</th><th>J</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>DB</th><th>Pts</th></tr>
            <tr><td>1</td><td>ASEC Mimosas</td><td>1</td><td>0</td><td>1</td><td>0</td><td>0</td><td>0</td><td>0</td><td>1</td></tr>
          </table>
        </body></html>
        """
        results_html = """
        <html><body>
          <div class="card">
            <div class="card-header"><span>Ligue 1 - Journée 2</span><span>04 Octobre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img alt="ASEC Mimosas"/><span>ASEC Mimosas</span></div>
              <div class="col-lg-4"><img alt="Stella Club"/><span>Stella Club</span></div>
              <div class="feature-box-icon">0</div><div class="feature-box-icon">0</div>
              <div class="feature-box-info">Stade FHB</div>
            </div>
          </div>
        </body></html>
        """
        team_html = """
        <html><body>
          <div class="isotope-item">
            <a href="https://www.asec.ci/player/folly/"><img src="folly.jpg"/></a>
            <div class="thumb-info-inner">Ayayi Charles Folly</div>
            <div class="thumb-info-type">Gardien</div>
          </div>
        </body></html>
        """
        collector = AsecCollector(
            http_client=_MapHttpClient(
                {
                    "https://www.asec.ci/season/ranking": HttpResponse(url="https://www.asec.ci/season/ranking", status=200, body=ranking_html),
                    "https://www.asec.ci/season/results": HttpResponse(url="https://www.asec.ci/season/results", status=200, body=results_html),
                    "https://www.asec.ci/season/team": HttpResponse(url="https://www.asec.ci/season/team", status=200, body=team_html),
                }
            )
        )
        bundle = collector.collect(self.SEASON)
        self.assertEqual(len(bundle.standings), 1)
        self.assertTrue(bundle.standings[0].season_verified)
        self.assertEqual(resolve_season_status(bundle.standings[0]), "verified")

        self.assertEqual(len(bundle.matches), 1)
        self.assertFalse(bundle.matches[0].season_verified)
        self.assertEqual(bundle.matches[0].season_status, "inferred")
        self.assertEqual(bundle.matches[0].detected_season, self.SEASON)

        self.assertEqual(len(bundle.players), 1)
        self.assertFalse(bundle.players[0].season_verified)
        self.assertEqual(bundle.players[0].season_status, "unknown")

    def test_cross_club_player_conflict_and_season_conflict_and_telemetry(self) -> None:
        # Cross-source season conflict on same match
        m1 = MatchRecord(
            source="10namic",
            url="https://10namic.ci/competitions/ligue-1",
            season=self.SEASON,
            home_club_slug="co-korhogo",
            home_club_name="CO Korhogo",
            away_club_slug="rca",
            away_club_name="RCA",
            status="finished",
            matchday=8,
            home_score=2,
            away_score=1,
            dedupe_key=make_match_dedupe_key(self.SEASON, 8, "co-korhogo", "rca"),
            payload_hash="m1",
            season_verified=True,
            detected_season="2026-2027",
            season_status="verified",
        )
        m2 = MatchRecord(
            source="afad",
            url="https://afad.ci/",
            season=self.SEASON,
            home_club_slug="co-korhogo",
            home_club_name="CO Korhogo",
            away_club_slug="rca",
            away_club_name="RCA",
            status="finished",
            matchday=8,
            home_score=2,
            away_score=1,
            dedupe_key=make_match_dedupe_key(self.SEASON, 8, "co-korhogo", "rca"),
            payload_hash="m2",
            season_verified=False,
            detected_season="2025-2026",
            season_status="conflicting",
        )
        # Same player full_name across 2 clubs -> NEVER auto-merge!
        p_afad = PlayerRecord(
            source="afad",
            url="https://afad.ci/equipe/",
            season=self.SEASON,
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name="Traoré Moussa",
            dedupe_key=make_player_dedupe_key(self.SEASON, "afad-plateau", "Traoré Moussa"),
            payload_hash=compute_payload_hash({"name": "Traoré Moussa", "club": "afad-plateau"}),
            club_ownership_verified=True,
            ownership_note="AFAD",
            season_verified=True,
            detected_season=self.SEASON,
            season_status="verified",
        )
        p_asec = PlayerRecord(
            source="asec",
            url="https://www.asec.ci/season/team",
            season=self.SEASON,
            club_slug="asec-mimosas",
            club_name="ASEC Mimosas",
            full_name="Traore Moussa",
            dedupe_key=make_player_dedupe_key(self.SEASON, "asec-mimosas", "Traore Moussa"),
            payload_hash=compute_payload_hash({"name": "Traore Moussa", "club": "asec-mimosas"}),
            club_ownership_verified=True,
            ownership_note="ASEC",
            season_verified=False,
            detected_season=None,
            season_status="unknown",
        )

        b1 = CollectionBundle(source="10namic", season=self.SEASON, matches=[m1])
        b2 = CollectionBundle(source="afad", season=self.SEASON, matches=[m2], players=[p_afad])
        b3 = CollectionBundle(source="asec", season=self.SEASON, players=[p_asec])

        report = reconcile_bundles([b1, b2, b3], auto_validate_uncontested=True)
        self.assertTrue(any(d.field_name == "detected_season" and d.blocks_publication for d in report.discrepancies))
        self.assertEqual(m1.validation_status, ValidationStatus.DIVERGENT)
        self.assertEqual(m2.validation_status, ValidationStatus.DIVERGENT)
        # Players kept strictly separated with PlayerIdentityConflict warning
        self.assertEqual(p_afad.club_slug, "afad-plateau")
        self.assertEqual(p_asec.club_slug, "asec-mimosas")
        self.assertTrue(any(e.error_type == "PlayerIdentityConflict" for e in b2.errors))

        anomalies = detect_anomalies([b1, b2, b3], report, requested_season=self.SEASON)
        dup_props = [a for a in anomalies if a.anomaly_type == "potential_duplicate"]
        self.assertTrue(dup_props)
        self.assertTrue(all(a.suggested_action.get("never_auto_merge") is True for a in dup_props))

    def test_pipeline_telemetry_with_unavailable_and_drifted_dom_sources(self) -> None:
        drifted_html = "<html><head><title>2026-2027</title></head><body><h1>2026-2027</h1><p>DOM changé</p></body></html>"
        tennamic_drifted = TennamicCollector(
            http_client=_MapHttpClient(
                {"https://10namic.ci/competitions/ligue-1": HttpResponse(url="https://10namic.ci/competitions/ligue-1", status=200, body=drifted_html)}
            )
        )
        with tempfile.TemporaryDirectory() as tmpdir:
            storage = LocalJsonStagingStorage(tmpdir)
            pipeline = Ligue1IngestionPipeline(
                providers=[tennamic_drifted, _BlockedRobotsProvider()],
                storage=storage,
                enable_run_lock=False,
            )
            report, persist = pipeline.run(self.SEASON)
            self.assertTrue(persist.run_status_confirmed)
            self.assertEqual(report.source_outcomes["10namic"]["status"], "unknown_structure")
            self.assertEqual(report.source_outcomes["fifciv"]["status"], "inaccessible")
            self.assertFalse(report.source_outcomes["fifciv"]["robots_allowed"])
            self.assertEqual(report.season_summary["collected_count"], 0)
            self.assertGreater(report.anomalies_count, 0)

            out_json = json.loads((Path(tmpdir) / f"staging_run_{self.SEASON}.json").read_text(encoding="utf-8"))
            self.assertIn("season_summary", out_json["summary"])
            self.assertEqual(out_json["summary"]["anomalies_count"], report.anomalies_count)


if __name__ == "__main__":
    unittest.main()
