"""
Stdlib-only PostgREST & Auth staging verifier for Vercel / v0 / AI Studio containers
(requires NO pip, NO psycopg, and NO psql).

SAFETY RULES:
- Uses ONLY `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_SERVICE_ROLE_KEY`, and
  `STAGING_SUPABASE_PUBLISHABLE_KEY`. NEVER falls back to production secrets.
- Enforces `verify_staging_rest_isolation()` before any outbound HTTP call.
- Never prints secrets, tokens, or full keys.
"""

from __future__ import annotations

import argparse
import json
import os
import urllib.error
import urllib.parse
import urllib.request
import uuid
from typing import Any

from onze_scraper.canonical import compute_payload_hash, make_standing_dedupe_key
from onze_scraper.contracts import CollectionBundle, ErrorLogRecord, RawSnapshot, StandingRecord
from onze_scraper.env_loader import load_server_env
from onze_scraper.reconciliation import reconcile_bundles
from onze_scraper.run_staging_postgres_validation import verify_staging_rest_isolation
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage


def _build_smoke_report(season: str, points: int) -> Any:
    b1 = CollectionBundle(source="10namic", season=season)
    b1.snapshots.append(
        RawSnapshot(
            source="10namic",
            url="https://10namic.ci/competitions/ligue-1",
            season=season,
            content_hash=f"smoke-ten-{points}",
            http_status=200,
            raw_html="<html>smoke-10namic</html>",
        )
    )
    b1.standings.append(
        StandingRecord(
            source="10namic",
            url="https://10namic.ci/competitions/ligue-1",
            season=season,
            club_slug="isca",
            club_name="ISCA",
            dedupe_key=make_standing_dedupe_key(season, "isca"),
            payload_hash=compute_payload_hash({"points": points, "rank": 2}),
            rank=2,
            played=9,
            points=points,
            raw_snapshot_hash=f"smoke-ten-{points}",
        )
    )
    b1.errors.append(
        ErrorLogRecord(
            source="10namic",
            url="https://10namic.ci/competitions/ligue-1",
            stage="parse",
            error_type="StagingSmokeCheck",
            error_message="Diagnostic staging smoke error log",
        )
    )

    b2 = CollectionBundle(source="afad", season=season)
    b2.snapshots.append(
        RawSnapshot(
            source="afad",
            url="https://afad.ci/",
            season=season,
            content_hash="smoke-afad",
            http_status=200,
            raw_html="<html>smoke-afad</html>",
        )
    )
    b2.standings.append(
        StandingRecord(
            source="afad",
            url="https://afad.ci/",
            season=season,
            club_slug="isca",
            club_name="ISCA",
            dedupe_key=make_standing_dedupe_key(season, "isca"),
            payload_hash=compute_payload_hash({"points": 14, "rank": 3}),
            rank=3,
            played=9,
            points=14,
            raw_snapshot_hash="smoke-afad",
        )
    )
    return reconcile_bundles([b1, b2])


def _check_rpc_blocked_for_anon(storage: SupabasePostgRESTStorage, publishable_key: str) -> dict[str, Any]:
    results: dict[str, Any] = {}
    for rpc_name, payload in (
        ("ingest_stage_record", {"p_table_name": "ingest_staging_clubs", "p_record": {}}),
        (
            "can_promote_staging_record",
            {
                "p_entity_type": "club",
                "p_dedupe_key": "club:2025-2026:afad-plateau",
                "p_season": "2025-2026",
                "p_validation_status": "validated",
            },
        ),
    ):
        try:
            storage._request("POST", f"rpc/{rpc_name}", payload=payload, api_key_override=publishable_key)
            results[rpc_name] = {"blocked_for_anon": False, "status": 200}
        except urllib.error.HTTPError as exc:
            results[rpc_name] = {"blocked_for_anon": exc.code in {401, 403}, "status": exc.code}
        except Exception as exc:
            results[rpc_name] = {"blocked_for_anon": False, "status": None, "error": type(exc).__name__}
    return results


