"""Phase 3.20 tests: atomic governance RPC SQL guardrails and alias-file resilience."""

from __future__ import annotations

import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from onze_scraper import pipeline as pipeline_mod
from onze_scraper.canonical import (
    AliasCollisionError,
    AliasRule,
    build_runtime_alias_registry,
    strip_accents_and_punct,
)
from onze_scraper.contracts import CollectionBundle
from onze_scraper.reconciliation import ReconciliationReport
from onze_scraper.storage.supabase_staging import PersistResult


PROPOSED_RPC_SQL = Path("supabase/proposals/20261217000003_admin_governance_atomic_rpcs_proposed.sql")
ROLLBACK_RPC_SQL = Path("supabase/proposals/20261217000003_admin_governance_atomic_rpcs_rollback.sql")


class TestPhase320RpcAndAliasResilience(unittest.TestCase):
    def test_atomic_rpc_sql_proposal_security_and_invariants(self) -> None:
        self.assertTrue(PROPOSED_RPC_SQL.exists(), "Missing atomic RPC SQL proposal")
        text = PROPOSED_RPC_SQL.read_text(encoding="utf-8")
        low = text.lower()

        # Non-applied local proposal marker and transactional boundaries.
        self.assertIn("proposition locale — non appliquée", low)
        self.assertIn("begin;", low)
        self.assertIn("commit;", low)

        expected_rpcs = [
            "admin_rpc_upsert_club_alias",
            "admin_rpc_delete_draft_alias",
            "admin_rpc_review_anomaly",
            "admin_rpc_record_match_arbitration",
            "admin_rpc_upsert_anomalies",
        ]
        for rpc in expected_rpcs:
            self.assertIn(f"create or replace function public.{rpc}(p_payload jsonb)", low)
            self.assertIn(
                f"revoke all on function public.{rpc}(jsonb) from public, anon, authenticated;",
                low,
            )
            self.assertIn(
                f"grant execute on function public.{rpc}(jsonb) to service_role;",
                low,
            )

        # Strict security invoker & search_path hardening (on non-comment SQL lines); zero security definer.
        sql_body = "\n".join(line for line in low.splitlines() if not line.lstrip().startswith("--"))
        self.assertEqual(sql_body.count("security invoker"), len(expected_rpcs))
        self.assertEqual(sql_body.count("set search_path = public"), len(expected_rpcs))
        self.assertNotIn("security definer", sql_body)

        # J2 and J5 locks enforced in SQL.
        self.assertIn("match:2026-2027:j2:asec-mimosas-vs-stella-club", low)
        self.assertIn("match:2026-2027:j5:sol-fc-vs-es-agboville", low)
        self.assertIn("protected_phase317_match", low)
        self.assertIn("standings_auto_validate_forbidden", low)

        # Zero destructive or out-of-scope statements.
        self.assertNotIn("nbstkcvovldxjqddvrvn", low)
        self.assertNotIn("sync-ligue1", low)
        self.assertNotIn("drop table", low)
        self.assertNotIn("truncate ", low)

    def test_atomic_rpc_rollback_sql_drops_only_five_rpcs(self) -> None:
        self.assertTrue(ROLLBACK_RPC_SQL.exists(), "Missing atomic RPC rollback SQL")
        text = ROLLBACK_RPC_SQL.read_text(encoding="utf-8")
        low = text.lower()
        self.assertIn("proposition locale — non appliquée", low)
        self.assertIn("begin;", low)
        self.assertIn("commit;", low)
        for rpc in [
            "admin_rpc_upsert_club_alias",
            "admin_rpc_delete_draft_alias",
            "admin_rpc_review_anomaly",
            "admin_rpc_record_match_arbitration",
            "admin_rpc_upsert_anomalies",
        ]:
            self.assertIn(f"drop function if exists public.{rpc}(jsonb);", low)
        self.assertNotIn("drop table", low)
        self.assertNotIn("truncate ", low)
        self.assertNotIn("delete from", low)

    def test_pipeline_handles_missing_and_corrupt_alias_files_gracefully(self) -> None:
        fake_report = ReconciliationReport(
            bundles=[CollectionBundle(source="10namic", season="2026-2027")],
            discrepancies=[],
            duplicates_collapsed=0,
            rejected_count=0,
            divergent_count=0,
            pending_review_count=0,
            validated_count=0,
        )
        fake_persist = PersistResult(
            run_id="run-320-test",
            run_status="completed",
            run_status_confirmed=True,
        )

        with tempfile.TemporaryDirectory() as tmp:
            # Case 1: missing alias file.
            missing_file = Path(tmp) / "does-not-exist.json"
            stdout_chunks: list[str] = []
            with (
                patch.object(pipeline_mod, "build_default_providers", return_value=[]),
                patch.object(pipeline_mod.Ligue1IngestionPipeline, "run", return_value=(fake_report, fake_persist)),
                patch("builtins.print", side_effect=lambda *args, **kwargs: stdout_chunks.append(" ".join(str(a) for a in args))),
            ):
                rc = pipeline_mod.main(
                    ["--dry-run", "--season", "2026-2027", "--dry-run-dir", tmp, "--alias-file", str(missing_file)]
                )
            self.assertEqual(rc, 0)
            summary_missing = json.loads("\n".join(stdout_chunks))
            self.assertEqual(summary_missing["dynamic_aliases_loaded"], 0)
            self.assertIsNotNone(summary_missing["alias_load_warning"])
            self.assertIn("not found", summary_missing["alias_load_warning"].lower())

            # Case 2: corrupt JSON alias file.
            corrupt_file = Path(tmp) / "corrupt-aliases.json"
            corrupt_file.write_text("{invalid-json", encoding="utf-8")
            stdout_chunks = []
            with (
                patch.object(pipeline_mod, "build_default_providers", return_value=[]),
                patch.object(pipeline_mod.Ligue1IngestionPipeline, "run", return_value=(fake_report, fake_persist)),
                patch("builtins.print", side_effect=lambda *args, **kwargs: stdout_chunks.append(" ".join(str(a) for a in args))),
            ):
                rc = pipeline_mod.main(
                    ["--dry-run", "--season", "2026-2027", "--dry-run-dir", tmp, "--alias-file", str(corrupt_file)]
                )
            self.assertEqual(rc, 0)
            summary_corrupt = json.loads("\n".join(stdout_chunks))
            self.assertEqual(summary_corrupt["dynamic_aliases_loaded"], 0)
            self.assertIsNotNone(summary_corrupt["alias_load_warning"])
            self.assertIn("failed to load alias file", summary_corrupt["alias_load_warning"].lower())

    def test_proposed_sol_alias_stays_excluded_and_collisions_raise(self) -> None:
        norm = strip_accents_and_punct("Stars Olympic Football Club d'Abobo")
        self.assertEqual(norm, "stars olympic football club dabobo")

        proposed_non_baseline = "Club Test Propose Inedit"
        proposed_only = build_runtime_alias_registry([
            AliasRule(
                raw_alias=proposed_non_baseline,
                normalized_alias=strip_accents_and_punct(proposed_non_baseline),
                canonical_slug="sol-fc",
                provenance="afad",
                status="proposed",
            )
        ])
        resolution = proposed_only.resolve(proposed_non_baseline)
        self.assertFalse(resolution.matched)
        self.assertNotEqual(resolution.canonical_slug, "sol-fc")

        # Colliding approved aliases pointing to two distinct clubs MUST raise AliasCollisionError.
        with self.assertRaises(AliasCollisionError):
            build_runtime_alias_registry([
                AliasRule(
                    raw_alias="Alias Test Collision",
                    normalized_alias=strip_accents_and_punct("Alias Test Collision"),
                    canonical_slug="sol-fc",
                    provenance="afad",
                    status="approved",
                ),
                AliasRule(
                    raw_alias="Alias Test Collision",
                    normalized_alias=strip_accents_and_punct("Alias Test Collision"),
                    canonical_slug="asec-mimosas",
                    provenance="10namic",
                    status="approved",
                ),
            ])


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
