"""Phase 3.21 SQL contract, SOL FC scraper normalization parity, and protected-perimeter checks."""

from __future__ import annotations

from pathlib import Path
import unittest

from onze_scraper.canonical import (
    AliasRule,
    build_runtime_alias_registry,
    normalize_club_name,
    strip_accents_and_punct,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


class TestPhase321SqlAndScraperContract(unittest.TestCase):
    def test_sql_proposal_includes_reject_source_outcome_viewer_club_history_and_atomic_rpcs(self) -> None:
        sql_path = REPO_ROOT / "supabase" / "proposals" / "20261217000000_admin_governance_autonome_proposed.sql"
        sql = sql_path.read_text(encoding="utf-8")
        non_comment_sql = "\n".join(
            line for line in sql.splitlines() if not line.lstrip().startswith("--")
        )

        # reject_source + all TS MatchArbitrationAction values
        for action in ("accept_source", "reject_source", "reject_proposal", "keep_pending", "correct_score"):
            self.assertIn(f"'{action}'", sql)

        # outcome column on admin_audit_logs
        self.assertIn("outcome text not null default 'success'", sql.lower())
        self.assertIn("('success', 'blocked')", sql)

        # viewer helper + non-duplicate club history view + immutable alias history trigger
        self.assertIn("public.is_onze_viewer()", sql)
        self.assertIn("public.admin_club_history_view", sql)
        self.assertIn("trg_admin_club_alias_history_immutable", sql)

        # Atomic PostgreSQL RPCs & J2/J5 locks
        for rpc in (
            "public.get_approved_club_aliases()",
            "public.admin_record_audit_log(",
            "public.admin_upsert_club_with_audit(",
            "public.admin_apply_alias_decision(",
            "public.admin_arbitrate_match_with_version(",
            "public.admin_review_anomaly_with_audit(",
        ):
            self.assertIn(rpc, sql)
        self.assertIn("match:2026-2027:j2:asec-mimosas-vs-stella-club", sql)
        self.assertIn("match:2026-2027:j5:sol-fc-vs-es-agboville", sql)

        # Strict safety: no DROP/TRUNCATE, no user_metadata, no sync-ligue1
        self.assertNotIn("drop table", non_comment_sql.lower())
        self.assertNotIn("truncate ", non_comment_sql.lower())
        self.assertNotIn("user_metadata", non_comment_sql)
        self.assertNotIn("sync-ligue1", non_comment_sql)

    def test_sol_fc_normalization_preserved_with_approved_alias_rules(self) -> None:
        reg = build_runtime_alias_registry(
            dynamic_rules=(
                AliasRule(
                    raw_alias="Stars Olympic Football Club d'Abobo",
                    normalized_alias="stars olympic football club dabobo",
                    canonical_slug="sol-fc",
                    provenance="supabase_rpc",
                    status="approved",
                ),
            )
        )
        for variant in (
            "stars olympic football club dabobo",
            "Stars Olympic Football Club d'Abobo",
            "Stars Olympic Football Club d’Abobo",
            "Stars Olympic Football Club d-Abobo",
        ):
            slug, canonical_name = normalize_club_name(variant, registry=reg)
            self.assertEqual(slug, "sol-fc", f"Unexpected slug for {variant}")
            self.assertEqual(canonical_name, "SOL FC")
        self.assertEqual(
            strip_accents_and_punct("Stars Olympic Football Club d'Abobo"),
            "stars olympic football club dabobo",
        )


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
