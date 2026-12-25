from __future__ import annotations

import unittest

from onze_scraper.anomalies import ANOMALY_TYPES, EXTENDED_ANOMALY_TYPES, detect_anomalies
from onze_scraper.collectors.gsa import GsaCollector
from onze_scraper.contracts import CollectionBundle, ErrorLogRecord, MatchRecord, PlayerRecord
from onze_scraper.http_client import HttpResponse
from onze_scraper.reconciliation import reconcile_bundles


_NESTED_GSA_HTML = """<!doctype html>
<html lang="en">
<head>
  <title>LONACI Ligue 1 2026-2027 - Global Sports Archive</title>
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"SportsOrganization","name":"LONACI Ligue 1 2026-2027","startDate":"2026-09-01","endDate":"2027-06-30"}
  </script>
</head>
<body>
  <div class="gsa-comp-table">
    <div class="gsa-comp-table__row ">
      <div class="gsa-comp-table__row-ranking">1</div>
      <a href="/en/soccer/team/asec-mimosas/101" class="gsa-comp-table__row-team">
        <div class="gsa-d-sm-md-none">ASEC Mimosas</div>
        <div class="gsa-d-sm-md-block">ASEC</div>
      </a>
      <div class="gsa-comp-table__stat-matches_total">10</div>
      <div class="gsa-comp-table__stat-matches_won">6</div>
      <div class="gsa-comp-table__stat-matches_draw">2</div>
      <div class="gsa-comp-table__stat-matches_lost">2</div>
      <div class="gsa-comp-table__stat-score_for">14</div>
      <div class="gsa-comp-table__stat-score_against">6</div>
      <div class="gsa-comp-table__stat-score_difference">8</div>
      <div class="gsa-comp-table__stat-points">20</div>
    </div>
  </div>
  <div data-section-id="gsa-goals">
    <div class="gsa-match-competition-top-players__content-table__body">
      <div class="gsa-match-competition-top-players__content-table__body-player">
        <a href="/en/soccer/player/yaya-kone/701">
          <span class="gsa-d-sm-md-none">Yaya Koné</span>
        </a>
      </div>
      <img class="gsa-match-competition-top-players__content-table__body-team-logo" alt="logo of ASEC Mimosas" src="/x.png" />
      <div class="gsa-match-competition-top-players__content-table__body-item"><div class="gsa-d-sm-md-block">Goals</div>6</div>
    </div>
  </div>
  <div data-section-id="gsa-goal_involvements">
    <div class="gsa-match-competition-top-players__content-table__body">
      <div class="gsa-match-competition-top-players__content-table__body-player">
        <a href="/en/soccer/player/yaya-kone/701">
          <span class="gsa-d-sm-md-none">Yaya Koné</span>
        </a>
      </div>
      <img class="gsa-match-competition-top-players__content-table__body-team-logo" alt="logo of ASEC Mimosas" src="/x.png" />
      <div class="gsa-match-competition-top-players__content-table__body-item"><div class="gsa-d-sm-md-block">Assists</div>3</div>
      <div class="gsa-match-competition-top-players__content-table__body-item"><div class="gsa-d-sm-md-block">Goal Involvements</div>9</div>
    </div>
  </div>
</body>
</html>
"""


class _FakeHttpClient:
    def __init__(self, body: str) -> None:
        self.body = body

    def fetch(self, *, source: str, url: str, headers=None, use_dynamic_renderer=False, errors_out=None) -> HttpResponse:
        return HttpResponse(
            url=url,
            status=200,
            body=self.body,
            headers={"content-type": "text/html; charset=utf-8"},
            content_type="text/html; charset=utf-8",
            attempts=1,
            duration_ms=5.0,
        )


