"""Tests on HTML fixtures for AFAD, 10NAMIC, official club sites, and API-Football control."""

from __future__ import annotations

import json
import unittest
from pathlib import Path

from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.api_football import ApiFootballControlCollector
from onze_scraper.collectors.club_sites import ClubSiteConfig, ClubSitesCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import ValidationStatus
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, RetryConfig, RobotsPolicyChecker

FIXTURES_DIR = Path(__file__).parent / "fixtures"


class _AllowAllRobots(RobotsPolicyChecker):
    def __init__(self) -> None:
        super().__init__("ONZE-Test/1.0")

    def is_allowed(self, url: str) -> bool:
        return True


def _make_mock_client(routes: dict[str, HttpResponse]) -> PoliteHttpClient:
    def transport(url: str, headers: dict[str, str], timeout: float) -> HttpResponse:
        if url not in routes:
            return HttpResponse(url=url, status=404, body="Not Found")
        return routes[url]

    return PoliteHttpClient(
        min_delay_seconds=0.0,
        retry_config=RetryConfig(max_attempts=2, base_delay_seconds=0.0),
        robots_checker=_AllowAllRobots(),
        transport=transport,
        sleep_fn=lambda _: None,
    )


class TestCollectorsHtmlFixtures(unittest.TestCase):
    def test_afad_collects_standings_and_afad_squad_only(self) -> None:
        home_html = (FIXTURES_DIR / "afad_standings.html").read_text(encoding="utf-8")
        equipe_html = (FIXTURES_DIR / "afad_equipe.html").read_text(encoding="utf-8")
        client = _make_mock_client(
            {
                "https://afad.ci/": HttpResponse(url="https://afad.ci/", status=200, body=home_html),
                "https://afad.ci/equipe/": HttpResponse(url="https://afad.ci/equipe/", status=200, body=equipe_html),
            }
        )

        collector = AfadCollector(http_client=client)
        bundle = collector.collect("2025-2026")

        self.assertEqual(len(bundle.snapshots), 2)
        self.assertTrue(all(s.raw_html for s in bundle.snapshots))
        self.assertEqual(len(bundle.standings), 4)
        self.assertEqual(bundle.standings[0].club_slug, "stella-club")
        self.assertEqual(bundle.standings[0].points, 16)

        # afad_equipe.html has 3 cards including 1 duplicate of Kacou Luc Stephane
        self.assertEqual(len(bundle.players), 3)
        self.assertTrue(all(p.club_slug == "afad-plateau" and p.club_ownership_verified for p in bundle.players))
        self.assertEqual(bundle.players[0].position_code, "MIL")
        self.assertEqual(bundle.players[0].shirt_number, 16)
        self.assertEqual(bundle.players[1].position_code, "GB")

    def test_afad_never_imports_other_club_squad_from_afad_pages(self) -> None:
        other_club_html = (FIXTURES_DIR / "afad_other_club_asec.html").read_text(encoding="utf-8")
        client = _make_mock_client(
            {
                "https://afad.ci/": HttpResponse(url="https://afad.ci/", status=200, body="<html></html>"),
                "https://afad.ci/club/asec-mimosas/": HttpResponse(
                    url="https://afad.ci/club/asec-mimosas/", status=200, body=other_club_html
                ),
            }
        )

        # 1. Attempting via collect() on /club/asec-mimosas/ is blocked at URL guard
        collector = AfadCollector(
            http_client=client,
            squad_urls=["https://afad.ci/club/asec-mimosas/"],
        )
        bundle = collector.collect("2025-2026")
        self.assertEqual(bundle.players, [])
        self.assertTrue(any(e.stage == "ownership_guard" for e in bundle.errors))

        # 2. Even if an allowed AFAD page markup displays a non-AFAD club card, parser rejects it
        rejected_players = collector.parse_squad_html(
            other_club_html.replace("<h1>ASEC Mimosas</h1>", "<h1>Effectif</h1>"),
            url="https://afad.ci/equipe/",
            season="2025-2026",
            errors_out=bundle.errors,
        )
        self.assertEqual(len(rejected_players), 1)
        self.assertFalse(rejected_players[0].club_ownership_verified)
        self.assertEqual(rejected_players[0].validation_status, ValidationStatus.REJECTED)

    def test_tennamic_parses_standings_and_matches_without_inventing_missing_data(self) -> None:
        ten_html = (FIXTURES_DIR / "tennamic_ligue1.html").read_text(encoding="utf-8")
        client = _make_mock_client(
            {
                "https://10namic.ci/competitions/ligue-1": HttpResponse(
                    url="https://10namic.ci/competitions/ligue-1", status=200, body=ten_html
                )
            }
        )

        collector = TennamicCollector(http_client=client)
        bundle = collector.collect("2025-2026")

        self.assertEqual(len(bundle.snapshots), 1)
        self.assertEqual(len(bundle.standings), 4)
        bouake = next(s for s in bundle.standings if s.club_slug == "bouake-fc")
        # '-' in table must stay None, NEVER coerced to 0
        self.assertIsNone(bouake.played)
        self.assertEqual(bouake.points, 13)

        self.assertEqual(len(bundle.matches), 3)
        afad_match = bundle.matches[0]
        self.assertEqual(afad_match.status, "finished")
        self.assertEqual(afad_match.home_score, 1)
        self.assertEqual(afad_match.away_score, 1)
        self.assertIsNone(afad_match.venue)  # absent in 10NAMIC HTML -> not invented

        postponed = bundle.matches[1]
        self.assertEqual(postponed.status, "postponed")
        self.assertIsNone(postponed.home_score)
        self.assertEqual(postponed.kickoff_time_label, "15:30")

        scheduled = bundle.matches[2]
        self.assertEqual(scheduled.status, "scheduled")
        self.assertEqual(scheduled.away_club_slug, "soa")

    def test_official_club_site_collector(self) -> None:
        club_html = (FIXTURES_DIR / "club_official_squad.html").read_text(encoding="utf-8")
        url = "https://asec-officiel.example/effectif"
        client = _make_mock_client({url: HttpResponse(url=url, status=200, body=club_html)})

        collector = ClubSitesCollector(
            club_configs=[
                ClubSiteConfig(club_slug="asec-mimosas", club_name="ASEC Mimosas", squad_url=url)
            ],
            http_client=client,
        )
        bundle = collector.collect("2025-2026")
        self.assertEqual(len(bundle.clubs), 1)
        self.assertEqual(bundle.clubs[0].stadium, "Stade Félix-Houphouët-Boigny")
        self.assertEqual(len(bundle.players), 2)
        self.assertEqual(bundle.players[0].nationality, "Côte d'Ivoire")
        self.assertIsNone(bundle.players[1].nationality)  # missing nationality remains None

    def test_api_football_secondary_control_parses_json_and_skips_without_key(self) -> None:
        no_key_collector = ApiFootballControlCollector(api_key="")
        skipped_bundle = no_key_collector.collect("2025-2026")
        self.assertEqual(skipped_bundle.standings, [])
        self.assertTrue(any(e.error_type == "ApiKeyNotConfigured" for e in skipped_bundle.errors))

        standings_json = {
            "response": [
                {
                    "league": {
                        "standings": [
                            [
                                {
                                    "rank": 1,
                                    "team": {"name": "Stella Club"},
                                    "points": 17,  # deliberate contradiction vs 16 in primary sources
                                    "goalsDiff": 5,
                                    "all": {
                                        "played": 9,
                                        "win": 5,
                                        "draw": 2,
                                        "lose": 2,
                                        "goals": {"for": 12, "against": 7},
                                    },
                                }
                            ]
                        ]
                    }
                }
            ]
        }
        client = _make_mock_client(
            {
                "https://v3.football.api-sports.io/standings?league=386&season=2025": HttpResponse(
                    url="https://v3.football.api-sports.io/standings?league=386&season=2025",
                    status=200,
                    body=json.dumps(standings_json),
                ),
                "https://v3.football.api-sports.io/fixtures?league=386&season=2025": HttpResponse(
                    url="https://v3.football.api-sports.io/fixtures?league=386&season=2025",
                    status=200,
                    body=json.dumps({"response": []}),
                ),
            }
        )
        ctrl = ApiFootballControlCollector(http_client=client, api_key="test-key")
        bundle = ctrl.collect("2025-2026")
        self.assertEqual(len(bundle.standings), 1)
        self.assertEqual(bundle.standings[0].club_slug, "stella-club")
        self.assertEqual(bundle.standings[0].points, 17)


if __name__ == "__main__":
    unittest.main()
