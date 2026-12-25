from __future__ import annotations

import unittest
from unittest.mock import patch

from onze_scraper.canonical import compare_player_names, normalize_position
from onze_scraper.collectors.asec import AsecCollector, _parse_asec_date
from onze_scraper.collectors.club_sites import ClubSitesCollector
from onze_scraper.collectors.gsa import GsaCollector
from onze_scraper.contracts import CollectionBundle, PlayerRecord, ValidationStatus
from onze_scraper.reconciliation import ReconciliationReport
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage


_GSA_SQUAD_HTML = """<!doctype html>
<html>
<head><title>ASEC Mimosas Squad - Global Sports Archive</title></head>
<body>
  <div class="gsa-comp-table__header-item">Age</div>
  <div class="gsa-comp-table__header-item">App</div>
  <div class="gsa-comp-table__header-item">B</div>
  <div class="gsa-comp-table__header-item">Min</div>
  <div class="gsa-comp-table__header-item">G</div>
  <div class="gsa-comp-table__header-item">Ast</div>
  <div class="gsa-comp-table__header-item">YC</div>
  <div class="gsa-comp-table__header-item">2YC</div>
  <div class="gsa-comp-table__header-item">RC</div>
  <div data-section-id="gsa-81742">
    <div class="gsa-comp-table__row">
      <div class="gsa-comp-table__row-no">1</div>
      <div class="gsa-comp-table__row-position">Goalkeeper</div>
      <a href="/en/soccer/athlete/ruben-yelo/101" class="gsa-comp-table__row-player">
        <div class="gsa-d-sm-md-none">Ruben Yelo</div>
      </a>
      <div class="gsa-comp-table__row-nation"><div>CIV</div></div>
      <div class="gsa-comp-table__row-item">24</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
    </div>
    <div class="gsa-comp-table__row">
      <div class="gsa-comp-table__row-no">14</div>
      <div class="gsa-comp-table__row-position">Defender</div>
      <ahref="/en/soccer/athlete/youssifou-atte/102" class="gsa-comp-table__row-player">
        <div class="gsa-d-sm-md-none">Youssifou Atté</div>
      </a>
      <div class="gsa-comp-table__row-nation"><div>CIV</div></div>
      <div class="gsa-comp-table__row-item">23</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">1</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">0</div>
    </div>
  </div>
  <div data-section-id="gsa-99999">
    <div class="gsa-comp-table__row">
      <div class="gsa-comp-table__row-no">99</div>
      <div class="gsa-comp-table__row-position">Forward</div>
      <a href="/en/soccer/athlete/old-season-player/999" class="gsa-comp-table__row-player">
        <div class="gsa-d-sm-md-none">Old Season Player</div>
      </a>
      <div class="gsa-comp-table__row-nation"><div>CIV</div></div>
      <div class="gsa-comp-table__row-item">29</div>
      <div class="gsa-comp-table__row-item">12</div>
      <div class="gsa-comp-table__row-item">0</div>
      <div class="gsa-comp-table__row-item">950</div>
      <div class="gsa-comp-table__row-item">7</div>
    </div>
  </div>
</body>
</html>
"""

_ASEC_PROFILE_HTML = """<!doctype html>
<html>
<body>
  <h1>3. SAMAKÉ Gaoussou</h1>
  <div class="box-content"><h4>Nationalité</h4><p>Côte d'Ivoire</p></div>
  <div class="box-content"><h4>Date de naissance</h4><p>04 novembre 1997</p></div>
  <div class="box-content"><h4>Taille</h4><p>172 cm</p></div>
  <div class="box-content"><h4>Poids</h4><p>72 Kg</p></div>
</body>
</html>
"""

_STADE_HTML = """<!doctype html>
<html>
<body>
  <section id="goalkeepers">
    <div class="teamplayers">
      <div class="player">
        <span class="bib">16</span>
        <span class="firstname">Drissa</span>
        <span class="lastname">Bamba</span>
        <span class="role">Gardien de but</span>
        <img class="photo" data-src="/img/drissa.jpg" />
      </div>
    </div>
    <div class="teamplayers uk-hidden@s">
      <div class="player">
        <span class="bib">16</span>
        <span class="firstname">Drissa</span>
        <span class="lastname">Bamba</span>
        <span class="role">Gardien de but</span>
      </div>
    </div>
  </section>
  <section id="defenders">
    <div class="teamplayers">
      <div class="player">
        <span class="bib">15</span>
        <span class="firstname">Ben</span>
        <span class="lastname">Touré</span>
        <span class="role">Défenseur central</span>
      </div>
    </div>
  </section>
  <section id="staffs">
    <div class="teamplayers">
      <div class="player">
        <span class="firstname">Coach</span>
        <span class="lastname">Staff</span>
        <span class="role">Entraîneur</span>
      </div>
    </div>
  </section>
</body>
</html>
"""


