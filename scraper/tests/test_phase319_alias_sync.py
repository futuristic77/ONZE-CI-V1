"""Phase 3.19 tests: dynamic alias propagation into collectors, alias warning reporting, and seed SQL guardrails."""

from __future__ import annotations

import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from onze_scraper.canonical import (
    AliasRule,
    active_alias_registry,
    build_runtime_alias_registry,
    get_active_alias_registry,
    normalize_club_name,
    strip_accents_and_punct,
)
from onze_scraper import pipeline as pipeline_mod
from onze_scraper.contracts import CollectionBundle
from onze_scraper.reconciliation import ReconciliationReport
from onze_scraper.storage.supabase_staging import PersistResult


class TestPhase319AliasSync(unittest.TestCase):
    def test_active_alias_registry_propagates_approved_only_and_cleans_up(self) -> None:
        self.assertIsNone(get_active_alias_registry())

        approved_rule = AliasRule(
            raw_alias="AS Plateau Test Officiel",
            normalized_alias=strip_accents_and_punct("AS Plateau Test Officiel"),
            canonical_slug="afad-plateau",
            provenance="admin_test",
            status="approved",
        )
        proposed_rule = AliasRule(
            raw_alias="Club Propose Non Valide",
            normalized_alias=strip_accents_and_punct("Club Propose Non Valide"),
            canonical_slug="sol-fc",
            provenance="afad",
            status="proposed",
        )
        reg = build_runtime_alias_registry([approved_rule, proposed_rule])

        with active_alias_registry(reg):
            self.assertIs(get_active_alias_registry(), reg)
            slug, name = normalize_club_name("AS Plateau Test Officiel")
            self.assertEqual(slug, "afad-plateau")
            self.assertEqual(name, "AFAD Plateau")

            # Proposed alias MUST NOT auto-promote to sol-fc.
            prop_slug, _ = normalize_club_name("Club Propose Non Valide")
            self.assertNotEqual(prop_slug, "sol-fc")

        # Scoped context must cleanly restore None on exit.
        self.assertIsNone(get_active_alias_registry())
        after_slug, _ = normalize_club_name("AS Plateau Test Officiel")
        self.assertNotEqual(after_slug, "afad-plateau")

    def test_pipeline_reports_alias_load_warning_instead_of_swallowing_error(self) -> None:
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
            run_id="run-319-test",
            run_status="completed",
            run_status_confirmed=True,
        )

        with tempfile.TemporaryDirectory() as tmp:
            stdout_chunks: list[str] = []
            with (
                patch.object(pipeline_mod, "build_default_providers", return_value=[]),
                patch.object(pipeline_mod.Ligue1IngestionPipeline, "run", return_value=(fake_report, fake_persist)),
                patch.dict(
                    os.environ,
                    {
                        "ONZE_APPROVED_ALIASES_URL": "https://127.0.0.1:9999/api/internal/approved-aliases",
                    },
                    clear=False,
                ),
                patch("builtins.print", side_effect=lambda *args, **kwargs: stdout_chunks.append(" ".join(str(a) for a in args))),
                patch("onze_scraper.canonical.load_approved_aliases_from_server", side_effect=RuntimeError("boom")),
            ):
                rc = pipeline_mod.main(["--dry-run", "--season", "2026-2027", "--dry-run-dir", tmp])

            self.assertEqual(rc, 0)
            summary = json.loads("\n".join(stdout_chunks))
            self.assertEqual(summary["dynamic_aliases_loaded"], 0)
            self.assertIsNotNone(summary["alias_load_warning"])
            self.assertIn("RuntimeError", summary["alias_load_warning"])

    def test_seed_sql_proposal_is_additive_non_applied_and_keeps_sol_alias_proposed(self) -> None:
        seed_path = Path("supabase/proposals/20261217000002_admin_governance_seed_clubs_proposed.sql")
        self.assertTrue(seed_path.exists())
        text = seed_path.read_text(encoding="utf-8")
        low = text.lower()
        self.assertIn("proposition locale — non appliquée", low)
        self.assertIn("on conflict (canonical_slug) do nothing", low)
        self.assertIn("stars olympic football club dabobo", low)
        self.assertIn("'proposed'", low)
        self.assertNotIn("nbstkcvovldxjqddvrvn", low)
        self.assertNotIn("drop table", low)
        self.assertNotIn("truncate ", low)
        self.assertNotIn("sync-ligue1", low)


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
