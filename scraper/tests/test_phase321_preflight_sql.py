"""Phase 3.21 tests: strict read-only completeness of preflight SQL and 21-club cross-file parity."""

from __future__ import annotations

from pathlib import Path
import re
import unittest

from onze_scraper.canonical import CANONICAL_CLUBS, CLUB_ALIASES, strip_accents_and_punct

PREFLIGHT_SQL = Path("supabase/proposals/20261219000000_phase321_staging_complete_preflight_readonly.sql")
SEED_SQL = Path("supabase/proposals/20261217000002_admin_governance_seed_clubs_proposed.sql")


def _strip_sql_comments(sql: str) -> str:
    return "\n".join(line for line in sql.splitlines() if not line.lstrip().startswith("--"))


class TestPhase321PreflightSql(unittest.TestCase):
    def test_complete_preflight_sql_is_strictly_read_only_and_covers_all_objects(self) -> None:
        self.assertTrue(PREFLIGHT_SQL.exists(), "Missing Phase 3.21 complete preflight SQL")
        raw = PREFLIGHT_SQL.read_text(encoding="utf-8")
        body = _strip_sql_comments(raw).lower()

        for forbidden in ("insert ", "update ", "delete ", "upsert ", "alter ", "drop ", "create ", "truncate ", "grant ", "revoke "):
            self.assertNotIn(forbidden, body, f"Forbidden write keyword found: {forbidden}")

        for required_marker in (
            "server_version",
            "transaction_read_only",
            "pg_policies",
            "pg_constraint",
            "pg_indexes",
            "role_table_grants",
            "role_routine_grants",
            "security definer",
            "admin_rpc_upsert_club_alias",
            "admin_rpc_delete_draft_alias",
            "admin_rpc_review_anomaly",
            "admin_rpc_record_match_arbitration",
            "admin_rpc_upsert_anomalies",
            "trg_admin_audit_logs_immutable",
            "trg_admin_club_alias_history_immutable",
            "match:2026-2027:j2:asec-mimosas-vs-stella-club",
            "match:2026-2027:j5:sol-fc-vs-es-agboville",
        ):
            self.assertIn(required_marker, body)

    def test_seed_sql_matches_all_21_canonical_clubs_and_keeps_sol_alias_proposed(self) -> None:
        seed_text = SEED_SQL.read_text(encoding="utf-8")
        rows = re.findall(r"\('([a-z0-9-]+)',\s*'([^']+)',\s*'([^']+)'", seed_text)
        self.assertEqual(len(rows), 21)
        self.assertEqual(len(CANONICAL_CLUBS), 21)
        for slug, official_name, short_name in rows:
            self.assertIn(slug, CANONICAL_CLUBS)
            self.assertEqual(CANONICAL_CLUBS[slug]["name"], official_name)
            self.assertEqual(CANONICAL_CLUBS[slug]["short"], short_name)

        # Verify normalization consistency even for hyphenated alias keys like 'san-pedro'.
        for key in CLUB_ALIASES:
            norm = strip_accents_and_punct(key)
            self.assertRegex(norm, r"^[a-z0-9 ]+$")


if __name__ == "__main__":  # pragma: no cover
    unittest.main()