class TestPhase334GsaAndAnomalies(unittest.TestCase):
    def test_gsa_extracts_nested_goals_and_assists_into_stats_json_without_duplication(self) -> None:
        collector = GsaCollector(http_client=_FakeHttpClient(_NESTED_GSA_HTML))  # type: ignore[arg-type]
        bundle = collector.collect("2026-2027")

        self.assertEqual(len(bundle.players), 1)
        player = bundle.players[0]
        self.assertEqual(player.full_name, "Yaya Koné")
        self.assertEqual(player.stats_json.get("goals"), 6)
        self.assertEqual(player.stats_json.get("assists"), 3)
        self.assertEqual(player.stats_json.get("goal_involvements"), 9)
        self.assertTrue(player.stats_json.get("source_stats_verified"))
        self.assertFalse(player.club_ownership_verified)
        self.assertIsNone(player.portrait_url)

    def test_extended_anomaly_detection_and_base_9_preserved(self) -> None:
        self.assertEqual(len(ANOMALY_TYPES), 9)
        self.assertEqual(len(EXTENDED_ANOMALY_TYPES), 13)

        b1 = CollectionBundle(source="10namic", season="2026-2027")
        b2 = CollectionBundle(source="asec", season="2026-2027")

        b1.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/",
                season="2026-2027",
                matchday=4,
                home_club_slug="asec-mimosas",
                home_club_name="ASEC Mimosas",
                away_club_slug="soa",
                away_club_name="SOA",
                status="scheduled",
                kickoff_at="2026-10-18T15:30:00Z",
                dedupe_key="match:2026-2027:j4:asec-mimosas-vs-soa",
                payload_hash="m1",
                season_verified=True,
                detected_season="2026-2027",
            )
        )
        b2.matches.append(
            MatchRecord(
                source="asec",
                url="https://asec.ci/",
                season="2026-2027",
                matchday=4,
                home_club_slug="asec-mimosas",
                home_club_name="ASEC Mimosas",
                away_club_slug="soa",
                away_club_name="SOA",
                status="scheduled",
                kickoff_at="2026-10-19T15:30:00Z",
                dedupe_key="match:2026-2027:j4:asec-mimosas-vs-soa",
                payload_hash="m2",
                season_verified=True,
                detected_season="2026-2027",
            )
        )

        b1.players.append(
            PlayerRecord(
                source="10namic",
                url="https://10namic.ci/",
                season="2026-2027",
                club_slug="asec-mimosas",
                club_name="ASEC Mimosas",
                full_name="Karim Touré",
                dedupe_key="player:2026-2027:asec-mimosas:karim-toure",
                payload_hash="p1",
                club_ownership_verified=True,
                ownership_note="verified",
                stats_json={"goals": 5},
                season_verified=True,
                detected_season="2026-2027",
            )
        )
        b2.players.append(
            PlayerRecord(
                source="asec",
                url="https://asec.ci/",
                season="2026-2027",
                club_slug="asec-mimosas",
                club_name="ASEC Mimosas",
                full_name="Karim Touré",
                dedupe_key="player:2026-2027:asec-mimosas:karim-toure",
                payload_hash="p2",
                club_ownership_verified=True,
                ownership_note="verified",
                stats_json={"goals": 4},
                season_verified=True,
                detected_season="2026-2027",
            )
        )
        b1.errors.append(
            ErrorLogRecord(
                source="gsa",
                url="https://globalsportsarchive.com/",
                stage="parse",
                error_type="GsaStructureChanged",
                error_message="Selector drift detected",
            )
        )
        b1.errors.append(
            ErrorLogRecord(
                source="10namic",
                url="https://10namic.ci/",
                stage="parse",
                error_type="MatchdayMissing",
                error_message="Missing matchday metadata",
            )
        )

        report = reconcile_bundles([b1, b2])
        proposals = detect_anomalies([b1, b2], report, requested_season="2026-2027")
        types = {p.anomaly_type for p in proposals}
        self.assertIn("divergent_date", types)
        self.assertIn("contradictory_player_stat", types)
        self.assertIn("html_structure_changed", types)
        self.assertIn("missing_data", types)
        self.assertTrue(all(not p.editorial_validated for p in proposals))


if __name__ == "__main__":
    unittest.main()
