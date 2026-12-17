"""Phase 3.17 unit tests: SOL FC / Stars Olympic normalization, collision guards, season separation, and J5 protection."""

from __future__ import annotations

import unittest

from onze_scraper.canonical import (
    CANONICAL_CLUBS,
    CLUB_ALIASES,
    make_club_dedupe_key,
    make_match_dedupe_key,
    make_standing_dedupe_key,
    normalize_club_name,
    strip_accents_and_punct,
)
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.contracts import (
    CollectionBundle,
    MatchRecord,
    RawSnapshot,
    ValidationStatus,
)
from onze_scraper.editorial_decisions import APPROVED_EDITORIAL_DECISIONS
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles


class TestPhase317SolFcNormalization(unittest.TestCase):
    SEASON_CURRENT = "2026-2027"
    SEASON_PREVIOUS = "2025-2026"

    def test_sol_fc_and_stars_olympic_variants_resolve_to_canonical_sol_fc(self) -> None:
        variants = [
            "SOL",
            "SOL FC",
            "SOL FC Abobo",
            "sol fc",
            "Stars Olympic",
            "Stars Olympic FC",
            "Stars Olympic Football Club",
            "Stars Olympic Football Club d'Abobo",
            "Stars Olympic Football Club d’Abobo",
            "Stars Olympic Football Club Dabobo",
            "stars olympic football club d-abobo",
            "Stars Olympic Football Club d Abobo",
            "  STARS   OLYMPIC   FOOTBALL  CLUB   D'ABOBO  ",
            "STARS OLYMPIC FOOTBALL CLUB DABOBO",
        ]
        for raw in variants:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_club_name(raw), ("sol-fc", "SOL FC"))

        self.assertEqual(
            strip_accents_and_punct("Stars Olympic Football Club d'Abobo"),
            "stars olympic football club dabobo",
        )

    def test_canonical_identity_remains_stable_with_no_duplicate_club(self) -> None:
        self.assertEqual(CANONICAL_CLUBS["sol-fc"], {"name": "SOL FC", "short": "SOL FC"})
        for key in CANONICAL_CLUBS:
            self.assertNotIn("stars-olympic", key)
        for alias, target_slug in CLUB_ALIASES.items():
            self.assertIn(target_slug, CANONICAL_CLUBS, f"Alias '{alias}' points to unknown club '{target_slug}'")

    def test_other_canonical_and_numeric_clubs_have_no_regression(self) -> None:
        expected = [
            ("AFAD Plateau", ("afad-plateau", "AFAD Plateau")),
            ("Académie de Football Amadou Diallo", ("afad-plateau", "AFAD Plateau")),
            ("ASEC Mimosas", ("asec-mimosas", "ASEC Mimosas")),
            ("Stella Club d'Adjamé", ("stella-club", "Stella Club")),
            ("Stade d'Abidjan", ("stade-abidjan", "Stade d’Abidjan")),
            ("FC San Pedro", ("fc-san-pedro", "FC San Pedro")),
            ("SOA", ("soa", "SOA")),
            ("ISCA", ("isca", "ISCA")),
            ("Bouaké FC", ("bouake-fc", "Bouaké FC")),
            ("FC Mouna", ("fc-mouna", "FC Mouna")),
            ("ES d'Agboville", ("es-agboville", "ES Agboville")),
            ("OFC Adiaké", ("ofc-adiake", "OFC Adiaké")),
            ("Yakro FC", ("yamoussoukro-fc", "Yamoussoukro FC")),
            ("Yamoussoukro FC", ("yamoussoukro-fc", "Yamoussoukro FC")),
            ("CO Korhogo", ("co-korhogo", "CO Korhogo")),
            ("LYS Sassandra", ("lys-sassandra", "LYS Sassandra")),
            ("Racing Club d'Abidjan", ("rca", "RCA")),
            ("Zoman FC", ("zoman-fc", "Zoman FC")),
            ("US Tchologo", ("us-tchologo", "US Tchologo")),
            ("ASI Abengourou", ("asi-abengourou", "ASI Abengourou")),
            ("ES Bafing", ("es-baffing", "ES Bafing")),
            ("AS Denguélé", ("denguele-odienne", "AS Denguélé")),
            ("FC 105", ("fc-105", "FC 105")),
            ("AS Abidjan 2", ("as-abidjan-2", "AS Abidjan 2")),
        ]
        for raw, canon in expected:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_club_name(raw), canon)

    def test_afad_other_club_guard_handles_stars_olympic_safely_without_false_positives(self) -> None:
        self.assertEqual(
            AfadCollector._detect_other_club_mention("Ancien joueur de Stars Olympic Football Club d'Abobo"),
            "sol-fc",
        )
        self.assertIsNone(AfadCollector._detect_other_club_mention("Formé à AFAD Plateau"))
        self.assertIsNone(AfadCollector._detect_other_club_mention("Kouassi Jean-Luc Milieu central"))
        self.assertIsNone(AfadCollector._detect_other_club_mention("Touré Ibrahim Défenseur"))

    def test_strict_season_separation_for_sol_fc_keys(self) -> None:
        slug_stars, _ = normalize_club_name("Stars Olympic Football Club d'Abobo")
        slug_sol, _ = normalize_club_name("SOL FC")
        self.assertEqual(slug_stars, slug_sol)

        self.assertEqual(
            make_club_dedupe_key(self.SEASON_CURRENT, slug_stars),
            make_club_dedupe_key(self.SEASON_CURRENT, slug_sol),
        )
        self.assertNotEqual(
            make_club_dedupe_key(self.SEASON_PREVIOUS, slug_stars),
            make_club_dedupe_key(self.SEASON_CURRENT, slug_stars),
        )
        self.assertNotEqual(
            make_standing_dedupe_key(self.SEASON_PREVIOUS, slug_stars),
            make_standing_dedupe_key(self.SEASON_CURRENT, slug_stars),
        )
        self.assertNotEqual(
            make_match_dedupe_key(self.SEASON_PREVIOUS, 5, slug_stars, "es-agboville"),
            make_match_dedupe_key(self.SEASON_CURRENT, 5, slug_stars, "es-agboville"),
        )

    def test_j5_remains_protected_pending_or_divergent_even_when_afad_stars_olympic_aligns(self) -> None:
        afad_club_sol_html = """<!DOCTYPE html>
        <html><head><title>Stars Olympic Football Club d'Abobo – AFAD Plateau</title></head><body>
          <table class="sp-event-blocks">
            <tr class="sp-post">
              <td class="data-date"><time class="sp-event-date" content="2026-10-23 15:30:57">23 Oct 2026</time></td>
              <td class="data-home">
                <a class="team-logo logo-odd" title="Stars Olympic Football Club d'Abobo"></a>
                <h4 class="sp-event-title"><a href="https://afad.ci/match/j5-sol-vs-agboville/">J5-SOL VS Agboville</a></h4>
                <h5 class="sp-event-results"><span class="sp-result">1</span> - <span class="sp-result">2</span></h5>
                <div class="sp-event-league">Ligue 1</div>
                <div class="sp-event-season">2026-2027</div>
              </td>
              <td class="data-away"><a class="team-logo logo-even" title="ES d'Agboville"></a></td>
            </tr>
          </table>
        </body></html>
        """
        afad_collector = AfadCollector()
        afad_matches = afad_collector.parse_club_matches_html(
            afad_club_sol_html,
            url="https://afad.ci/club/sol-fc/",
            season=self.SEASON_CURRENT,
            snapshot_hash="snap-afad-sol-317",
        )
        self.assertEqual(len(afad_matches), 1)
        afad_j5 = afad_matches[0]
        self.assertEqual(afad_j5.home_club_slug, "sol-fc")
        self.assertEqual(afad_j5.home_club_name, "SOL FC")
        self.assertEqual(afad_j5.away_club_slug, "es-agboville")
        self.assertEqual(afad_j5.dedupe_key, "match:2026-2027:j5:sol-fc-vs-es-agboville")
        self.assertEqual((afad_j5.home_score, afad_j5.away_score), (1, 2))
        self.assertEqual(afad_j5.validation_status, ValidationStatus.PENDING)

        # Case 1: 10NAMIC single-source stays 1-1 / pending / non-publishable
        ten_single = CollectionBundle(source="10namic", season=self.SEASON_CURRENT)
        ten_single.snapshots.append(
            RawSnapshot(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season=self.SEASON_CURRENT,
                content_hash="snap-10-317",
                raw_html="<html/>",
            )
        )
        ten_single.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season=self.SEASON_CURRENT,
                competition="Ligue 1",
                matchday=5,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="es-agboville",
                away_club_name="ES Agboville",
                status="finished",
                home_score=1,
                away_score=1,
                dedupe_key="match:2026-2027:j5:sol-fc-vs-es-agboville",
                payload_hash="p10-j5",
                validation_status=ValidationStatus.PENDING,
                season_verified=True,
                detected_season=self.SEASON_CURRENT,
            )
        )
        single_report = reconcile_bundles(
            [ten_single],
            auto_validate_uncontested=False,
            editorial_decisions=APPROVED_EDITORIAL_DECISIONS,
        )
        self.assertEqual((ten_single.matches[0].home_score, ten_single.matches[0].away_score), (1, 1))
        self.assertEqual(ten_single.matches[0].validation_status, ValidationStatus.PENDING)
        self.assertIsNone(ten_single.matches[0].editorial_decision_id)
        self.assertFalse(can_publish_to_production(ten_single.matches[0], single_report.discrepancies))

        # Case 2: Cross-source reconciliation aligns keys and blocks auto-validation of 1-2 via DIVERGENT
        ten_cross = CollectionBundle(source="10namic", season=self.SEASON_CURRENT)
        ten_cross.matches.append(
            MatchRecord(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season=self.SEASON_CURRENT,
                competition="Ligue 1",
                matchday=5,
                home_club_slug="sol-fc",
                home_club_name="SOL FC",
                away_club_slug="es-agboville",
                away_club_name="ES Agboville",
                status="finished",
                home_score=1,
                away_score=1,
                dedupe_key="match:2026-2027:j5:sol-fc-vs-es-agboville",
                payload_hash="p10-j5-cross",
                validation_status=ValidationStatus.PENDING,
                season_verified=True,
                detected_season=self.SEASON_CURRENT,
            )
        )
        afad_bundle = CollectionBundle(source="afad", season=self.SEASON_CURRENT)
        afad_bundle.matches.append(afad_j5)

        cross_report = reconcile_bundles(
            [ten_cross, afad_bundle],
            auto_validate_uncontested=False,
            editorial_decisions=APPROVED_EDITORIAL_DECISIONS,
        )
        self.assertEqual(len(cross_report.discrepancies), 1)
        diff = cross_report.discrepancies[0]
        self.assertEqual(diff.dedupe_key, "match:2026-2027:j5:sol-fc-vs-es-agboville")
        self.assertEqual(diff.field_name, "away_score")
        self.assertEqual((diff.primary_value, diff.secondary_value), ("1", "2"))
        self.assertTrue(diff.blocks_publication)

        # Neither 1-1 nor candidate 1-2 is auto-validated or modified
        self.assertEqual((ten_cross.matches[0].home_score, ten_cross.matches[0].away_score), (1, 1))
        self.assertEqual((afad_j5.home_score, afad_j5.away_score), (1, 2))
        self.assertEqual(ten_cross.matches[0].validation_status, ValidationStatus.DIVERGENT)
        self.assertEqual(afad_j5.validation_status, ValidationStatus.DIVERGENT)
        self.assertFalse(can_publish_to_production(ten_cross.matches[0], cross_report.discrepancies))
        self.assertFalse(can_publish_to_production(afad_j5, cross_report.discrepancies))


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