class TestPhase335PlayersAndStats(unittest.TestCase):
    def test_gsa_squad_scopes_section_and_never_fabricates_zero_stats(self) -> None:
        collector = GsaCollector()
        bundle = CollectionBundle(source="gsa", season="2026-2027")
        records = collector.parse_squad_html(
            _GSA_SQUAD_HTML,
            club_slug="asec-mimosas",
            club_name="ASEC Mimosas",
            squad_url="https://globalsportsarchive.com/en/soccer/team/asec-mimosas/101/squad",
            bundle=bundle,
            snap_hash="snap-hash-1",
            competition_id="81742",
        )
        names = [r.full_name for r in records]
        self.assertEqual(names, ["Ruben Yelo", "Youssifou Atté"])
        self.assertNotIn("Old Season Player", names)

        gk = records[0]
        self.assertEqual(gk.position_code, "GB")
        self.assertEqual(gk.shirt_number, 1)
        self.assertEqual(gk.nationality, "Côte d’Ivoire")
        self.assertEqual(gk.stats_json.get("age"), 24)
        self.assertIsNone(gk.stats_json.get("appearances"))
        self.assertIsNone(gk.stats_json.get("minutes"))
        self.assertIsNone(gk.stats_json.get("assists"))
        self.assertIsNone(gk.stats_json.get("goals"))
        self.assertFalse(gk.club_ownership_verified)
        self.assertIsNone(gk.portrait_url)

        scorer = records[1]
        self.assertEqual(scorer.stats_json.get("goals"), 1)
        self.assertIsNone(scorer.stats_json.get("appearances"))
        self.assertIsNone(scorer.stats_json.get("assists"))
        self.assertIsNone(scorer.stats_json.get("minutes"))

    def test_asec_date_parser_supports_19xx_french_months_and_rejects_garbage(self) -> None:
        self.assertEqual(_parse_asec_date("04 novembre 1997"), "1997-11-04T00:00:00Z")
        self.assertEqual(_parse_asec_date("30 octobre 2004"), "2004-10-30T00:00:00Z")
        self.assertEqual(_parse_asec_date("15/08/1999"), "1999-08-15T00:00:00Z")
        self.assertIsNone(_parse_asec_date("Inconnu"))

        bio = AsecCollector.parse_player_profile_html(_ASEC_PROFILE_HTML)
        self.assertEqual(bio.get("shirt_number"), 3)
        self.assertEqual(bio.get("date_of_birth"), "1997-11-04")
        self.assertEqual(bio.get("height"), "172 cm")
        self.assertEqual(bio.get("weight"), "72 Kg")

    def test_stade_abidjan_official_markup_ignores_staff_and_mobile_duplicates(self) -> None:
        collector = ClubSitesCollector()
        club, players = collector.parse_official_squad_html(
            _STADE_HTML,
            club_slug="stade-abidjan",
            club_name="Stade d’Abidjan",
            url="https://stadedabidjan.ci/equipes/equipe-senior",
            season="2026-2027",
            snapshot_hash="snap-stade",
        )
        self.assertIsNotNone(club)
        self.assertEqual([p.full_name for p in players], ["Drissa Bamba", "Ben Touré"])
        self.assertEqual(players[0].position_code, "GB")
        self.assertEqual(players[0].shirt_number, 16)
        self.assertEqual(players[0].portrait_url, "/img/drissa.jpg")
        self.assertTrue(players[0].club_ownership_verified)

    def test_staging_writer_sanitizes_invalid_dob_strings_and_preserves_iso_dob(self) -> None:
        writer = SupabasePostgRESTStorage(
            supabase_url="https://rolpapzbszmfdhrfqkfy.supabase.co",
            service_role_key="service-role-key-test",
        )
        bundle = CollectionBundle(source="asec", season="2026-2027")
        bundle.players = [
            PlayerRecord(
                source="asec",
                url="https://www.asec.ci/season/team",
                season="2026-2027",
                club_slug="asec-mimosas",
                club_name="ASEC Mimosas",
                full_name="Samaké Gaoussou",
                dedupe_key="player:2026-2027:asec-mimosas:samake-gaoussou",
                payload_hash="h1",
                date_of_birth="1997-11-04",
                validation_status=ValidationStatus.PENDING,
                club_ownership_verified=True,
                season_verified=True,
            ),
            PlayerRecord(
                source="asec",
                url="https://www.asec.ci/season/team",
                season="2026-2027",
                club_slug="asec-mimosas",
                club_name="ASEC Mimosas",
                full_name="Bad Dob Player",
                dedupe_key="player:2026-2027:asec-mimosas:bad-dob-player",
                payload_hash="h2",
                date_of_birth="04 novembre 1997",
                validation_status=ValidationStatus.PENDING,
                club_ownership_verified=True,
                season_verified=True,
            ),
        ]
        report = ReconciliationReport(bundles=[bundle])
        captured_dobs: list[object] = []

        def fake_request(method: str, path: str, *, payload=None, prefer="return=representation", api_key_override=None):
            if path == "ingest_runs":
                return [{"id": "run-1"}]
            if path == "rpc/ingest_stage_record":
                captured_dobs.append(payload["p_record"].get("date_of_birth"))
                return {"action": "inserted"}
            return []

        with patch.object(writer, "_request", side_effect=fake_request):
            res = writer.persist_report(report, "2026-2027")

        self.assertEqual(res.storage_errors, [])
        self.assertEqual(captured_dobs, ["1997-11-04", None])

    def test_token_reordered_player_matching_and_position_normalization(self) -> None:
        cmp = compare_player_names("YABRÉ Mohamed Ali", "Mohamed Ali Yabré")
        self.assertEqual(cmp["kind"], "token_reordered")
        self.assertGreaterEqual(cmp["confidence"], 0.95)
        self.assertEqual(normalize_position("Gardien de but"), ("GB", "Gardien de but"))
        self.assertEqual(normalize_position("Goalkeeper"), ("GB", "Gardien de but"))


if __name__ == "__main__":
    unittest.main()