def _check_staging_auth_endpoint(
    staging_url: str,
    publishable_key: str,
    service_role_key: str,
    *,
    admin_jwt: str = "",
    nonadmin_jwt: str = "",
) -> dict[str, Any]:
    base = staging_url.rstrip("/")
    out: dict[str, Any] = {"unauthenticated_status": None, "invalid_jwt_status": None}

    def _call_auth_user(api_key: str, bearer: str | None) -> tuple[int | None, dict[str, Any] | None]:
        headers = {"apikey": api_key}
        if bearer is not None:
            headers["Authorization"] = f"Bearer {bearer}"
        req = urllib.request.Request(f"{base}/auth/v1/user", headers=headers, method="GET")
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
                return resp.status, json.loads(raw) if raw else {}
        except urllib.error.HTTPError as exc:
            return exc.code, None

    out["unauthenticated_status"], _ = _call_auth_user(publishable_key, None)
    out["invalid_jwt_status"], _ = _call_auth_user(service_role_key, "invalid.jwt.token")

    if nonadmin_jwt:
        code, user = _call_auth_user(service_role_key, nonadmin_jwt)
        app_meta = (user or {}).get("app_metadata") or {}
        has_admin = app_meta.get("role") == "admin" or "admin" in (app_meta.get("roles") or [])
        out["nonadmin_check"] = {"http_status": code, "rejected_as_admin": not has_admin}

    if admin_jwt:
        code, user = _call_auth_user(service_role_key, admin_jwt)
        app_meta = (user or {}).get("app_metadata") or {}
        has_admin = app_meta.get("role") == "admin" or "admin" in (app_meta.get("roles") or [])
        out["admin_check"] = {"http_status": code, "app_metadata_admin_verified": code == 200 and has_admin}

    return out


