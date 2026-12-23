from __future__ import annotations

import unittest
from unittest.mock import patch

from onze_scraper.collectors.gsa import GsaCollector
from onze_scraper.collectors.sofascore import (
    SofaScoreAuthorizationConfig,
    SofaScoreReferenceSource,
)
from onze_scraper.http_client import HttpResponse
from onze_scraper.pipeline import build_operational_free_providers
from onze_scraper.reconciliation import SOURCE_AUTHORITY_POLICY, SOURCE_PRIORITY_RANK


_MINIMAL_GSA_HTML = """<!doctype html>
<html lang="en">
<head>
  <title>LONACI Ligue 1 2026-2027 - Global Sports Archive</title>
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"SportsOrganization","name":"LONACI Ligue 1 2026-2027"}
  </script>
</head>
<body>
  <div class="gsa-comp-table">
    <div class="gsa-comp-table__row ">
      <div class="gsa-comp-table__row-ranking">1</div>
      <a href="/en/soccer/team/san-pedro/100" class="gsa-comp-table__row-team">
        <div class="gsa-d-sm-md-none">FC San Pédro</div>
        <div class="gsa-d-sm-md-block">San Pédro</div>
      </a>
      <div class="gsa-comp-table__stat-matches_total">10</div>
      <div class="gsa-comp-table__stat-matches_won">6</div>
      <div class="gsa-comp-table__stat-matches_draw">2</div>
      <div class="gsa-comp-table__stat-matches_lost">2</div>
      <div class="gsa-comp-table__stat-score_for">15</div>
      <div class="gsa-comp-table__stat-score_against">8</div>
      <div class="gsa-comp-table__stat-score_difference">7</div>
      <div class="gsa-comp-table__stat-points">20</div>
    </div>
    <div class="gsa-comp-table__row ">
      <div class="gsa-comp-table__row-ranking">2</div>
      <a href="/en/soccer/team/asec-mimosas/101" class="gsa-comp-table__row-team">
        <div class="gsa-d-sm-md-none">ASEC Mimosas</div>
        <div class="gsa-d-sm-md-block">ASEC</div>
      </a>
      <div class="gsa-comp-table__stat-matches_total">10</div>
      <div class="gsa-comp-table__stat-matches_won">5</div>
      <div class="gsa-comp-table__stat-matches_draw">3</div>
      <div class="gsa-comp-table__stat-matches_lost">2</div>
      <div class="gsa-comp-table__stat-score_for">12</div>
      <div class="gsa-comp-table__stat-score_against">7</div>
      <div class="gsa-comp-table__stat-score_difference">5</div>
      <div class="gsa-comp-table__stat-points">18</div>
    </div>
  </div>
  <div data-current="166097_10">
    <a class="gsa-match-row" data-match_id="999001">
      <p class="gsa-match-row__date">15.11.2026</p>
      <div class="gsa-match-row__team--a"><span class="gsa-match-row__name--full">ASEC Mimosas</span></div>
      <div class="gsa-match-row__score"><span class="gsa-match-played">2</span><span class="gsa-match-played">1</span></div>
      <div class="gsa-match-row__team--b"><span class="gsa-match-row__name--full">FC San Pédro</span></div>
    </a>
  </div>
  <div data-section-id="gsa-goals">
    <div class="gsa-match-competition-top-players__content-table__body">
      <div class="gsa-match-competition-top-players__content-table__body-player">
        <a href="/en/soccer/player/michel-nguessan/501">
          <span class="gsa-d-sm-md-none">Michel N'Guessan</span>
          <span class="gsa-d-sm-md-block">M. N'Guessan</span>
        </a>
      </div>
      <img class="gsa-match-competition-top-players__content-table__body-team-logo" alt="logo of ASEC Mimosas" src="/ignored.png" />
      <div class="gsa-match-competition-top-players__content-table__body-item">7</div>
    </div>
  </div>
</body>
</html>
"""


class _FakeHttpClient:
    def __init__(self, body: str, status: int = 200) -> None:
        self.body = body
        self.status = status
        self.calls: list[str] = []

    def fetch(
        self,
        *,
        source: str,
        url: str,
        headers: dict[str, str] | None = None,
        use_dynamic_renderer: bool = False,
        errors_out: list[object] | None = None,
    ) -> HttpResponse:
        del source, headers, use_dynamic_renderer, errors_out
        self.calls.append(url)
        return HttpResponse(
            url=url,
            status=self.status,
            body=self.body,
            headers={"content-type": "text/html; charset=utf-8"},
            content_type="text/html; charset=utf-8",
            attempts=1,
            duration_ms=12.0,
        )


