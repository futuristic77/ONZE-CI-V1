"""Phase 3.18 audit tests: SQL hardening/rollback/post-verify invariants and read-only functional scenarios."""

from __future__ import annotations

from pathlib import Path
import unittest

from onze_scraper.anomalies import ANOMALY_TYPES, suggest_probable_club_alias
from onze_scraper.canonical import (
    AliasCollisionError,
    AliasRule,
    DynamicAliasRegistry,
    _parse_alias_payload_rows,
    build_runtime_alias_registry,
)
from onze_scraper.editorial_decisions import (
    APPROVED_EDITORIAL_DECISIONS,
    PROTECTED_PHASE317_MATCH_KEYS,
)

PROPOSALS_DIR = Path(__file__).resolve().parents[2] / "supabase" / "proposals"


def _strip_sql_comments(sql: str) -> str:
    return "\n".join(line for line in sql.splitlines() if not line.lstrip().startswith("--"))


class TestPhase318SqlAndIntegrationAudit(unittest.TestCase):
    def test_v2_hardening_proposal_is_additive_transactional_and_safe(self) -> None:
        sql = (PROPOSALS_DIR / "20261217000001_admin_governance_v2_hardening_proposed.sql").read_text(
            encoding="utf-8"
        )
        body = _strip_sql_comments(sql).lower()
        self.assertIn("PROPOSITION LOCALE — NON APPLIQUÉE", sql)
        self.assertIn("begin;", body)
        self.assertIn("commit;", body)
        self.assertIn("trg_admin_club_alias_history_immutable", body)
        self.assertIn("chk_alias_deactivation_traceable", body)
        self.assertIn("chk_alias_normalized_canonical", body)
        self.assertIn("chk_editorial_no_standings_auto_validate", body)
        self.assertIn("chk_editorial_action_validation_consistency", body)
        self.assertIn("get_admin_governance_counts", body)
        self.assertIn("revoke all on function public.is_onze_admin() from public, anon;", body)
        self.assertIn("revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;", body)
        self.assertIn("revoke all on table public.%i from public, anon, authenticated", body)
        self.assertIn("grant select on table public.%i to authenticated", body)
        self.assertNotIn("user_metadata", body)
        self.assertNotIn("security definer", body)
        self.assertNotIn("sync-ligue1", body)
        self.assertNotIn("ingest_staging_", body)

    def test_rollback_proposal_only_touches_admin_governance_objects(self) -> None:
        sql = (PROPOSALS_DIR / "20261217000000_admin_governance_rollback.sql").read_text(
            encoding="utf-8"
        )
        body = _strip_sql_comments(sql).lower()
        self.assertIn("begin;", body)
        self.assertIn("commit;", body)
        for tbl in (
            "admin_audit_logs",
            "admin_editorial_decisions",
            "admin_anomaly_proposals",
            "admin_club_alias_history",
            "admin_club_aliases",
            "admin_club_identities",
        ):
            self.assertIn(f"drop table if exists public.{tbl};", body)
        self.assertNotIn("ingest_", body)
        self.assertNotIn("sync-ligue1", body)
        self.assertNotIn("cascade", body)

    def test_post_verify_script_is_strictly_read_only(self) -> None:
        sql = (PROPOSALS_DIR / "20261217000000_admin_governance_post_verify.sql").read_text(
            encoding="utf-8"
        )
        body = _strip_sql_comments(sql).lower()
        for keyword in ("insert ", "update ", "delete ", "alter ", "drop ", "create ", "grant ", "revoke "):
            self.assertNotIn(keyword, body)
        self.assertIn("match:2026-2027:j2:asec-mimosas-vs-stella-club", body)
        self.assertIn("match:2026-2027:j5:sol-fc-vs-es-agboville", body)
        self.assertIn("active_matches_count", body)

    def test_rpc_alias_row_contract_and_phase318_readonly_scenarios(self) -> None:
        # Verify exact columns returned by public.get_approved_club_aliases() parse cleanly
        rpc_rows = [
            {
                "normalized_alias": "stars olympic football club dabobo",
                "raw_alias": "Stars Olympic Football Club d'Abobo",
                "canonical_slug": "sol-fc",
                "official_name": "SOL FC",
                "short_name": "SOL FC",
                "provenance": "afad",
                "decided_at": "2026-12-17T04:00:00Z",
            }
        ]
        rules = _parse_alias_payload_rows(rpc_rows)
        self.assertEqual(len(rules), 1)
        self.assertEqual(rules[0].canonical_slug, "sol-fc")
        self.assertEqual(rules[0].status, "approved")

        # Simulate pending proposal without mutating baseline or J2/J5
        reg = build_runtime_alias_registry(pending_keys=["Stars Olympic Football Club Dabobo"])
        suggestion = suggest_probable_club_alias("Stars Olympic Football Club Dabobo", registry=reg)
        self.assertIsNotNone(suggestion)
        assert suggestion is not None
        self.assertEqual(suggestion["candidate_slug"], "sol-fc")

        # Confirm collision detection blocks reassigning SOL FC alias to ASEC Mimosas
        clean_reg = DynamicAliasRegistry()
        with self.assertRaises(AliasCollisionError):
            clean_reg.apply_rule(
                AliasRule(
                    raw_alias="SOL FC",
                    normalized_alias="sol fc",
                    canonical_slug="asec-mimosas",
                    status="approved",
                )
            )

        # Confirm J2 decision preserved (0-0, finished, validated) and J5 excluded from editorial decisions
        j2_key = "match:2026-2027:j2:asec-mimosas-vs-stella-club"
        j5_key = "match:2026-2027:j5:sol-fc-vs-es-agboville"
        self.assertIn(j2_key, PROTECTED_PHASE317_MATCH_KEYS)
        self.assertIn(j5_key, PROTECTED_PHASE317_MATCH_KEYS)

        j2_decs = [d for d in APPROVED_EDITORIAL_DECISIONS if d.dedupe_key == j2_key]
        self.assertEqual(len(j2_decs), 2)
        self.assertEqual(j2_decs[0].retained_values.get("home_score"), 0)
        self.assertEqual(j2_decs[0].retained_values.get("away_score"), 0)
        self.assertTrue(j2_decs[0].set_validated)

        j5_decs = [d for d in APPROVED_EDITORIAL_DECISIONS if d.dedupe_key == j5_key]
        self.assertEqual(len(j5_decs), 0)

        # Confirm exactly 9 anomaly categories exist
        self.assertEqual(len(ANOMALY_TYPES), 9)


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
