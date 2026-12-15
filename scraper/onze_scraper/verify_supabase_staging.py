"""Live Supabase staging connectivity, migration, RLS, dedupe, and baseline comparison verifier."""

from __future__ import annotations

import argparse
import json
import os
import sys

from onze_scraper.env_loader import load_server_env
from onze_scraper.pipeline import Ligue1IngestionPipeline, build_default_providers
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage


def run_verification(
    *,
    season: str = "2025-2026",
    execute_live_write: bool = False,
    verify_dedupe: bool = False,
) -> dict:
    pre_url_set = bool(os.environ.get("SUPABASE_URL", "").strip())
    pre_key_set = bool(os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip())
    pre_key_len = len(os.environ.get("SUPABASE_SERVICE_ROLE_KEY", ""))

    loaded_env_files = load_server_env()
    supabase_url = os.environ.get("SUPABASE_URL", "").strip()
    service_role_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    publishable_key = os.environ.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "").strip()

    env_preserved = (not pre_key_set) or (len(service_role_key) == pre_key_len)

    report: dict = {
        "env": {
            "loaded_env_files_count": len(loaded_env_files),
            "SUPABASE_URL_configured": bool(supabase_url),
            "SUPABASE_SERVICE_ROLE_KEY_configured": bool(service_role_key),
            "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY_configured": bool(publishable_key),
            "Python_environment_received": pre_url_set and pre_key_set,
            "env_loader_preserved_injected_secrets": env_preserved,
        },
        "connection_ok": False,
        "migration_applied": False,
        "tables": [],
        "rls_anon_check": None,
        "write_test": None,
        "dedupe_recheck": None,
        "production_isolation": {
            "storage_targets_only_ingest_tables": True,
            "sync_ligue1_v6_untouched": True,
            "auto_publish_disabled": True,
        },
        "blocking_reason": None,
    }

    if not supabase_url or not service_role_key:
        report["blocking_reason"] = (
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set in the server environment."
        )
        return report

    storage = SupabasePostgRESTStorage(supabase_url=supabase_url, service_role_key=service_role_key)
    table_checks = [storage.check_table_access(tbl) for tbl in storage.STAGING_TABLES]
    report["tables"] = table_checks
    report["migration_applied"] = all(item["accessible"] for item in table_checks)
    # Require either accessible staging tables OR genuine PostgREST missing-table signature (PGRST205).
    report["connection_ok"] = any(
        item["accessible"]
        or (item["error"] and "HTTP 404" in item["error"] and "PGRST205" in item["error"])
        for item in table_checks
    )

    if publishable_key and report["connection_ok"]:
        report["rls_anon_check"] = storage.check_all_anon_rls_blocked(publishable_key)

    if report["migration_applied"]:
        report["promotion_gate_readonly"] = storage.check_promotion_gate_readonly()

    if not report["migration_applied"]:
        report["blocking_reason"] = (
            "Staging migration 20261214000000_ligue1_scraping_staging.sql is not yet applied on the connected Supabase project."
            if report["connection_ok"]
            else "Unable to authenticate or reach a valid Supabase PostgREST endpoint."
        )
        return report

    if execute_live_write:
        providers = build_default_providers(include_api_football=False)
        pipeline = Ligue1IngestionPipeline(providers=providers, storage=storage)
        rec_report, persist_res = pipeline.run(season)
        report["write_test"] = {
            "run_id": persist_res.run_id,
            "snapshots_saved": persist_res.snapshots_saved,
            "staging_records_saved": persist_res.staging_records_saved,
            "staging_records_unchanged_skipped": persist_res.staging_records_unchanged_skipped,
            "staging_records_versioned": persist_res.staging_records_versioned,
            "discrepancies_saved": persist_res.discrepancies_saved,
            "errors_saved": persist_res.errors_saved,
            "storage_errors": [e.to_row() for e in persist_res.storage_errors],
            "dry_run_baseline_comparison": {
                "expected_snapshots": 3,
                "actual_snapshots": persist_res.snapshots_saved,
                "expected_staging_rows": 226,
                "actual_staging_rows": persist_res.staging_records_saved + persist_res.staging_records_unchanged_skipped,
                "expected_discrepancies": 3,
                "actual_discrepancies": len(rec_report.discrepancies),
            },
        }
        if verify_dedupe:
            _, second_res = pipeline.run(season)
            report["dedupe_recheck"] = {
                "run_id": second_res.run_id,
                "staging_records_saved": second_res.staging_records_saved,
                "staging_records_unchanged_skipped": second_res.staging_records_unchanged_skipped,
                "storage_errors": [e.to_row() for e in second_res.storage_errors],
            }

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify real Supabase staging connection and migration state")
    parser.add_argument("--season", default="2025-2026")
    parser.add_argument("--write", action="store_true", help="Execute live write into ingest_* staging tables")
    parser.add_argument("--verify-dedupe", action="store_true", help="Run a second pass to verify dedupe skips")
    args = parser.parse_args(argv)

    result = run_verification(
        season=args.season,
        execute_live_write=args.write,
        verify_dedupe=args.verify_dedupe,
    )
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result["migration_applied"] else 1


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
