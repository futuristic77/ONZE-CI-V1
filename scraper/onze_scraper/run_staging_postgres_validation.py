"""
Isolated Staging PostgreSQL Runner for ONZE CI Phase 3.1.

STRICT SAFETY RULES:
- Refuses to execute unless `--confirm-isolated-staging` is provided.
- Refuses to execute if ANY staging credential matches production
  (`SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)
  or if `STAGING_PG_DSN` references the production Supabase project ref.
- Never prints DSNs, passwords, tokens, or API keys.
- Never modifies production tables or `"sync-ligue1"` V6.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.parse
from pathlib import Path
from typing import Any

from onze_scraper.env_loader import load_server_env
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage


import hashlib

SUPABASE_ROOT_2021_CA_SHA256 = "700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7"
_INSECURE_SSL_MODES = frozenset({"disable", "allow", "prefer", "no-verify"})


def extract_supabase_project_ref(supabase_url: str) -> str | None:
    if not supabase_url:
        return None
    parsed = urllib.parse.urlparse(supabase_url.strip())
    host = (parsed.hostname or "").lower()
    match = re.match(r"^([a-z0-9]{10,})\.supabase\.co$", host)
    return match.group(1) if match else None


def resolve_verified_supabase_ca(ca_path: str | Path | None = None) -> Path:
    root = Path(__file__).resolve().parents[2]
    target = Path(ca_path) if ca_path is not None else (root / "supabase" / "certs" / "prod-ca-2021.crt")
    if not target.exists():
        raise RuntimeError(f"Supabase Root CA certificate missing at {target}; refusing insecure PostgreSQL connection.")
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest != SUPABASE_ROOT_2021_CA_SHA256:
        raise RuntimeError(
            f"Supabase Root CA SHA-256 mismatch at {target} (expected {SUPABASE_ROOT_2021_CA_SHA256}, got {digest})."
        )
    return target


def build_pg_ssl_kwargs(dsn: str, *, ca_path: str | Path | None = None) -> dict[str, str]:
    parsed = _safe_parse_pg_dsn(dsn)
    host = parsed["host"]
    ssl_mode = parsed["ssl_mode"]
    if ssl_mode in _INSECURE_SSL_MODES:
        raise RuntimeError(f"Insecure PostgreSQL sslmode='{ssl_mode}' is refused; strict TLS verification is required.")
    if host.endswith(".supabase.com") or host.endswith(".supabase.co"):
        verified_ca = resolve_verified_supabase_ca(ca_path)
        return {"sslmode": "verify-full", "sslrootcert": str(verified_ca)}
    return {}


def _safe_parse_pg_dsn(dsn: str) -> dict[str, Any]:
    """Parse PostgreSQL URI safely without exposing secrets or failing on unencoded userinfo brackets."""
    raw = dsn.strip()
    if "://" not in raw:
        return {"scheme": "", "user": "", "host": "", "port": None, "db": "", "ssl_mode": None, "userinfo_brackets": False}
    scheme, rest = raw.split("://", 1)
    authority, _, path_and_q = rest.partition("/")
    path_only, _, query_str = path_and_q.partition("?")
    if "@" in authority:
        userinfo, _, hostport = authority.rpartition("@")
        user = userinfo.split(":", 1)[0]
        userinfo_brackets = "[" in userinfo or "]" in userinfo
    else:
        user = ""
        hostport = authority
        userinfo_brackets = False

    host = hostport
    port: int | None = None
    if hostport.startswith("[") and "]" in hostport:
        host = hostport[1 : hostport.index("]")]
        tail = hostport[hostport.index("]") + 1 :]
        if tail.startswith(":") and tail[1:].isdigit():
            port = int(tail[1:])
    elif ":" in hostport:
        h, p = hostport.rsplit(":", 1)
        host = h
        if p.isdigit():
            port = int(p)

    params = urllib.parse.parse_qs(query_str)
    ssl_mode_vals = params.get("sslmode")
    ssl_mode = ssl_mode_vals[-1].strip().lower() if ssl_mode_vals and ssl_mode_vals[-1].strip() else None

    return {
        "scheme": scheme.lower(),
        "user": user.lower(),
        "host": host.lower(),
        "port": port,
        "db": path_only.lstrip("/"),
        "ssl_mode": ssl_mode,
        "userinfo_brackets": userinfo_brackets,
    }


def verify_staging_isolation(env: dict[str, str] | os._Environ[str] = os.environ) -> tuple[bool, list[str], dict[str, Any]]:
    """
    Validate that staging PostgreSQL / Supabase credentials are configured and strictly
    distinct from production credentials. Returns `(ok, errors, safe_metadata)`.
    """
    errors: list[str] = []
    staging_dsn = (env.get("STAGING_PG_DSN") or "").strip()
    staging_url = (env.get("STAGING_SUPABASE_URL") or "").strip().rstrip("/")
    staging_svc_key = (env.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or "").strip()

    prod_urls = {
        u.strip().rstrip("/")
        for u in (env.get("SUPABASE_URL") or "", env.get("NEXT_PUBLIC_SUPABASE_URL") or "")
        if u and u.strip()
    }
    prod_svc_key = (env.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    prod_refs = {ref for ref in (extract_supabase_project_ref(u) for u in prod_urls) if ref}

    if not staging_dsn:
        errors.append("STAGING_PG_DSN is not configured.")
        return False, errors, {"staging_dsn_configured": False, "prod_refs_detected": len(prod_refs)}

    parsed_dsn = _safe_parse_pg_dsn(staging_dsn)
    dsn_host = parsed_dsn["host"]
    dsn_user = parsed_dsn["user"]
    dsn_db = parsed_dsn["db"]

    if parsed_dsn["scheme"] not in {"postgres", "postgresql"} or not dsn_host:
        errors.append("STAGING_PG_DSN must be a valid postgresql:// or postgres:// URI with hostname.")

    if parsed_dsn["userinfo_brackets"]:
        errors.append(
            "STAGING_PG_DSN contains unencoded '[' or ']' in credentials (remove brackets around password or URL-encode %5B/%5D)."
        )

    if parsed_dsn["ssl_mode"] in _INSECURE_SSL_MODES:
        errors.append(
            f"STAGING_PG_DSN requests insecure sslmode='{parsed_dsn['ssl_mode']}' — strict TLS verification is mandatory."
        )

    for prod_ref in prod_refs:
        if prod_ref in dsn_host or prod_ref in dsn_user:
            errors.append("STAGING_PG_DSN matches the production Supabase project reference — refused.")

    if staging_url and staging_url in prod_urls:
        errors.append("STAGING_SUPABASE_URL matches production SUPABASE_URL — refused.")

    if staging_svc_key and prod_svc_key and staging_svc_key == prod_svc_key:
        errors.append("STAGING_SUPABASE_SERVICE_ROLE_KEY matches production service role key — refused.")

    staging_ref = extract_supabase_project_ref(staging_url) if staging_url else None
    if staging_ref and staging_ref in prod_refs:
        errors.append("STAGING_SUPABASE_URL project ref matches production — refused.")

    if staging_ref and dsn_host:
        if dsn_host.endswith(".pooler.supabase.com") and not dsn_user.endswith(f".{staging_ref}"):
            errors.append(
                f"STAGING_PG_DSN pooler user does not match STAGING project ref '{staging_ref}' — refused."
            )
        elif dsn_host.endswith(".supabase.co") and f".{staging_ref}." not in dsn_host:
            errors.append(
                f"STAGING_PG_DSN direct host does not match STAGING project ref '{staging_ref}' — refused."
            )

    safe_meta = {
        "staging_dsn_configured": True,
        "staging_dsn_format_valid": not parsed_dsn["userinfo_brackets"] and parsed_dsn["scheme"] in {"postgres", "postgresql"} and bool(dsn_host),
        "staging_pg_host": dsn_host,
        "staging_pg_port": parsed_dsn["port"] or 5432,
        "staging_pg_db": dsn_db or "postgres",
        "staging_ref": staging_ref,
        "prod_refs_detected": len(prod_refs),
        "staging_supabase_url_configured": bool(staging_url),
        "staging_distinct_from_production": len(errors) == 0,
    }
    return len(errors) == 0, errors, safe_meta


def verify_staging_rest_isolation(
    env: dict[str, str] | os._Environ[str] = os.environ,
) -> tuple[bool, list[str], dict[str, Any]]:
    """
    Validate that STAGING_SUPABASE_URL, STAGING_SUPABASE_SERVICE_ROLE_KEY, and
    STAGING_SUPABASE_PUBLISHABLE_KEY are configured and strictly distinct from production.
    Never exposes secret values.
    """
    errors: list[str] = []
    st_url = (env.get("STAGING_SUPABASE_URL") or "").strip().rstrip("/")
    st_svc = (env.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    st_pub = (env.get("STAGING_SUPABASE_PUBLISHABLE_KEY") or "").strip()

    prod_urls = {
        u.strip().rstrip("/")
        for u in (env.get("SUPABASE_URL") or "", env.get("NEXT_PUBLIC_SUPABASE_URL") or "")
        if u and u.strip()
    }
    prod_svc = (env.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    prod_pub = (env.get("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY") or "").strip()
    prod_refs = {ref for ref in (extract_supabase_project_ref(u) for u in prod_urls) if ref}

    if not st_url:
        errors.append("STAGING_SUPABASE_URL is not configured.")
    if not st_svc:
        errors.append("STAGING_SUPABASE_SERVICE_ROLE_KEY is not configured.")
    if not st_pub:
        errors.append("STAGING_SUPABASE_PUBLISHABLE_KEY is not configured.")

    st_ref = extract_supabase_project_ref(st_url) if st_url else None
    if st_url and st_url in prod_urls:
        errors.append("STAGING_SUPABASE_URL matches production URL — refused.")
    if st_ref and st_ref in prod_refs:
        errors.append("STAGING_SUPABASE_URL project ref matches production — refused.")
    if st_svc and prod_svc and st_svc == prod_svc:
        errors.append("STAGING_SUPABASE_SERVICE_ROLE_KEY matches production key — refused.")
    if st_pub and prod_pub and st_pub == prod_pub:
        errors.append("STAGING_SUPABASE_PUBLISHABLE_KEY matches production key — refused.")

    safe_meta = {
        "staging_supabase_url_configured": bool(st_url),
        "staging_service_role_configured": bool(st_svc),
        "staging_publishable_key_configured": bool(st_pub),
        "staging_host": (urllib.parse.urlparse(st_url).hostname or "").lower() if st_url else None,
        "staging_ref": st_ref,
        "staging_distinct_from_production": len(errors) == 0,
    }
    return len(errors) == 0, errors, safe_meta


def _connect_pg(dsn: str):
    ssl_kwargs = build_pg_ssl_kwargs(dsn)
    try:
        import psycopg  # type: ignore

        return psycopg.connect(dsn, **ssl_kwargs)
    except ImportError:
        try:
            import psycopg2  # type: ignore

            return psycopg2.connect(dsn, **ssl_kwargs)
        except ImportError as exc:
            raise RuntimeError(
                "No PostgreSQL driver installed. Install `psycopg[binary]` from scraper/requirements.txt."
            ) from exc


def _exec_sql_script(conn: Any, sql_text: str, *, autocommit: bool) -> None:
    conn.autocommit = autocommit
    with conn.cursor() as cur:
        cur.execute(sql_text)
        while hasattr(cur, "nextset") and cur.nextset():
            pass
    if not autocommit:
        conn.commit()


def run_isolated_staging_validation(
    *,
    confirm_isolated_staging: bool,
    apply_migration: bool = False,
) -> dict[str, Any]:
    load_server_env(candidate_files=(".env.staging", ".env.server", ".env.local"))
    ok, errors, meta = verify_staging_isolation(os.environ)
    report: dict[str, Any] = {
        "isolation": meta,
        "isolation_errors": errors,
        "migration_applied_now": False,
        "sql_verification_passed": False,
        "concurrency_test_passed": False,
        "postgrest_rls_all_8_tables_blocked": None,
        "postgrest_promotion_gate_blocks_pending": None,
        "postgres_version": None,
        "production_untouched": True,
    }

    if not confirm_isolated_staging:
        report["isolation_errors"].append("Missing --confirm-isolated-staging flag.")
        return report

    if not ok:
        return report

    root = Path(__file__).resolve().parents[2]
    migration_sql = (root / "supabase" / "migrations" / "20261214000000_ligue1_scraping_staging.sql").read_text(
        encoding="utf-8"
    )
    verify_sql = (root / "supabase" / "tests" / "verify_ligue1_staging_postgres.sql").read_text(
        encoding="utf-8"
    )

    dsn = os.environ["STAGING_PG_DSN"].strip()
    conn = _connect_pg(dsn)
    try:
        with conn.cursor() as cur:
            cur.execute("select version()")
            report["postgres_version"] = cur.fetchone()[0]

        if apply_migration:
            _exec_sql_script(conn, migration_sql, autocommit=False)
            report["migration_applied_now"] = True

        # Execute full verification SQL script (internally wrapped in BEGIN ... ROLLBACK)
        _exec_sql_script(conn, verify_sql, autocommit=True)
        report["sql_verification_passed"] = True
    finally:
        conn.close()

    # Execute real multi-connection PostgreSQL concurrency & rollback suite
    tests_dir = str(root / "scraper" / "tests")
    if tests_dir not in sys.path:
        sys.path.insert(0, tests_dir)
    from verify_postgres_concurrency_real import run_concurrency_suite  # type: ignore

    run_concurrency_suite(dsn)
    report["concurrency_test_passed"] = True

    # Optional real PostgREST RLS & RPC check if staging Supabase REST API keys are configured
    st_url = (os.environ.get("STAGING_SUPABASE_URL") or "").strip()
    st_svc = (os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    st_pub = (os.environ.get("STAGING_SUPABASE_PUBLISHABLE_KEY") or "").strip()
    if st_url and st_svc:
        storage = SupabasePostgRESTStorage(supabase_url=st_url, service_role_key=st_svc)
        if st_pub:
            report["postgrest_rls_all_8_tables_blocked"] = storage.check_all_anon_rls_blocked(st_pub)
        report["postgrest_promotion_gate_blocks_pending"] = storage.check_promotion_gate_readonly()

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Apply & verify ONZE CI staging migration on isolated PostgreSQL")
    parser.add_argument(
        "--confirm-isolated-staging",
        action="store_true",
        help="Confirm STAGING_PG_DSN points strictly to an isolated staging database",
    )
    parser.add_argument(
        "--apply-migration",
        action="store_true",
        help="Apply 20261214000000_ligue1_scraping_staging.sql before executing PostgreSQL tests",
    )
    args = parser.parse_args(argv)
    result = run_isolated_staging_validation(
        confirm_isolated_staging=args.confirm_isolated_staging,
        apply_migration=args.apply_migration,
    )
    print(json.dumps(result, indent=2, ensure_ascii=False))
    success = (
        result["isolation"].get("staging_distinct_from_production") is True
        and result["sql_verification_passed"] is True
        and result["concurrency_test_passed"] is True
    )
    return 0 if success else 1


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
