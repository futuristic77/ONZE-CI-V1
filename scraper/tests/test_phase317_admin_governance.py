"""Phase 3.17 unit tests: dynamic alias registry, collision guards, 9-type anomaly detector, and editorial safety."""

from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest

from onze_scraper.anomalies import (
    ANOMALY_TYPES,
    detect_anomalies,
    suggest_probable_club_alias,
)
from onze_scraper.canonical import (
    AliasCollisionError,
    AliasRule,
    DynamicAliasRegistry,
    build_runtime_alias_registry,
    load_approved_aliases_from_json,
    load_approved_aliases_from_postgrest,
    load_approved_aliases_from_server,
    normalize_club_name,
)
from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    ErrorLogRecord,
    MatchRecord,
    PlayerRecord,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.editorial_decisions import (
    APPROVED_EDITORIAL_DECISIONS,
    EditorialDecision,
    export_editorial_registry_snapshot,
    merge_editorial_decisions,
    validate_editorial_decision_safety,
)
from onze_scraper.reconciliation import reconcile_bundles


class TestPhase317AdminGovernance(unittest.TestCase):
    SEASON = "2026-2027"

    def test_dynamic_alias_registry_collision_deactivation_and_server_loaders(self) -> None:
        reg = DynamicAliasRegistry()
        self.assertEqual(normalize_club_name("SOL FC", registry=reg), ("sol-fc", "SOL FC"))

        # Collision with distinct club (ASEC Mimosas -> sol-fc) must be blocked
        coll = reg.detect_collision("ASEC Mimosas", "sol-fc")
        self.assertTrue(coll["collision"])
        self.assertEqual(coll["existing_slug"], "asec-mimosas")
        with self.assertRaises(AliasCollisionError):
            reg.apply_rule(
                AliasRule(
                    raw_alias="ASEC Mimosas",
                    normalized_alias="asec mimosas",
                    canonical_slug="sol-fc",
                    status="approved",
                )
            )

        # Adding a new approved dynamic alias updates resolution cleanly
        reg.apply_rule(
            AliasRule(
                raw_alias="SOL Abobo Élite",
                normalized_alias="sol abobo elite",
                canonical_slug="sol-fc",
                provenance="admin_ui",
                status="approved",
                decided_by="admin@onze-ci.ci",
                decided_at="2026-12-17T04:00:00Z",
            )
        )
        self.assertEqual(normalize_club_name("SOL Abobo Élite", registry=reg), ("sol-fc", "SOL FC"))

        # Deactivating preserves history and stops active alias matching
        reg.apply_rule(
            AliasRule(
                raw_alias="SOL Abobo Élite",
                normalized_alias="sol abobo elite",
                canonical_slug="sol-fc",
                provenance="admin_ui",
                status="deactivated",
                decided_by="admin@onze-ci.ci",
                decided_at="2026-12-17T04:05:00Z",
            )
        )
        res_after = reg.resolve("SOL Abobo Élite")
        self.assertTrue(res_after.is_unknown)
        self.assertEqual(len(reg.history), 2)

        # Server loader enforces HTTPS for remote endpoints and parses only approved aliases
        with self.assertRaises(ValueError):
            load_approved_aliases_from_server("http://evil.example.com/api/aliases")

        server_payload = json.dumps(
            {
                "aliases": [
                    {
                        "canonical_slug": "sol-fc",
                        "raw_alias": "Stars Olympic Club d'Abobo",
                        "normalized_alias": "stars olympic club dabobo",
                        "validation_status": "approved",
                        "provenance": "admin_backoffice",
                    },
                    {
                        "canonical_slug": "sol-fc",
                        "raw_alias": "Unapproved Candidate",
                        "normalized_alias": "unapproved candidate",
                        "validation_status": "proposed",
                    },
                ]
            }
        )
        rules = load_approved_aliases_from_server(
            "https://onze.ci/api/internal/approved-aliases",
            collector_token="tok",
            transport=lambda url, hdrs, timeout: (200, server_payload),
        )
        self.assertEqual(len(rules), 1)
        self.assertEqual(rules[0].normalized_alias, "stars olympic club dabobo")

        pg_rules = load_approved_aliases_from_postgrest(
            "https://stg.supabase.co",
            "svc-key",
            transport=lambda url, hdrs, timeout: (
                200,
                json.dumps(
                    [
                        {
                            "canonical_slug": "sol-fc",
                            "raw_alias": "Stars Olympic Dabobo",
                            "normalized_alias": "stars olympic dabobo",
                            "provenance": "supabase_rpc",
                        }
                    ]
                ),
            ),
        )
        self.assertEqual(len(pg_rules), 1)
        self.assertEqual(pg_rules[0].canonical_slug, "sol-fc")

        with tempfile.TemporaryDirectory() as tmpdir:
            p = Path(tmpdir) / "aliases.json"
            p.write_text(server_payload, encoding="utf-8")
            file_rules = load_approved_aliases_from_json(p)
            self.assertEqual(len(file_rules), 1)

    def test_anomaly_detector_covers_all_9_categories_without_auto_validation(self) -> None:
        reg = build_runtime_alias_registry(pending_keys=["Stars Olympic Football Club Dabobo"])
        suggestion = suggest_probable_club_alias("Stars Olympic Football Club Dabobo", registry=reg)
        self.assertIsNotNone(suggestion)
        assert suggestion is not None
        self.assertEqual(suggestion["candidate_slug"], "sol-fc")
        self.assertGreaterEqual(suggestion["confidence"], 0.85)

        b1 = CollectionBundle(source="10namic", season=self.SEASON)
        b2 = CollectionBundle(source="afad", season=self.SEASON)

        # 1. probable_alias + 2. unknown_club + 3. potential_duplicate (two clubs very close)
        b1.clubs.extend(
            [
                ClubRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    canonical_slug="sol-fc", name="Stars Olympic Football Club Dabobo",
                    dedupe_key=f"club:{self.SEASON}:sol-fc", payload_hash="c1",
                ),
                ClubRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    canonical_slug="inconnu-club", name="AS Mystère Plateau",
                    dedupe_key=f"club:{self.SEASON}:inconnu-club", payload_hash="c2",
                ),
                ClubRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    canonical_slug="asec-bis", name="ASEC Mimosas Bis",
                    dedupe_key=f"club:{self.SEASON}:asec-bis", payload_hash="c3",
                ),
                ClubRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    canonical_slug="asec-mimosas", name="ASEC Mimosas",
                    dedupe_key=f"club:{self.SEASON}:asec-mimosas", payload_hash="c4",
                ),
            ]
        )

        # 4. unknown_player (unverified club ownership)
        b2.players.append(
            PlayerRecord(
                source="afad", url="https://afad.ci/equipe/", season=self.SEASON,
                club_slug="afad-plateau", club_name="AFAD Plateau", full_name="Joueur Sans Preuve",
                dedupe_key=f"player:{self.SEASON}:afad-plateau:joueur-sans-preuve", payload_hash="p1",
                club_ownership_verified=False, ownership_note=None,
            )
        )

        # 5. divergent_score (J5 SOL FC 1-1 vs 1-2) + 6. unreliable_match_status + 7. stale_season_data
        b1.matches.extend(
            [
                MatchRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    matchday=5, home_club_slug="sol-fc", home_club_name="SOL FC",
                    away_club_slug="es-agboville", away_club_name="ES Agboville",
                    status="finished", home_score=1, away_score=1,
                    dedupe_key=f"match:{self.SEASON}:j5:sol-fc-vs-es-agboville", payload_hash="mj5-1",
                    season_verified=True, detected_season=self.SEASON,
                ),
                MatchRecord(
                    source="10namic", url="https://10namic.ci/", season=self.SEASON,
                    matchday=9, home_club_slug="isca", home_club_name="ISCA",
                    away_club_slug="fc-mouna", away_club_name="FC Mouna",
                    status="unknown", home_score=1, away_score=0,
                    dedupe_key=f"match:{self.SEASON}:j9:isca-vs-fc-mouna", payload_hash="mj9",
                    season_verified=True, detected_season=self.SEASON,
                ),
                MatchRecord(
                    source="10namic", url="https://10namic.ci/", season="2023-2024",
                    matchday=1, home_club_slug="soa", home_club_name="SOA",
                    away_club_slug="rca", away_club_name="RCA",
                    status="finished", home_score=0, away_score=0,
                    dedupe_key="match:2023-2024:j1:soa-vs-rca", payload_hash="mold",
                    season_verified=False, detected_season="2023-2024",
                ),
            ]
        )
        b2.matches.append(
            MatchRecord(
                source="afad", url="https://afad.ci/", season=self.SEASON,
                matchday=5, home_club_slug="sol-fc", home_club_name="SOL FC",
                away_club_slug="es-agboville", away_club_name="ES Agboville",
                status="finished", home_score=1, away_score=2,
                dedupe_key=f"match:{self.SEASON}:j5:sol-fc-vs-es-agboville", payload_hash="mj5-2",
                season_verified=True, detected_season=self.SEASON,
            )
        )

        # 8. inconsistent_standing
        b1.standings.append(
            StandingRecord(
                source="10namic", url="https://10namic.ci/", season=self.SEASON,
                club_slug="stella-club", club_name="Stella Club",
                dedupe_key=f"standing:{self.SEASON}:stella-club", payload_hash="st1",
                rank=1, played=10, won=3, drawn=3, lost=3, goals_for=10, goals_against=9, goal_diff=1, points=12,
                season_verified=True, detected_season=self.SEASON,
            )
        )

        # 9. source_inaccessible
        b2.errors.append(
            ErrorLogRecord(
                source="fifciv", url="https://www.fifciv.com/", stage="fetch",
                error_type="HTTP403", error_message="Accès refusé (HTTP 403)", retryable=True,
            )
        )

        report = reconcile_bundles([b1, b2], auto_validate_uncontested=False, editorial_decisions=APPROVED_EDITORIAL_DECISIONS)
        proposals = detect_anomalies([b1, b2], report, requested_season=self.SEASON, registry=reg)

        detected_types = {p.anomaly_type for p in proposals}
        self.assertEqual(set(ANOMALY_TYPES), detected_types)
        for p in proposals:
            self.assertFalse(p.editorial_validated)
            self.assertTrue(p.requires_human_validation)
            self.assertEqual(p.proposal_status, "pending_review")
            self.assertGreater(len(p.evidence), 0)
            self.assertGreaterEqual(p.confidence, 0.5)

    def test_editorial_safety_guards_protect_j2_j5_and_block_standings_auto_validation(self) -> None:
        # Standings arithmetic alone must never auto-validate a match score
        bad_auto = EditorialDecision(
            decision_id="DEC-BAD-AUTO",
            season=self.SEASON,
            entity_type="match",
            dedupe_key=f"match:{self.SEASON}:j8:co-korhogo-vs-rca",
            retained_values={"home_score": 2, "away_score": 1},
            set_validated=True,
            approved_by="admin@onze-ci.ci",
            reason="Déduit uniquement depuis les points du classement",
            provenance_notes={"derived_from_standings_only": True},
        )
        with self.assertRaises(ValueError):
            validate_editorial_decision_safety(bad_auto)

        # J5 protected during Phase 3.17
        j5_override = EditorialDecision(
            decision_id="DEC-J5-OVERRIDE",
            season=self.SEASON,
            entity_type="match",
            dedupe_key=f"match:{self.SEASON}:j5:sol-fc-vs-es-agboville",
            retained_values={"home_score": 1, "away_score": 2},
            set_validated=True,
            approved_by="admin@onze-ci.ci",
            reason="Tentative de modification de J5",
        )
        with self.assertRaises(ValueError):
            merge_editorial_decisions([j5_override], protect_phase317_invariants=True)

        snap = export_editorial_registry_snapshot()
        self.assertEqual(len(snap["decisions"]), 9)
        self.assertEqual(len(snap["locks"]), 8)

    def test_proposed_supabase_governance_migration_enforces_rls_and_safety(self) -> None:
        sql_path = (
            Path(__file__).resolve().parents[2]
            / "supabase"
            / "proposals"
            / "20261217000000_admin_governance_autonome_proposed.sql"
        )
        sql = sql_path.read_text(encoding="utf-8")
        non_comment_sql = "\n".join(
            line for line in sql.splitlines() if not line.lstrip().startswith("--")
        )
        self.assertIn("PROPOSITION LOCALE — NON APPLIQUÉE", sql)
        self.assertIn("enable row level security", sql.lower())
        self.assertIn("revoke all on table", sql.lower())
        self.assertIn("app_metadata", non_comment_sql)
        self.assertNotIn("user_metadata", non_comment_sql)
        self.assertNotIn("sync-ligue1", non_comment_sql)
        self.assertIn("uq_admin_club_aliases_active_normalized", sql)
        self.assertIn("get_approved_club_aliases", sql)


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