class TestPhase332GsaAndSofascore(unittest.TestCase):
    def test_gsa_parses_factual_data_without_copying_images(self) -> None:
        client = _FakeHttpClient(_MINIMAL_GSA_HTML)
        collector = GsaCollector(http_client=client)  # type: ignore[arg-type]
        bundle = collector.collect("2026-2027")

        self.assertEqual(bundle.source, "gsa")
        self.assertEqual(bundle.season_verification_status, "verified")
        self.assertEqual(len(bundle.errors), 0)
        self.assertEqual(len(bundle.clubs), 2)
        self.assertEqual(len(bundle.standings), 2)
        self.assertEqual(bundle.standings[0].points, 20)
        self.assertEqual(bundle.standings[0].played, bundle.standings[0].won + bundle.standings[0].drawn + bundle.standings[0].lost)
        self.assertEqual(len(bundle.matches), 1)
        self.assertEqual(bundle.matches[0].home_score, 2)
        self.assertEqual(bundle.matches[0].away_score, 1)
        self.assertEqual(len(bundle.players), 1)
        self.assertEqual(bundle.players[0].full_name, "Michel N'Guessan")
        self.assertFalse(bundle.players[0].club_ownership_verified)

        # Ensure zero external images/logos/photos are copied
        for club in bundle.clubs:
            self.assertFalse(bool(getattr(club, "logo_url", None)))
        for player in bundle.players:
            self.assertFalse(bool(getattr(player, "photo_url", None)))

    def test_gsa_season_mismatch_quarantines(self) -> None:
        client = _FakeHttpClient(_MINIMAL_GSA_HTML)
        collector = GsaCollector(http_client=client)  # type: ignore[arg-type]
        bundle = collector.collect("2025-2026")
        self.assertEqual(bundle.season_verification_status, "contradictory")
        self.assertTrue(any(e.error_type == "SeasonMismatchQuarantine" for e in bundle.errors))

    def test_gsa_structure_change_is_reported(self) -> None:
        html = "<html><head><title>LONACI Ligue 1 2026-2027</title></head><body><p>Layout changed</p></body></html>"
        client = _FakeHttpClient(html)
        collector = GsaCollector(http_client=client)  # type: ignore[arg-type]
        bundle = collector.collect("2026-2027")
        self.assertEqual(len(bundle.clubs), 0)
        self.assertTrue(any(e.error_type == "GsaStructureChanged" for e in bundle.errors))

    def test_sofascore_is_fail_closed_manual_reference(self) -> None:
        src = SofaScoreReferenceSource()
        with patch("urllib.request.urlopen") as mock_open:
            bundle = src.collect("2026-2027")
            mock_open.assert_not_called()
        self.assertEqual(bundle.source, "sofascore")
        self.assertEqual(bundle.provider_mode, "manual_reference")
        self.assertEqual(len(bundle.clubs), 0)
        self.assertEqual(len(bundle.matches), 0)
        self.assertTrue(any(e.error_type == "AuthorizationRequired" for e in bundle.errors))

        # Even if authorized flag is flipped without reference & approver, stays blocked
        cfg = SofaScoreAuthorizationConfig(
            authorized=True,
            authorization_ref=None,
            approved_by=None,
        )
        self.assertFalse(SofaScoreReferenceSource(authorization=cfg).is_authorized_for_auto_collect())

    def test_reconciliation_authority_hierarchy_preserves_order(self) -> None:
        self.assertIn("gsa", SOURCE_PRIORITY_RANK)
        self.assertIn("sofascore", SOURCE_PRIORITY_RANK)
        self.assertLess(SOURCE_AUTHORITY_POLICY["gsa"]["club"], SOURCE_AUTHORITY_POLICY["10namic"]["club"])
        self.assertEqual(SOURCE_AUTHORITY_POLICY["sofascore"]["match"], 0.0)
        self.assertEqual(SOURCE_AUTHORITY_POLICY["sofascore"]["club"], 0.0)

    def test_operational_providers_opt_in_gsa_excludes_api_football(self) -> None:
        default_providers = [p.source_name for p in build_operational_free_providers()]
        self.assertNotIn("api_football", default_providers)
        self.assertNotIn("sofascore", default_providers)
        self.assertNotIn("gsa", default_providers)

        with_gsa = [p.source_name for p in build_operational_free_providers(include_gsa=True)]
        self.assertIn("gsa", with_gsa)
        self.assertNotIn("api_football", with_gsa)
        self.assertNotIn("sofascore", with_gsa)


if __name__ == "__main__":
    unittest.main()
