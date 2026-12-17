"""Phase 3.14B non-regression tests: editorial arbitrations, canonical merge, AFAD extension & ASEC collector."""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

try:
    from test_supabase_staging_contract import _MockPostgRESTState, _start_mock_postgrest
except ImportError:  # pragma: no cover - support both `discover -s scraper/tests` and root pytest
    from tests.test_supabase_staging_contract import _MockPostgRESTState, _start_mock_postgrest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from onze_scraper.canonical import (
    compute_payload_hash,
    make_match_dedupe_key,
    make_standing_dedupe_key,
    normalize_club_name,
)
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    MatchRecord,
    RawSnapshot,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.editorial_decisions import (
    APPROVED_DISCREPANCY_LOCKS,
    APPROVED_EDITORIAL_DECISIONS,
    is_editorial_discrepancy_protected,
)
from onze_scraper.http_client import HttpResponse
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage


class _MapHttpClient:
    def __init__(self, responses: dict[str, HttpResponse]) -> None:
        self._responses = responses

    def fetch(self, url: str, *, source: str = "", **_: object) -> HttpResponse:
        if url not in self._responses:
            raise AssertionError(f"Unexpected URL fetched in test ({source}): {url}")
        return self._responses[url]


class TestPhase314BArbitrationAndCollectors(unittest.TestCase):
    SEASON = "2026-2027"

    @staticmethod
    def _standing(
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
            dedupe_key=make_standing_dedupe_key("2026-2027", club_slug),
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
            raw_snapshot_hash=f"snap-{source}",
            season_verified=True,
            detected_season="2026-2027",
        )

    @staticmethod
    def _match(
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
            dedupe_key=make_match_dedupe_key("2026-2027", matchday, home_slug, away_slug),
            payload_hash=compute_payload_hash(payload),
            raw_snapshot_hash=f"snap-{source}",
            season_verified=True,
            detected_season="2026-2027",
        )

    def test_plan_c_yakro_fc_canonical_alias_consolidation(self) -> None:
        self.assertEqual(normalize_club_name("Yakro FC"), ("yamoussoukro-fc", "Yamoussoukro FC"))
        self.assertEqual(normalize_club_name("Yakro"), ("yamoussoukro-fc", "Yamoussoukro FC"))
        self.assertEqual(normalize_club_name("Yamoussoukro FC"), ("yamoussoukro-fc", "Yamoussoukro FC"))

    def test_plan_a_and_plan_b_editorial_arbitrations_apply_cleanly_with_audit_trail(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        afad = CollectionBundle(source="afad", season=self.SEASON)
        ten.snapshots.append(RawSnapshot(source="10namic", url="https://10namic.ci/", season=self.SEASON, content_hash="snap-10namic", raw_html="<html/>"))
        afad.snapshots.append(RawSnapshot(source="afad", url="https://afad.ci/", season=self.SEASON, content_hash="snap-afad", raw_html="<html/>"))

        ten.standings = [
            self._standing(source="10namic", club_slug="isca", club_name="ISCA", rank=2, played=9, won=4, drawn=2, lost=3, goals_for=12, goals_against=9, points=14),
            self._standing(source="10namic", club_slug="stade-abidjan", club_name="Stade d’Abidjan", rank=3, played=9, won=3, drawn=5, lost=1, goals_for=13, goals_against=11, points=14),
            self._standing(source="10namic", club_slug="es-agboville", club_name="ES Agboville", rank=10, played=8, won=3, drawn=3, lost=2, goals_for=8, goals_against=7, points=12),
        ]
        afad.standings = [
            self._standing(source="afad", club_slug="stade-abidjan", club_name="Stade d’Abidjan", rank=2, played=9, won=3, drawn=5, lost=1, goals_for=13, goals_against=11, points=14),
            self._standing(source="afad", club_slug="isca", club_name="ISCA", rank=3, played=9, won=4, drawn=2, lost=3, goals_for=10, goals_against=9, points=14),
            self._standing(source="afad", club_slug="es-agboville", club_name="ES Agboville", rank=10, played=8, won=3, drawn=3, lost=2, goals_for=8, goals_against=8, points=12),
        ]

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
        _, _, parsed_matches = TennamicCollector().parse_competition_html(
            ten_html,
            url="https://10namic.ci/competitions/ligue-1",
            season=self.SEASON,
            snapshot_hash="snap-10namic",
        )
        ten.matches.extend(parsed_matches)

        report = reconcile_bundles(
            [ten, afad],
            auto_validate_uncontested=False,
            editorial_decisions=APPROVED_EDITORIAL_DECISIONS,
        )

        self.assertEqual(report.discrepancies, [])
        editorial_logs = [e for b in report.bundles for e in b.errors if e.error_type == "EditorialArbitrationApplied"]
        self.assertEqual(len(editorial_logs), 7)

        ten_by_slug = {s.club_slug: s for s in ten.standings}
        self.assertEqual(ten_by_slug["isca"].goals_for, 10)
        self.assertEqual(ten_by_slug["isca"].goal_diff, 1)
        self.assertEqual(ten_by_slug["isca"].rank, 3)
        self.assertEqual(ten_by_slug["isca"].governance_origin, "editorial_arbitrated")
        self.assertEqual(ten_by_slug["isca"].validation_status, ValidationStatus.VALIDATED)
        self.assertTrue(can_publish_to_production(ten_by_slug["isca"], report.discrepancies))

        self.assertEqual(ten_by_slug["stade-abidjan"].rank, 2)
        self.assertEqual(ten_by_slug["stade-abidjan"].validation_status, ValidationStatus.VALIDATED)
        self.assertTrue(can_publish_to_production(ten_by_slug["stade-abidjan"], report.discrepancies))

        afad_agboville = next(s for s in afad.standings if s.club_slug == "es-agboville")
        self.assertEqual(afad_agboville.goals_against, 7)
        self.assertEqual(afad_agboville.goal_diff, 1)
        self.assertEqual(afad_agboville.validation_status, ValidationStatus.VALIDATED)

        j1 = ten.matches[0]
        self.assertEqual(j1.dedupe_key, "match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas")
        self.assertEqual(j1.status, "finished")
        self.assertEqual((j1.home_score, j1.away_score), (1, 0))
        self.assertEqual(j1.kickoff_at, "2026-09-26T15:30:00Z")
        self.assertEqual(j1.venue, "Stade Charles Konan Banny")
        self.assertEqual(j1.governance_origin, "editorial_arbitrated")
        self.assertEqual(j1.editorial_decision_id, "DEC-314B-B-J1-YAMOUSSOUKRO-ASEC")
        self.assertEqual(j1.validation_status, ValidationStatus.VALIDATED)
        self.assertTrue(can_publish_to_production(j1, report.discrepancies))

        editorial_logs = [e for b in report.bundles for e in b.errors if e.error_type == "EditorialArbitrationApplied"]
        self.assertEqual(len(editorial_logs), 7)

    def test_editorial_decisions_do_not_blindly_overwrite_future_matchday_changes(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        ten.standings = [
            # Played advanced to 10 (future matchday) -> decision must NOT overwrite raw values
            self._standing(source="10namic", club_slug="isca", club_name="ISCA", rank=2, played=10, won=4, drawn=2, lost=4, goals_for=12, goals_against=10, points=14),
        ]
        report = reconcile_bundles([ten], auto_validate_uncontested=False, editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        editorial_logs = [e for b in report.bundles for e in b.errors if e.error_type == "EditorialArbitrationApplied"]
        self.assertEqual(editorial_logs, [])
        self.assertEqual(ten.standings[0].goals_for, 12)
        self.assertIsNone(ten.standings[0].editorial_decision_id)
        self.assertNotEqual(ten.standings[0].governance_origin, "editorial_arbitrated")

    def test_j2_asec_stella_arbitrated_in_316b_while_j5_sol_agboville_remains_un_arbitrated(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        afad = CollectionBundle(source="afad", season=self.SEASON)
        asec = CollectionBundle(source="asec", season=self.SEASON)

        # J2: 10NAMIC displays 1-1 vs AFAD / ASEC 0-0 -> authorized in Phase 3.16B
        ten.matches.append(
            self._match(
                source="10namic", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=1, away_score=1,
            )
        )
        afad.matches.append(
            self._match(
                source="afad", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=0, away_score=0,
            )
        )
        asec.matches.append(
            self._match(
                source="asec", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=0, away_score=0,
            )
        )

        # J5: 10NAMIC displays 1-1 vs AFAD 1-2 -> EXPLICITLY NOT AUTHORIZED (must remain divergent/blocked)
        ten.matches.append(
            self._match(
                source="10namic", matchday=5,
                home_slug="sol-fc", home_name="SOL FC",
                away_slug="es-agboville", away_name="ES Agboville",
                status="finished", home_score=1, away_score=1,
            )
        )
        afad.matches.append(
            self._match(
                source="afad", matchday=5,
                home_slug="sol-fc", home_name="SOL FC",
                away_slug="es-agboville", away_name="ES Agboville",
                status="finished", home_score=1, away_score=2,
            )
        )

        report = reconcile_bundles(
            [ten, afad, asec],
            auto_validate_uncontested=False,
            editorial_decisions=APPROVED_EDITORIAL_DECISIONS,
        )
        editorial_logs = [e for b in report.bundles for e in b.errors if e.error_type == "EditorialArbitrationApplied"]
        self.assertEqual(len(editorial_logs), 3)
        j2_log_10 = next(e for e in editorial_logs if e.source == "10namic")
        self.assertEqual(j2_log_10.context["decision_id"], "DEC-316B-J2-ASEC-STELLA-10NAMIC")
        self.assertEqual(
            j2_log_10.context["provenance_notes"]["venue_value"],
            "Stade Alassane Ouattara d'Ebimpé",
        )
        self.assertFalse(j2_log_10.context["provenance_notes"]["venue_verified_independently_on_ground"])
        self.assertIn("sources secondaires", j2_log_10.context["provenance_notes"]["venue_documentary_reserve"])

        # J2 across all 3 sources is reconciled to 0-0 / finished / validated
        for j2 in (ten.matches[0], afad.matches[0], asec.matches[0]):
            self.assertEqual((j2.home_score, j2.away_score), (0, 0))
            self.assertEqual(j2.status, "finished")
            self.assertEqual(j2.venue, "Stade Alassane Ouattara d'Ebimpé")
            self.assertEqual(j2.validation_status, ValidationStatus.VALIDATED)
            self.assertEqual(j2.governance_origin, "editorial_arbitrated")
            self.assertTrue(can_publish_to_production(j2, report.discrepancies))

        # Only J5 away_score discrepancy remains (1 discrepancy), keeping J5 divergent and unpublishable
        self.assertEqual(len(report.discrepancies), 1)
        self.assertEqual(report.discrepancies[0].dedupe_key, "match:2026-2027:j5:sol-fc-vs-es-agboville")
        for j5 in (ten.matches[1], afad.matches[1]):
            self.assertEqual(j5.validation_status, ValidationStatus.DIVERGENT)
            self.assertFalse(can_publish_to_production(j5, report.discrepancies))

    def test_j5_single_source_remains_pending_without_editorial_decision(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        ten.matches.append(
            self._match(
                source="10namic", matchday=5,
                home_slug="sol-fc", home_name="SOL FC",
                away_slug="es-agboville", away_name="ES Agboville",
                status="finished", home_score=1, away_score=1,
            )
        )
        report = reconcile_bundles([ten], auto_validate_uncontested=False, editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        self.assertEqual(ten.matches[0].validation_status, ValidationStatus.PENDING)
        self.assertIsNone(ten.matches[0].editorial_decision_id)
        self.assertFalse(can_publish_to_production(ten.matches[0], report.discrepancies))

    def test_j2_editorial_decision_does_not_overwrite_if_precondition_differs(self) -> None:
        ten = CollectionBundle(source="10namic", season=self.SEASON)
        ten.matches.append(
            self._match(
                source="10namic", matchday=2,
                home_slug="asec-mimosas", home_name="ASEC Mimosas",
                away_slug="stella-club", away_name="Stella Club",
                status="finished", home_score=2, away_score=2,
            )
        )
        reconcile_bundles([ten], auto_validate_uncontested=False, editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        self.assertEqual((ten.matches[0].home_score, ten.matches[0].away_score), (2, 2))
        self.assertIsNone(ten.matches[0].editorial_decision_id)
        self.assertEqual(ten.matches[0].validation_status, ValidationStatus.PENDING)

    def test_resolved_editorial_discrepancies_never_auto_reopen_in_storage(self) -> None:
        lock = APPROVED_DISCREPANCY_LOCKS[0]
        diff = DiscrepancyRecord(
            season=lock.season,
            entity_type=lock.entity_type,
            dedupe_key=lock.dedupe_key,
            field_name=lock.field_name,
            primary_source=lock.primary_source,
            primary_value=lock.primary_value,
            secondary_source=lock.secondary_source,
            secondary_value=lock.secondary_value,
            severity="blocking",
            blocks_publication=True,
        )
        self.assertEqual(diff.deduplication_key(), lock.discrepancy_key())

        protected_row = {
            "id": lock.discrepancy_id,
            "season": lock.season,
            "entity_type": lock.entity_type,
            "dedupe_key": lock.dedupe_key,
            "field_name": lock.field_name,
            "primary_source": lock.primary_source,
            "primary_value": lock.primary_value,
            "secondary_source": lock.secondary_source,
            "secondary_value": lock.secondary_value,
            "discrepancy_key": lock.discrepancy_key(),
            "resolution_status": lock.resolution_status,
            "resolved_by": lock.resolved_by,
            "resolved_at": lock.resolved_at,
            "resolution_notes": lock.to_resolution_notes(),
        }
        self.assertIsNotNone(is_editorial_discrepancy_protected(diff, [protected_row]))

        # Non-editorial resolved row (legacy admin) is NOT protected and must still reopen
        non_editorial = dict(protected_row, resolved_by="admin@onze-ci", resolution_notes="manual fix")
        self.assertIsNone(is_editorial_discrepancy_protected(diff, [non_editorial]))

        # Verify against PostgREST mock that persist_report suppresses reopening of locked row
        state = _MockPostgRESTState()
        state.tables["ingest_discrepancies"].append(dict(protected_row))
        report = reconcile_bundles([CollectionBundle(source="10namic", season=self.SEASON)], editorial_decisions=())
        report.discrepancies.append(diff)

        server, base_url = _start_mock_postgrest(state, service_key="svc-secret")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret")
            res = storage.persist_report(report, self.SEASON)
            self.assertEqual(res.discrepancies_reopened, 0)
            self.assertEqual(res.discrepancies_saved, 0)
            self.assertEqual(res.discrepancies_unchanged_skipped, 1)
            self.assertEqual(len(state.tables["ingest_discrepancies"]), 1)
        finally:
            server.shutdown()
            server.server_close()

    def test_plan_e_afad_extended_standings_club_matches_and_squad_guard(self) -> None:
        classement_html = """<!DOCTYPE html>
        <html><head><title>Classement Ligue 1 2026-2027 – AFAD Plateau</title></head><body>
          <table class="sp-league-table">
            <thead><tr><th>Pos</th><th>Club</th><th>J</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>DB</th><th>Pts</th></tr></thead>
            <tbody>
              <tr><td>1</td><td>ASEC Mimosas</td><td>10</td><td>6</td><td>3</td><td>1</td><td>15</td><td>6</td><td>9</td><td>21</td></tr>
              <tr><td>2</td><td>Stade d'Abidjan</td><td>9</td><td>3</td><td>5</td><td>1</td><td>13</td><td>11</td><td>2</td><td>14</td></tr>
            </tbody>
          </table>
        </body></html>
        """
        club_agboville_html = """<!DOCTYPE html>
        <html><head><title>ES d’Agboville – AFAD Plateau</title></head><body>
          <table class="sp-player-list">
            <tr><td>1</td><td>Foreign Player Should Never Import</td><td>ATT</td></tr>
          </table>
          <table class="sp-event-blocks">
            <tr class="sp-post">
              <td class="data-date"><time class="sp-event-date" content="2026-10-18 15:30:00">18 Oct 2026</time></td>
              <td class="data-home">
                <a class="team-logo logo-odd" title="SOL FC"></a>
                <h4 class="sp-event-title"><a href="https://afad.ci/rencontre/j5-sol-agboville/">J5-SOL FC vs ES d'Agboville</a></h4>
                <h5 class="sp-event-results"><span class="sp-result">1</span> - <span class="sp-result">2</span></h5>
                <div class="sp-event-league">Ligue 1</div>
                <div class="sp-event-season">2026-2027</div>
                <div class="sp-event-venue">Stade Robert Champroux</div>
              </td>
              <td class="data-away"><a class="team-logo logo-even" title="ES d'Agboville"></a></td>
            </tr>
            <tr class="sp-post">
              <td class="data-date"><time class="sp-event-date" content="2026-11-29 15:30:00">29 Nov 2026</time></td>
              <td class="data-home">
                <a class="team-logo logo-odd" title="ES d'Agboville"></a>
                <h4 class="sp-event-title"><a href="https://afad.ci/rencontre/coupe/">Coupe Nationale: ES d'Agboville vs SOA</a></h4>
                <h5 class="sp-event-results"><span class="sp-result">0</span> - <span class="sp-result">1</span></h5>
                <div class="sp-event-league">Coupe Nationale</div>
                <div class="sp-event-season">2026-2027</div>
              </td>
              <td class="data-away"><a class="team-logo logo-even" title="SOA"></a></td>
            </tr>
            <tr class="sp-post">
              <td class="data-date"><time class="sp-event-date" content="2024-03-10 15:30:00">10 Mar 2024</time></td>
              <td class="data-home">
                <a class="team-logo logo-odd" title="ES d'Agboville"></a>
                <h4 class="sp-event-title"><a href="https://afad.ci/rencontre/old/">J2-ES d'Agboville vs SOA</a></h4>
                <h5 class="sp-event-results"><span class="sp-result">1</span> - <span class="sp-result">0</span></h5>
                <div class="sp-event-league">Ligue 1</div>
                <div class="sp-event-season">2023-2024</div>
              </td>
              <td class="data-away"><a class="team-logo logo-even" title="SOA"></a></td>
            </tr>
          </table>
        </body></html>
        """
        equipe_html = """<!DOCTYPE html>
        <html><head><title>Notre Equipe – AFAD</title></head><body>
          <div class="sc_blogger_item sp_season-2026-2027">
            <span class="player-number">21</span>
            <h6 class="entry-title"><a href="https://afad.ci/joueur/minoungou/">Minoungou Benedict</a></h6>
            <span class="item-role">Attaquant</span>
          </div>
          <div class="sc_blogger_item">
            <h6 class="entry-title"><a>Koffi Firmin</a></h6>
            <span class="item-role">Entraîneur Principal</span>
          </div>
        </body></html>
        """
        client = _MapHttpClient(
            {
                "https://afad.ci/classement/classement-ligue1/": HttpResponse(
                    url="https://afad.ci/classement/classement-ligue1/", status=200, body=classement_html
                ),
                "https://afad.ci/club/es-dagboville/": HttpResponse(
                    url="https://afad.ci/club/es-dagboville/", status=200, body=club_agboville_html
                ),
                "https://afad.ci/equipe/": HttpResponse(
                    url="https://afad.ci/equipe/", status=200, body=equipe_html
                ),
            }
        )
        collector = AfadCollector(
            http_client=client,
            standings_url="https://afad.ci/classement/classement-ligue1/",
            club_match_urls=["https://afad.ci/club/es-dagboville/"],
            squad_urls=["https://afad.ci/equipe/", "https://afad.ci/club/es-dagboville/"],
        )
        bundle = collector.collect(self.SEASON)

        self.assertEqual(len(bundle.standings), 2)
        self.assertEqual(bundle.standings[0].club_slug, "asec-mimosas")
        # Matches collected ONLY for Ligue 1 2026-2027 (cup and 2023-2024 ignored)
        self.assertEqual(len(bundle.matches), 1)
        m = bundle.matches[0]
        self.assertEqual(m.dedupe_key, "match:2026-2027:j5:sol-fc-vs-es-agboville")
        self.assertEqual((m.home_score, m.away_score), (1, 2))
        self.assertEqual(m.venue, "Stade Robert Champroux")
        # Non-AFAD club URL strictly rejected for squad import; only AFAD verified player kept
        self.assertEqual(len(bundle.players), 1)
        self.assertEqual(bundle.players[0].club_slug, "afad-plateau")
        self.assertTrue(any(e.error_type == "NonAfadClubUrlRejected" for e in bundle.errors))

    def test_plan_f_asec_collector_ranking_results_and_team_guards(self) -> None:
        ranking_html = """<!DOCTYPE html>
        <html><head><title>ASEC Mimosas - Classement</title></head><body>
          <h2>Ligue 1 : SAISON 2026-2027</h2>
          <div class="dropdown">
            <a href="/season/ranking/saison-2022-2023">2022-2023</a>
            <a href="/season/ranking/saison-2023-2024">2023-2024</a>
          </div>
          <table>
            <thead><tr><th>Pos</th><th>Club</th><th>J</th><th>G</th><th>N</th><th>P</th><th>BP</th><th>BC</th><th>Diff</th><th>Pts</th></tr></thead>
            <tbody>
              <tr><td>1</td><td><img src="https://www.asec.ci/asec.png"/> ASEC MIMOSAS</td><td>10</td><td>6</td><td>3</td><td>1</td><td>15</td><td>6</td><td>+9</td><td>21</td></tr>
              <tr><td>2</td><td><img src="https://www.asec.ci/stade.png"/> STADE D'ABIDJAN</td><td>9</td><td>3</td><td>5</td><td>1</td><td>13</td><td>11</td><td>+2</td><td>14</td></tr>
            </tbody>
          </table>
        </body></html>
        """
        results_html = """<!DOCTYPE html>
        <html><head><title>ASEC Mimosas - Résultats</title></head><body>
          <h2>Ligue 1 : SAISON 2026-2027</h2>
          <div class="card">
            <div class="card-header"><span>Ligue 1 - Journée 1</span><span>26 septembre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img src="yakro.png"/><span>Yakro FC</span></div>
              <div class="col-lg-4"><span class="feature-box-icon">1</span><span class="feature-box-icon">0</span><div class="feature-box-info">Stade Charles Konan Banny</div></div>
              <div class="col-lg-4"><img src="asec.png"/><span>ASEC Mimosas</span></div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><span>Ligue 1 - Journée 9</span><span>22 novembre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img src="asec.png"/><span>ASEC Mimosas</span></div>
              <div class="col-lg-4"><span class="feature-box-icon">1</span><span class="feature-box-icon">1</span><div class="feature-box-info">Stade Félix Houphouët-Boigny</div></div>
              <div class="col-lg-4"><img src="bouake.png"/><span>Bouaké FC</span></div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><span>Ligue 1 - Journée 9</span><span>22 novembre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img src="asec.png"/><span>ASEC Mimosas</span></div>
              <div class="col-lg-4"><span class="feature-box-icon">1</span><span class="feature-box-icon">1</span><div class="feature-box-info">Stade Félix Houphouët-Boigny</div></div>
              <div class="col-lg-4"><img src="bouake.png"/><span>Bouaké FC</span></div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><span>Ligue 1 - Journée 10</span><span>06 décembre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img src="sol.png"/><span>SOL FC</span></div>
              <div class="col-lg-4"><span>15:30</span><div class="feature-box-info">Stade Champroux</div></div>
              <div class="col-lg-4"><img src="asec.png"/><span>ASEC Mimosas</span></div>
            </div>
          </div>
          <div class="card">
            <div class="card-header"><span>CAF Champions League - Tour 2</span><span>18 octobre 2026</span></div>
            <div class="card-body">
              <div class="col-lg-4"><img src="asec.png"/><span>ASEC Mimosas</span></div>
              <div class="col-lg-4"><span class="feature-box-icon">3</span><span class="feature-box-icon">0</span></div>
              <div class="col-lg-4"><img src="opp.png"/><span>Power Dynamos</span></div>
            </div>
          </div>
        </body></html>
        """
        team_html_no_season = """<!DOCTYPE html>
        <html><head><title>ASEC Mimosas - Effectif</title></head><body>
          <h2>Effectif Pro</h2>
          <div class="isotope-item">
            <a href="https://www.asec.ci/player/folly/"><img src="folly.jpg"/></a>
            <span class="thumb-info-inner">Ayayi Charles Folly</span>
            <span class="thumb-info-type">Gardien</span>
          </div>
          <div class="isotope-item">
            <a href="https://www.asec.ci/staff/chevalier/"><img src="chevalier.jpg"/></a>
            <span class="thumb-info-inner">Julien Chevalier</span>
            <span class="thumb-info-type">Entraîneur principal</span>
          </div>
        </body></html>
        """
        client = _MapHttpClient(
            {
                "https://www.asec.ci/season/ranking": HttpResponse(
                    url="https://www.asec.ci/season/ranking", status=200, body=ranking_html
                ),
                "https://www.asec.ci/season/results": HttpResponse(
                    url="https://www.asec.ci/season/results", status=200, body=results_html
                ),
                "https://www.asec.ci/season/team": HttpResponse(
                    url="https://www.asec.ci/season/team", status=200, body=team_html_no_season
                ),
            }
        )
        bundle = AsecCollector(http_client=client).collect(self.SEASON)

        # Standings parsed and active heading 2026-2027 verified even with archive dropdown links
        self.assertEqual(len(bundle.standings), 2)
        self.assertTrue(bundle.standings[0].season_verified)
        self.assertEqual(bundle.standings[0].club_slug, "asec-mimosas")

        # CAF Champions League excluded; duplicate J9 banner deduplicated -> strictly 3 matches
        self.assertEqual(len(bundle.matches), 3)
        by_key = {m.dedupe_key: m for m in bundle.matches}
        self.assertIn("match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas", by_key)
        self.assertEqual(by_key["match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas"].home_score, 1)
        self.assertEqual(by_key["match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas"].away_score, 0)
        self.assertEqual(by_key["match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas"].venue, "Stade Charles Konan Banny")
        self.assertEqual(by_key["match:2026-2027:j9:asec-mimosas-vs-bouake-fc"].status, "finished")
        self.assertEqual(by_key["match:2026-2027:j10:sol-fc-vs-asec-mimosas"].status, "scheduled")

        # Team strictly scoped to asec-mimosas, staff excluded, season_verified NEVER fabricated
        self.assertEqual(len(bundle.players), 1)
        p = bundle.players[0]
        self.assertEqual(p.club_slug, "asec-mimosas")
        self.assertTrue(p.club_ownership_verified)
        self.assertEqual(p.position_code, "GB")
        self.assertFalse(p.season_verified)
        self.assertTrue(any(e.error_type == "SeasonUnverified" for e in bundle.errors))

        reconciled = reconcile_bundles([bundle], auto_validate_uncontested=False)
        self.assertFalse(p.season_verified)
        self.assertFalse(can_publish_to_production(p, reconciled.discrepancies))

    def test_with_live_flag_disabled_in_unit_tests(self) -> None:
        with patch.dict("os.environ", {}, clear=False):
            self.assertEqual(len(APPROVED_EDITORIAL_DECISIONS), 9)
            self.assertEqual(len(APPROVED_DISCREPANCY_LOCKS), 8)
            parsed = json.loads(APPROVED_DISCREPANCY_LOCKS[0].to_resolution_notes())
            self.assertTrue(parsed["prevent_auto_reopen"])
            j2_lock = next(
                lock for lock in APPROVED_DISCREPANCY_LOCKS if lock.discrepancy_id == "lock-316b-j2-home-afad-10namic"
            )
            j2_diff = DiscrepancyRecord(
                season=j2_lock.season,
                entity_type=j2_lock.entity_type,
                dedupe_key=j2_lock.dedupe_key,
                field_name=j2_lock.field_name,
                primary_source=j2_lock.primary_source,
                primary_value=j2_lock.primary_value,
                secondary_source=j2_lock.secondary_source,
                secondary_value=j2_lock.secondary_value,
                severity="blocking",
                blocks_publication=True,
            )
            self.assertEqual(j2_diff.deduplication_key(), j2_lock.discrepancy_key())
            j2_row = {
                "id": j2_lock.discrepancy_id,
                "discrepancy_key": j2_lock.discrepancy_key(),
                "resolution_status": j2_lock.resolution_status,
                "resolved_by": j2_lock.resolved_by,
                "resolved_at": j2_lock.resolved_at,
                "resolution_notes": j2_lock.to_resolution_notes(),
            }
            self.assertIsNotNone(is_editorial_discrepancy_protected(j2_diff, [j2_row]))


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
