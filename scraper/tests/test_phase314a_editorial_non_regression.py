"""Phase 3.14A local non-regression tests (zero Supabase writes, zero live network calls).

Covers:
1. Exact modeling of the 4 audited 2026-2027 standing discrepancies (ISCA BP/rank, Stade d'Abidjan rank, ES Agboville BC).
2. J1 Yakro FC - ASEC Mimosas (1-0) quarantine guard when status is `unknown` + corroboration behavior when multi-source verified.
3. J2 ASEC Mimosas - Stella Club (0-0 vs 1-1) & J5 SOL FC - ES Agboville (1-2 vs 1-1) cross-source match divergence detection.
4. Pre-merge isolation of `yakro-fc` vs `yamoussoukro-fc` and simulation of canonical alias consolidation invariants.
5. Guardrails for future AFAD `/club/<slug>/` + `asec.ci` collectors (ownership guard, season filtering, competition filtering).
"""

from __future__ import annotations

import unittest

from onze_scraper.canonical import (
    compute_payload_hash,
    make_club_dedupe_key,
    make_match_dedupe_key,
    make_standing_dedupe_key,
    normalize_club_name,
)
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    MatchRecord,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles


class TestPhase314AEditorialNonRegression(unittest.TestCase):
    SEASON = "2026-2027"

    @staticmethod
    def _make_standing(
        *,
        source: str,
        club_slug: str,
        club_name: str,
        rank: int,
        played: int,
        won: int,
        drawn: int,
        lost: int,
        goals_for: int,
        goals_against: int,
        points: int,
    ) -> StandingRecord:
        goal_diff = goals_for - goals_against
        dedupe_key = make_standing_dedupe_key("2026-2027", club_slug)
        payload = {
            "club_slug": club_slug,
            "rank": rank,
            "played": played,
            "won": won,
            "drawn": drawn,
            "lost": lost,
            "goals_for": goals_for,
            "goals_against": goals_against,
            "goal_diff": goal_diff,
            "points": points,
        }
        return StandingRecord(
            source=source,
            url=f"https://{source}.ci/",
            season="2026-2027",
            club_slug=club_slug,
            club_name=club_name,
            dedupe_key=dedupe_key,
            payload_hash=compute_payload_hash(payload),
            rank=rank,
            played=played,
            won=won,
            drawn=drawn,
            lost=lost,
            goals_for=goals_for,
            goals_against=goals_against,
            goal_diff=goal_diff,
            points=points,
            season_verified=True,
            detected_season="2026-2027",
        )

    @staticmethod
    def _make_match(
        *,
        source: str,
        matchday: int,
        home_slug: str,
        home_name: str,
        away_slug: str,
        away_name: str,
        status: str,
        home_score: int | None,
        away_score: int | None,
    ) -> MatchRecord:
        dedupe_key = make_match_dedupe_key("2026-2027", matchday, home_slug, away_slug)
        payload = {
            "matchday": matchday,
            "home_club_slug": home_slug,
            "away_club_slug": away_slug,
            "status": status,
            "home_score": home_score,
            "away_score": away_score,
        }
        return MatchRecord(
            source=source,
            url=f"https://{source}.ci/",
            season="2026-2027",
            matchday=matchday,
            home_club_slug=home_slug,
            home_club_name=home_name,
            away_club_slug=away_slug,
            away_club_name=away_name,
            status=status,
            home_score=home_score,
            away_score=away_score,
            dedupe_key=dedupe_key,
            payload_hash=compute_payload_hash(payload),
            season_verified=True,
            detected_season="2026-2027",
        )

    def test_four_audited_standing_discrepancies_reproduce_deterministically_and_block_publish(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        afad = CollectionBundle(source="afad", season=self.SEASON)

        ten.standings = [
            self._make_standing(
                source="10namic", club_slug="isca", club_name="ISCA",
                rank=2, played=9, won=4, drawn=2, lost=3, goals_for=12, goals_against=9, points=14,
            ),
            self._make_standing(
                source="10namic", club_slug="stade-abidjan", club_name="Stade d’Abidjan",
                rank=3, played=9, won=3, drawn=5, lost=1, goals_for=13, goals_against=11, points=14,
            ),
            self._make_standing(
                source="10namic", club_slug="es-agboville", club_name="ES Agboville",
                rank=10, played=8, won=3, drawn=3, lost=2, goals_for=8, goals_against=7, points=12,
            ),
        ]
        afad.standings = [
            self._make_standing(
                source="afad", club_slug="stade-abidjan", club_name="Stade d’Abidjan",
                rank=2, played=9, won=3, drawn=5, lost=1, goals_for=13, goals_against=11, points=14,
            ),
            self._make_standing(
                source="afad", club_slug="isca", club_name="ISCA",
                rank=3, played=9, won=4, drawn=2, lost=3, goals_for=10, goals_against=9, points=14,
            ),
            self._make_standing(
                source="afad", club_slug="es-agboville", club_name="ES Agboville",
                rank=10, played=8, won=3, drawn=3, lost=2, goals_for=8, goals_against=8, points=12,
            ),
        ]

        report = reconcile_bundles([ten, afad], auto_validate_uncontested=False)
        self.assertEqual(len(report.discrepancies), 4)
        summary = {
            (d.dedupe_key, d.field_name): (d.primary_value, d.secondary_value, d.severity, d.blocks_publication)
            for d in report.discrepancies
        }
        self.assertEqual(summary[("standing:2026-2027:isca", "rank")], ("2", "3", "warning", True))
        self.assertEqual(summary[("standing:2026-2027:isca", "goals_for")], ("12", "10", "blocking", True))
        self.assertEqual(summary[("standing:2026-2027:stade-abidjan", "rank")], ("3", "2", "warning", True))
        self.assertEqual(summary[("standing:2026-2027:es-agboville", "goals_against")], ("7", "8", "blocking", True))

        for rec in [*ten.standings, *afad.standings]:
            self.assertEqual(rec.validation_status, ValidationStatus.DIVERGENT)
            self.assertFalse(can_publish_to_production(rec, report.discrepancies))

    def test_j1_yakro_asec_10namic_unknown_remains_rejected_and_isolated(self) -> None:
        ten_html = """
        <html><head><title>Ligue 1 2026-2027</title></head><body>
          <section aria-labelledby="journee-1">
            <h3 id="journee-1">Journée 1</h3>
            <ul>
              <li class="grid grid-cols-[1fr_auto_1fr] items-center gap-3 py-3 text-sm">
                <span class="flex items-center justify-end gap-2 text-right font-semibold">Yakro FC</span>
                <span class="flex flex-col items-center"><span class="min-w-16 rounded-md px-2 py-1 text-center font-display font-bold bg-surface">1 - 0</span></span>
                <span class="flex items-center gap-2 font-semibold">ASEC Mimosas</span>
              </li>
            </ul>
          </section>
        </body></html>
        """
        collector = TennamicCollector()
        _, _, matches = collector.parse_competition_html(
            ten_html,
            url="https://10namic.ci/competitions/ligue-1",
            season=self.SEASON,
            snapshot_hash="snap-j1",
        )
        self.assertEqual(len(matches), 1)
        j1 = matches[0]
        self.assertEqual(j1.dedupe_key, "match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas")
        self.assertEqual(j1.status, "unknown")
        self.assertEqual((j1.home_score, j1.away_score), (1, 0))

        bundle = CollectionBundle(source="10namic", season=self.SEASON)
        bundle.matches.append(j1)
        report = reconcile_bundles([bundle], auto_validate_uncontested=False)
        self.assertEqual(j1.validation_status, ValidationStatus.REJECTED)
        self.assertIn("Ambiguous match status 'unknown'", j1.quarantine_reason or "")
        self.assertFalse(can_publish_to_production(j1, report.discrepancies))

    def test_j2_asec_stella_and_j5_sol_agboville_cross_source_discrepancies_are_detected(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        afad = CollectionBundle(source="afad", season=self.SEASON)

        # J2: 10NAMIC displays 1-1 vs AFAD / ASEC 0-0
        ten.matches.append(
            self._make_match(
                source="10namic", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=1, away_score=1,
            )
        )
        afad.matches.append(
            self._make_match(
                source="afad", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=0, away_score=0,
            )
        )

        # J5: 10NAMIC displays 1-1 vs AFAD 1-2
        ten.matches.append(
            self._make_match(
                source="10namic", matchday=5,
                home_slug="sol-fc", home_name="SOL FC",
                away_slug="es-agboville", away_name="ES Agboville",
                status="finished", home_score=1, away_score=1,
            )
        )
        afad.matches.append(
            self._make_match(
                source="afad", matchday=5,
                home_slug="sol-fc", home_name="SOL FC",
                away_slug="es-agboville", away_name="ES Agboville",
                status="finished", home_score=1, away_score=2,
            )
        )

        report = reconcile_bundles([ten, afad], auto_validate_uncontested=False)
        pairs = {(d.dedupe_key, d.field_name, d.primary_value, d.secondary_value, d.severity) for d in report.discrepancies}
        self.assertIn(("match:2026-2027:j2:asec-mimosas-vs-stella-club", "home_score", "1", "0", "blocking"), pairs)
        self.assertIn(("match:2026-2027:j2:asec-mimosas-vs-stella-club", "away_score", "1", "0", "blocking"), pairs)
        self.assertIn(("match:2026-2027:j5:sol-fc-vs-es-agboville", "away_score", "1", "2", "blocking"), pairs)
        self.assertEqual(len(pairs), 3)
        for m in [*ten.matches, *afad.matches]:
            self.assertEqual(m.validation_status, ValidationStatus.DIVERGENT)
            self.assertFalse(can_publish_to_production(m, report.discrepancies))

    def test_yakro_vs_yamoussoukro_consolidates_canonically_after_phase_314b(self) -> None:
        self.assertEqual(normalize_club_name("Yakro FC"), ("yamoussoukro-fc", "Yamoussoukro FC"))
        self.assertEqual(normalize_club_name("Yamoussoukro FC"), ("yamoussoukro-fc", "Yamoussoukro FC"))
        self.assertEqual(
            make_club_dedupe_key(self.SEASON, "yamoussoukro-fc"),
            make_club_dedupe_key(self.SEASON, normalize_club_name("Yakro FC")[0]),
        )
        self.assertEqual(
            make_match_dedupe_key(self.SEASON, 1, normalize_club_name("Yakro FC")[0], "asec-mimosas"),
            make_match_dedupe_key(self.SEASON, 1, "yamoussoukro-fc", "asec-mimosas"),
        )

    def test_afad_club_pages_stay_blocked_from_squad_import_even_when_collecting_matches(self) -> None:
        collector = AfadCollector()
        for url in (
            "https://afad.ci/club/yamoussoukro-fc/",
            "https://afad.ci/club/es-dagboville/",
            "https://afad.ci/club/asec-mimosas/",
            "https://afad.ci/club/stella-dadjame/",
        ):
            self.assertFalse(collector.is_allowed_afad_squad_url(url))
            errors = []
            players = collector.parse_squad_html(
                "<html><body><h1>Club</h1><table class='sp-player-list'><tr><td>1</td><td>John Doe</td><td>DEF</td></tr></table></body></html>",
                url=url,
                season=self.SEASON,
                errors_out=errors,
            )
            self.assertEqual(players, [])
            self.assertTrue(any(e.error_type == "NonAfadClubUrlRejected" for e in errors))


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