def run_staging_rest_e2e(
    *,
    execute_writes: bool = False,
    env: dict[str, str] | os._Environ[str] | None = None,
) -> dict[str, Any]:
    if env is None:
        pre_st_url_set = bool((os.environ.get("STAGING_SUPABASE_URL") or "").strip())
        pre_st_svc_val = os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or ""
        pre_st_svc_set = bool(pre_st_svc_val.strip())
        pre_st_svc_len = len(pre_st_svc_val)
        pre_st_pub_set = bool((os.environ.get("STAGING_SUPABASE_PUBLISHABLE_KEY") or "").strip())
        pre_st_dsn_set = bool((os.environ.get("STAGING_PG_DSN") or "").strip())
        loaded_env_files = load_server_env(candidate_files=(".env.staging", ".env.server", ".env.local"))
        target_env: dict[str, str] | os._Environ[str] = os.environ
    else:
        pre_st_url_set = bool((env.get("STAGING_SUPABASE_URL") or "").strip())
        pre_st_svc_val = env.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or ""
        pre_st_svc_set = bool(pre_st_svc_val.strip())
        pre_st_svc_len = len(pre_st_svc_val)
        pre_st_pub_set = bool((env.get("STAGING_SUPABASE_PUBLISHABLE_KEY") or "").strip())
        pre_st_dsn_set = bool((env.get("STAGING_PG_DSN") or "").strip())
        loaded_env_files = []
        target_env = env

    st_url = (target_env.get("STAGING_SUPABASE_URL") or "").strip().rstrip("/")
    st_svc = (target_env.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    st_pub = (target_env.get("STAGING_SUPABASE_PUBLISHABLE_KEY") or "").strip()
    st_dsn = (target_env.get("STAGING_PG_DSN") or "").strip()
    env_preserved = (not pre_st_svc_set) or (len(target_env.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or "") == pre_st_svc_len)

    ok, iso_errors, iso_meta = verify_staging_rest_isolation(target_env)
    report: dict[str, Any] = {
        "env": {
            "loaded_env_files_count": len(loaded_env_files),
            "STAGING_SUPABASE_URL_configured": bool(st_url),
            "STAGING_SUPABASE_SERVICE_ROLE_KEY_configured": bool(st_svc),
            "STAGING_SUPABASE_PUBLISHABLE_KEY_configured": bool(st_pub),
            "STAGING_PG_DSN_configured": bool(st_dsn),
            "Python_environment_received": pre_st_url_set and pre_st_svc_set and pre_st_pub_set,
            "Python_pg_dsn_received": pre_st_dsn_set,
            "env_loader_preserved_injected_secrets": env_preserved,
        },
        "isolation": iso_meta,
        "isolation_errors": iso_errors,
        "connection_ok": False,
        "migration_applied": False,
        "tables": [],
        "rls_anon_tables": None,
        "rls_anon_rpcs": None,
        "promotion_gate_checks": None,
        "write_dedupe_version_check": None,
        "staging_auth_check": None,
        "production_untouched": True,
    }
    if not ok:
        return report

    storage = SupabasePostgRESTStorage(supabase_url=st_url, service_role_key=st_svc)
    table_checks = [storage.check_table_access(tbl) for tbl in storage.STAGING_TABLES]
    report["tables"] = table_checks
    report["migration_applied"] = all(item["accessible"] for item in table_checks)
    report["connection_ok"] = any(
        item["accessible"]
        or (item["error"] and "HTTP 404" in item["error"] and "PGRST205" in item["error"])
        for item in table_checks
    )

    if report["connection_ok"]:
        report["rls_anon_tables"] = storage.check_all_anon_rls_blocked(st_pub)
        report["rls_anon_rpcs"] = _check_rpc_blocked_for_anon(storage, st_pub)
        report["staging_auth_check"] = _check_staging_auth_endpoint(
            st_url,
            st_pub,
            st_svc,
            admin_jwt=(target_env.get("STAGING_ADMIN_TEST_JWT") or "").strip(),
            nonadmin_jwt=(target_env.get("STAGING_NONADMIN_TEST_JWT") or "").strip(),
        )

    if not report["migration_applied"]:
        return report

    # Verify can_promote_staging_record refuses pending/divergent/rejected/fake
    gate_results: dict[str, Any] = {}
    for status in ("pending", "divergent", "rejected"):
        gate_results[f"blocks_{status}"] = (
            storage._request(
                "POST",
                "rpc/can_promote_staging_record",
                payload={
                    "p_entity_type": "standing",
                    "p_dedupe_key": "standing:2025-2026:nonexistent",
                    "p_season": "2025-2026",
                    "p_validation_status": status,
                },
            )
            is False
        )
    gate_results["blocks_fake_validated_key"] = (
        storage._request(
            "POST",
            "rpc/can_promote_staging_record",
            payload={
                "p_entity_type": "standing",
                "p_dedupe_key": "standing:2025-2026:nonexistent",
                "p_season": "2025-2026",
                "p_validation_status": "validated",
            },
        )
        is False
    )
    report["promotion_gate_checks"] = gate_results

    if execute_writes:
        smoke_season = f"staging-smoke-{uuid.uuid4().hex[:8]}"
        res_write = storage.persist_report(_build_smoke_report(smoke_season, points=16), smoke_season)
        res_dedupe = storage.persist_report(_build_smoke_report(smoke_season, points=16), smoke_season)
        res_version = storage.persist_report(_build_smoke_report(smoke_season, points=19), smoke_season)

        q = urllib.parse.urlencode(
            {
                "select": "id,is_current,previous_version_id,payload_hash",
                "source": "eq.10namic",
                "season": f"eq.{smoke_season}",
                "dedupe_key": f"eq.{make_standing_dedupe_key(smoke_season, 'isca')}",
            }
        )
        versions = storage._request("GET", f"ingest_staging_standings?{q}") or []
        current_rows = [r for r in versions if r.get("is_current") is True]

        report["write_dedupe_version_check"] = {
            "smoke_season": smoke_season,
            "pass1_saved": res_write.staging_records_saved,
            "pass1_errors": len(res_write.storage_errors),
            "pass2_dedupe_skipped": res_dedupe.staging_records_unchanged_skipped,
            "pass2_saved": res_dedupe.staging_records_saved,
            "pass3_versioned": res_version.staging_records_versioned,
            "total_versions_in_db": len(versions),
            "current_versions_count": len(current_rows),
            "version_chain_linked": len(versions) == 2 and any(r.get("previous_version_id") for r in current_rows),
        }

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Stdlib PostgREST & Auth validation on isolated staging")
    parser.add_argument(
        "--write",
        action="store_true",
        help="Execute write, deduplication, and version rotation checks under staging-smoke-* season",
    )
    args = parser.parse_args(argv)
    report = run_staging_rest_e2e(execute_writes=args.write)
    print(json.dumps(report, indent=2, ensure_ascii=False))
    ok = (
        report["isolation"].get("staging_distinct_from_production") is True
        and report["connection_ok"] is True
        and report["migration_applied"] is True
    )
    return 0 if ok else 1


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
