"""Integration and security contract tests for Supabase staging, env loader, and SQL invariants."""

from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from onze_scraper.canonical import compute_payload_hash, make_player_dedupe_key, make_standing_dedupe_key
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    PlayerRecord,
    RawSnapshot,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.env_loader import load_server_env
from onze_scraper.reconciliation import can_publish_to_production, reconcile_bundles
from onze_scraper.storage.supabase_staging import SupabasePostgRESTStorage
from onze_scraper.verify_supabase_staging import run_verification


class _MockPostgRESTState:
    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {
            t: [] for t in SupabasePostgRESTStorage.STAGING_TABLES
        }
        self.touched_paths: list[str] = []
        self.touched_tables: list[str] = []
        self.simulate_missing_table: bool = False
        self.simulate_non_supabase_404: bool = False
        self.fail_on_table_post: dict[str, tuple[int, str]] = {}
        self.fail_patch_on_run_close: bool = False
        self.simulate_concurrent_open_discrepancy_race: bool = False
        self.force_unrelated_409_on_discrepancy: bool = False
        self._seq = 0
        self._lock = threading.Lock()

    def next_id(self) -> str:
        self._seq += 1
        return f"00000000-0000-0000-0000-{self._seq:012d}"


def _start_mock_postgrest(state: _MockPostgRESTState, service_key: str) -> tuple[ThreadingHTTPServer, str]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send(self, code: int, body: Any, headers: dict[str, str] | None = None) -> None:
            raw = json.dumps(body).encode("utf-8") if body is not None else b""
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            if headers:
                for k, v in headers.items():
                    self.send_header(k, v)
            self.end_headers()
            if raw:
                self.wfile.write(raw)

        def _check_auth(self) -> bool:
            key = self.headers.get("apikey")
            if key != service_key:
                self._send(403, {"message": "permission denied for schema public (RLS enforced)"})
                return False
            return True

        def do_GET(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            if parsed.path == "/auth/v1/user":
                auth = self.headers.get("Authorization") or ""
                if auth == "Bearer valid-staging-admin-jwt" and self.headers.get("apikey") == service_key:
                    self._send(200, {"id": "stg-admin-1", "app_metadata": {"role": "admin"}, "user_metadata": {}})
                elif auth == "Bearer valid-staging-member-jwt" and self.headers.get("apikey") == service_key:
                    self._send(200, {"id": "stg-mem-1", "app_metadata": {"role": "member"}, "user_metadata": {"role": "admin"}})
                else:
                    self._send(401, {"error": "Unauthorized"})
                return
            table = parsed.path.removeprefix("/rest/v1/")
            state.touched_paths.append(table)
            if state.simulate_non_supabase_404:
                self._send(404, {"error": "Not Found"})
                return
            if not self._check_auth():
                return
            if state.simulate_missing_table or table not in state.tables:
                self._send(404, {"code": "PGRST205", "message": f"Could not find table 'public.{table}'"})
                return
            state.touched_tables.append(table)

            params = urllib.parse.parse_qs(parsed.query)
            rows = list(state.tables[table])
            for field in (
                "source",
                "season",
                "dedupe_key",
                "is_current",
                "discrepancy_key",
                "resolution_status",
            ):
                if field in params:
                    expected = params[field][0].removeprefix("eq.")
                    if field == "is_current":
                        expected_val: Any = expected == "true"
                    else:
                        expected_val = expected
                    rows = [r for r in rows if r.get(field) == expected_val]
            total = len(rows)
            limit = int(params.get("limit", [len(rows)])[0]) if rows else 0
            sliced = rows[:limit] if "limit" in params else rows
            self._send(200, sliced, headers={"Content-Range": f"0-0/{total}"})

        def do_POST(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            target = parsed.path.removeprefix("/rest/v1/")
            state.touched_paths.append(target)
            if not self._check_auth():
                return
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}

            if target == "rpc/ingest_stage_record":
                if state.simulate_missing_table:
                    self._send(
                        404,
                        {"code": "PGRST205", "message": "Could not find the function public.ingest_stage_record"},
                    )
                    return
                table_name = payload.get("p_table_name", "")
                record = dict(payload.get("p_record") or {})
                if table_name not in {
                    "ingest_staging_clubs",
                    "ingest_staging_players",
                    "ingest_staging_matches",
                    "ingest_staging_standings",
                }:
                    self._send(400, {"message": f"Unsupported staging table: {table_name}"})
                    return
                state.touched_tables.append(table_name)
                with state._lock:
                    status_val = record.get("validation_status") or "pending"
                    if status_val in {"validated", "promoted"}:
                        if not record.get("season_verified") or record.get("quarantine_reason"):
                            self._send(400, {"code": "23514", "message": "violates season_verified check constraint"})
                            return
                        if table_name == "ingest_staging_standings":
                            rk = record.get("rank")
                            if rk is not None and any(
                                r.get("source") == record.get("source")
                                and r.get("season") == record.get("season")
                                and r.get("is_current") is True
                                and r.get("validation_status") in {"validated", "promoted"}
                                and r.get("rank") == rk
                                and r.get("dedupe_key") != record.get("dedupe_key")
                                for r in state.tables[table_name]
                            ):
                                self._send(409, {"code": "23505", "message": "violates uq_ingest_staging_standings_validated_rank"})
                                return
                    current = [
                        r
                        for r in state.tables[table_name]
                        if r.get("source") == record.get("source")
                        and r.get("season") == record.get("season")
                        and r.get("dedupe_key") == record.get("dedupe_key")
                        and r.get("is_current") is True
                    ]
                    if len(current) > 1:
                        self._send(409, {"message": "duplicate key value violates unique index"})
                        return
                    prev = current[0] if current else None
                    if prev is not None and prev.get("payload_hash") == record.get("payload_hash"):
                        self._send(200, {"action": "unchanged_skipped", "id": prev["id"]})
                        return
                    prev_id = None
                    if prev is not None:
                        prev["is_current"] = False
                        prev["superseded_at"] = "2026-12-14T00:00:00Z"
                        prev_id = prev["id"]
                    new_row = dict(record)
                    new_row["id"] = state.next_id()
                    new_row["previous_version_id"] = prev_id
                    new_row["is_current"] = True
                    state.tables[table_name].append(new_row)
                    self._send(
                        200,
                        {
                            "action": "versioned" if prev_id is not None else "inserted",
                            "id": new_row["id"],
                            "previous_version_id": prev_id,
                        },
                    )
                return

            if target == "rpc/can_promote_staging_record":
                if state.simulate_missing_table:
                    self._send(404, {"code": "PGRST205", "message": "Function not found"})
                    return
                entity_type = payload.get("p_entity_type")
                dedupe_key = payload.get("p_dedupe_key")
                season = payload.get("p_season")
                status = payload.get("p_validation_status")
                if status != "validated" or entity_type not in {"club", "player", "match", "standing"}:
                    self._send(200, False)
                    return
                has_blocking = any(
                    d.get("entity_type") == entity_type
                    and d.get("dedupe_key") == dedupe_key
                    and d.get("season") == season
                    and d.get("blocks_publication") is True
                    and (
                        d.get("resolution_status") == "open"
                        or (d.get("severity") == "blocking" and d.get("resolution_status") == "ignored")
                    )
                    for d in state.tables["ingest_discrepancies"]
                )
                if has_blocking:
                    self._send(200, False)
                    return
                table_map = {
                    "club": "ingest_staging_clubs",
                    "player": "ingest_staging_players",
                    "match": "ingest_staging_matches",
                    "standing": "ingest_staging_standings",
                }
                rows = [
                    r
                    for r in state.tables[table_map[entity_type]]
                    if r.get("dedupe_key") == dedupe_key
                    and r.get("season") == season
                    and r.get("is_current") is True
                    and r.get("validation_status") == "validated"
                ]
                if entity_type == "player":
                    rows = [
                        r
                        for r in rows
                        if r.get("club_ownership_verified") is True
                        and bool((r.get("ownership_note") or "").strip())
                        and (r.get("source") != "afad" or r.get("club_slug") == "afad-plateau")
                    ]
                self._send(200, bool(rows))
                return

            if state.simulate_missing_table or target not in state.tables:
                self._send(404, {"code": "PGRST205", "message": f"Could not find table 'public.{target}'"})
                return
            state.touched_tables.append(target)
            if target in state.fail_on_table_post:
                code, msg = state.fail_on_table_post[target]
                self._send(code, {"message": msg})
                return
            row = dict(payload)
            if target == "ingest_runs" and row.get("status") == "running":
                with state._lock:
                    conflict = any(
                        r.get("status") == "running"
                        and r.get("competition_slug", "ligue-1-ci") == row.get("competition_slug", "ligue-1-ci")
                        and r.get("season") == row.get("season")
                        and r.get("source") == row.get("source")
                        for r in state.tables["ingest_runs"]
                    )
                    if conflict:
                        self._send(409, {"code": "23505", "message": "uq_ingest_runs_active_run_lock violation"})
                        return
            if target == "ingest_discrepancies":
                from onze_scraper.canonical import make_discrepancy_dedupe_key

                if state.force_unrelated_409_on_discrepancy:
                    self._send(409, {"code": "23503", "message": "foreign key or unrelated 409 conflict"})
                    return
                expected_key = make_discrepancy_dedupe_key(
                    season=str(row.get("season") or ""),
                    entity_type=str(row.get("entity_type") or ""),
                    dedupe_key=str(row.get("dedupe_key") or ""),
                    field_name=str(row.get("field_name") or ""),
                    primary_source=str(row.get("primary_source") or ""),
                    primary_value=row.get("primary_value"),
                    secondary_source=str(row.get("secondary_source") or ""),
                    secondary_value=row.get("secondary_value"),
                )
                if not row.get("discrepancy_key"):
                    row["discrepancy_key"] = expected_key
                elif row["discrepancy_key"] != expected_key:
                    self._send(400, {"message": "Provided discrepancy_key does not match canonical SHA-256"})
                    return
                if state.simulate_concurrent_open_discrepancy_race:
                    state.simulate_concurrent_open_discrepancy_race = False
                    raced = dict(row)
                    raced["id"] = state.next_id()
                    raced["resolution_status"] = "open"
                    state.tables["ingest_discrepancies"].append(raced)
                    self._send(409, {"code": "23505", "message": "uq_ingest_discrepancies_open_key race"})
                    return
                if row.get("resolution_status", "open") == "open" and any(
                    d.get("discrepancy_key") == row["discrepancy_key"] and d.get("resolution_status") == "open"
                    for d in state.tables["ingest_discrepancies"]
                ):
                    self._send(409, {"code": "23505", "message": "uq_ingest_discrepancies_open_key"})
                    return
            row["id"] = state.next_id()
            state.tables[target].append(row)
            self._send(201, [row])

        def do_PATCH(self) -> None:  # noqa: N802
            parsed = urllib.parse.urlparse(self.path)
            table = parsed.path.removeprefix("/rest/v1/")
            state.touched_paths.append(table)
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length else b"{}"
            if not self._check_auth():
                return
            state.touched_tables.append(table)
            if table == "ingest_runs" and state.fail_patch_on_run_close:
                self._send(500, {"message": "Simulated failure patching ingest_runs"})
                return
            params = urllib.parse.parse_qs(parsed.query)
            target_id = params.get("id", [""])[0].removeprefix("eq.")
            patch = json.loads(raw_body.decode("utf-8"))
            for r in state.tables.get(table, []):
                if r.get("id") == target_id:
                    r.update(patch)
            self._send(204, None)

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{server.server_port}"


class TestSupabasePostgRESTStagingContract(unittest.TestCase):
    def _sample_report(self, points: int = 16) -> Any:
        bundle_a = CollectionBundle(source="10namic", season="2025-2026")
        bundle_a.snapshots.append(
            RawSnapshot(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season="2025-2026",
                content_hash="hash-ten",
                http_status=200,
                raw_html="<html>10namic</html>",
            )
        )
        bundle_a.standings.append(
            StandingRecord(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                season="2025-2026",
                club_slug="isca",
                club_name="ISCA",
                dedupe_key=make_standing_dedupe_key("2025-2026", "isca"),
                payload_hash=compute_payload_hash({"points": points, "goals_for": 12}),
                rank=2,
                played=9,
                goals_for=12,
                points=points,
                raw_snapshot_hash="hash-ten",
            )
        )
        bundle_a.errors.append(
            ErrorLogRecord(
                source="10namic",
                url="https://10namic.ci/competitions/ligue-1",
                stage="parse",
                error_type="SampleWarning",
                error_message="Non-blocking warning logged to staging",
            )
        )

        bundle_b = CollectionBundle(source="afad", season="2025-2026")
        bundle_b.snapshots.append(
            RawSnapshot(
                source="afad",
                url="https://afad.ci/",
                season="2025-2026",
                content_hash="hash-afad",
                http_status=200,
                raw_html="<html>afad</html>",
            )
        )
        bundle_b.standings.append(
            StandingRecord(
                source="afad",
                url="https://afad.ci/",
                season="2025-2026",
                club_slug="isca",
                club_name="ISCA",
                dedupe_key=make_standing_dedupe_key("2025-2026", "isca"),
                payload_hash=compute_payload_hash({"points": 14, "goals_for": 10}),
                rank=3,
                played=9,
                goals_for=10,
                points=14,
                raw_snapshot_hash="hash-afad",
            )
        )
        return reconcile_bundles([bundle_a, bundle_b])

    def test_write_read_atomic_rpc_dedupe_versioning_rls_and_prod_isolation(self) -> None:
        state = _MockPostgRESTState()
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret-for-test")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret-for-test")

            # 1. RLS check across ALL 8 ingest_* tables: publishable/anon key must get 403
            rls_all = storage.check_all_anon_rls_blocked("anon-publishable-key")
            self.assertTrue(rls_all["all_blocked_for_anon"])
            self.assertEqual(len(rls_all["tables"]), len(storage.STAGING_TABLES))
            self.assertTrue(all(item["status"] == 403 for item in rls_all["tables"]))

            # 2. First real HTTP write into ingest_* tables via atomic RPC
            res1 = storage.persist_report(self._sample_report(points=14), "2025-2026")
            self.assertEqual(res1.storage_errors, [])
            self.assertEqual(res1.snapshots_saved, 2)
            self.assertEqual(res1.staging_records_saved, 2)
            self.assertEqual(res1.errors_saved, 1)
            self.assertGreaterEqual(res1.discrepancies_saved, 1)
            self.assertIn("rpc/ingest_stage_record", state.touched_paths)

            # 3. Table read check confirms exact counts & promotion gate blocks pending/divergent
            standings_probe = storage.check_table_access("ingest_staging_standings")
            self.assertTrue(standings_probe["accessible"])
            self.assertEqual(standings_probe["row_count"], 2)
            gate_probe = storage.check_promotion_gate_readonly()
            self.assertEqual(gate_probe, {"gate_reachable": True, "blocks_pending_record": True})

            # 4. Second identical write skips unchanged records via dedupe
            res2 = storage.persist_report(self._sample_report(points=14), "2025-2026")
            self.assertEqual(res2.staging_records_saved, 0)
            self.assertEqual(res2.staging_records_unchanged_skipped, 2)

            # 5. Updated payload supersedes previous version atomically with at most 1 is_current=true
            res3 = storage.persist_report(self._sample_report(points=17), "2025-2026")
            self.assertEqual(res3.staging_records_saved, 1)
            self.assertEqual(res3.staging_records_versioned, 1)
            isca_ten_rows = [
                r for r in state.tables["ingest_staging_standings"] if r["source"] == "10namic"
            ]
            self.assertEqual(len(isca_ten_rows), 2)
            self.assertFalse(isca_ten_rows[0]["is_current"])
            self.assertTrue(isca_ten_rows[1]["is_current"])
            self.assertEqual(sum(1 for r in isca_ten_rows if r["is_current"]), 1)
            self.assertEqual(isca_ten_rows[1]["previous_version_id"], isca_ten_rows[0]["id"])

            # 6. Verify strict isolation: ONLY ingest_* tables & staging RPCs were ever touched
            self.assertTrue(all(t.startswith("ingest_") for t in state.touched_tables))
            self.assertTrue(
                all(
                    p.startswith("ingest_") or p in {"rpc/ingest_stage_record", "rpc/can_promote_staging_record"}
                    for p in state.touched_paths
                )
            )
        finally:
            server.shutdown()
            server.server_close()

    def test_missing_migration_returns_clean_storage_error(self) -> None:
        state = _MockPostgRESTState()
        state.simulate_missing_table = True
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret-for-test")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret-for-test")
            res = storage.persist_report(self._sample_report(), "2025-2026")
            self.assertEqual(len(res.storage_errors), 1)
            self.assertEqual(res.storage_errors[0].error_type, "HTTP404")
            self.assertIn("PGRST205", res.storage_errors[0].error_message)
        finally:
            server.shutdown()
            server.server_close()

    def test_verify_rejects_arbitrary_non_supabase_404_as_connection_ok(self) -> None:
        state = _MockPostgRESTState()
        state.simulate_non_supabase_404 = True
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret-for-test")
        prev_url = os.environ.get("SUPABASE_URL")
        prev_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        os.environ["SUPABASE_URL"] = base_url
        os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "svc-secret-for-test"
        try:
            report = run_verification(execute_live_write=False)
            self.assertFalse(report["connection_ok"])
            self.assertFalse(report["migration_applied"])
            self.assertIsNone(report["rls_anon_check"])
        finally:
            server.shutdown()
            server.server_close()
            if prev_url is not None:
                os.environ["SUPABASE_URL"] = prev_url
            else:
                os.environ.pop("SUPABASE_URL", None)
            if prev_key is not None:
                os.environ["SUPABASE_SERVICE_ROLE_KEY"] = prev_key
            else:
                os.environ.pop("SUPABASE_SERVICE_ROLE_KEY", None)

    def test_vite_does_not_expose_service_role_key_to_client(self) -> None:
        vite_cfg = Path(__file__).resolve().parents[2] / "vite.config.ts"
        text = vite_cfg.read_text(encoding="utf-8")
        self.assertIn("envPrefix: ['VITE_', 'NEXT_PUBLIC_']", text)
        self.assertNotIn("SUPABASE_SERVICE_ROLE_KEY", text)

    def test_server_env_loader_respects_existing_env_and_hardening_guards(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            outside = Path(tmpdir + "_outside")
            outside.mkdir(exist_ok=True)
            secret_outside = outside / "escape.env"
            secret_outside.write_text('LEAKED_OUTSIDE="bad"\n', encoding="utf-8")
            (root / ".env.server").write_text(
                'SUPABASE_URL="https://example.supabase.co"\nSUPABASE_SERVICE_ROLE_KEY="from-file"\n',
                encoding="utf-8",
            )
            (root / ".env.production").write_text('PROD_ONLY_BAD="should-not-load"\n', encoding="utf-8")
            symlink_path = root / ".env.local"
            try:
                os.symlink(secret_outside, symlink_path)
            except OSError:
                pass

            saved = {k: os.environ.get(k) for k in ("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ONZE_ENV", "NODE_ENV", "ONZE_ALLOW_DOTENV", "PROD_ONLY_BAD", "LEAKED_OUTSIDE")}
            os.environ.pop("SUPABASE_URL", None)
            os.environ.pop("PROD_ONLY_BAD", None)
            os.environ.pop("LEAKED_OUTSIDE", None)
            os.environ.pop("ONZE_ENV", None)
            os.environ.pop("NODE_ENV", None)
            os.environ.pop("ONZE_ALLOW_DOTENV", None)
            os.environ["SUPABASE_SERVICE_ROLE_KEY"] = "from-host-secret-manager"
            try:
                # 1. Production runtime blocks dotenv auto-loading unless explicitly allowed
                os.environ["NODE_ENV"] = "production"
                self.assertEqual(load_server_env(root_dir=root), [])
                self.assertIsNone(os.environ.get("SUPABASE_URL"))

                # 2. Non-production loads .env.server, skips .env.production and escaping symlinks
                os.environ.pop("NODE_ENV", None)
                loaded = load_server_env(
                    root_dir=root,
                    candidate_files=(".env.server", ".env.production", ".env.local"),
                )
                self.assertEqual(len(loaded), 1)
                self.assertEqual(os.environ.get("SUPABASE_URL"), "https://example.supabase.co")
                self.assertEqual(os.environ.get("SUPABASE_SERVICE_ROLE_KEY"), "from-host-secret-manager")
                self.assertIsNone(os.environ.get("PROD_ONLY_BAD"))
                self.assertIsNone(os.environ.get("LEAKED_OUTSIDE"))
            finally:
                for k, v in saved.items():
                    if v is not None:
                        os.environ[k] = v
                    else:
                        os.environ.pop(k, None)
                if secret_outside.exists():
                    secret_outside.unlink()
                outside.rmdir()

    def test_publication_gate_and_afad_ownership_guards(self) -> None:
        valid_player = PlayerRecord(
            source="afad",
            url="https://afad.ci/equipe/",
            season="2025-2026",
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name="Test Player",
            dedupe_key=make_player_dedupe_key("2025-2026", "afad-plateau", "Test Player"),
            payload_hash="h1",
            club_ownership_verified=True,
            ownership_note="Verified AFAD squad page (https://afad.ci/equipe/) [snapshot:abc123]",
            validation_status=ValidationStatus.VALIDATED,
        )
        blocking_ignored = DiscrepancyRecord(
            season="2025-2026",
            entity_type="player",
            dedupe_key=valid_player.dedupe_key,
            field_name="club_slug",
            primary_source="afad",
            primary_value="afad-plateau",
            secondary_source="10namic",
            secondary_value="stella-club",
            severity="blocking",
            blocks_publication=True,
            resolution_status="ignored",
        )
        # Blocking discrepancy with resolution_status='ignored' MUST still block publication
        self.assertFalse(can_publish_to_production(valid_player, [blocking_ignored]))

        # Pending, Rejected, Divergent MUST never publish
        for blocked_status in (ValidationStatus.PENDING, ValidationStatus.REJECTED, ValidationStatus.DIVERGENT):
            rec = PlayerRecord(
                source="afad",
                url="https://afad.ci/equipe/",
                season="2025-2026",
                club_slug="afad-plateau",
                club_name="AFAD Plateau",
                full_name="Blocked Status Player",
                dedupe_key=make_player_dedupe_key("2025-2026", "afad-plateau", "Blocked Status Player"),
                payload_hash="h-status",
                club_ownership_verified=True,
                ownership_note="Verified AFAD squad page (https://afad.ci/equipe/)",
                validation_status=blocked_status,
            )
            self.assertFalse(can_publish_to_production(rec, []))

        # Missing ownership note blocks publication even if validated
        missing_note_player = PlayerRecord(
            source="afad",
            url="https://afad.ci/equipe/",
            season="2025-2026",
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name="No Note Player",
            dedupe_key=make_player_dedupe_key("2025-2026", "afad-plateau", "No Note Player"),
            payload_hash="h2",
            club_ownership_verified=True,
            ownership_note="   ",
            validation_status=ValidationStatus.VALIDATED,
        )
        self.assertFalse(can_publish_to_production(missing_note_player, []))

        # Missing ownership verification blocks publication even if validated
        unverified_player = PlayerRecord(
            source="afad",
            url="https://afad.ci/equipe/",
            season="2025-2026",
            club_slug="afad-plateau",
            club_name="AFAD Plateau",
            full_name="Unverified Player",
            dedupe_key=make_player_dedupe_key("2025-2026", "afad-plateau", "Unverified Player"),
            payload_hash="h3",
            club_ownership_verified=False,
            ownership_note="Verified",
            validation_status=ValidationStatus.VALIDATED,
        )
        self.assertFalse(can_publish_to_production(unverified_player, []))

        # AFAD URL guard rejects foreign domains and /club/<other>/
        self.assertFalse(AfadCollector.is_allowed_afad_squad_url("https://evil.example/equipe/"))
        self.assertFalse(AfadCollector.is_allowed_afad_squad_url("https://afad.ci/club/asec-mimosas/"))
        self.assertTrue(AfadCollector.is_allowed_afad_squad_url("https://afad.ci/equipe/"))

    def test_staging_migration_invariants(self) -> None:
        migration = (
            Path(__file__).resolve().parents[2]
            / "supabase"
            / "migrations"
            / "20261214000000_ligue1_scraping_staging.sql"
        ).read_text(encoding="utf-8")
        for tbl in SupabasePostgRESTStorage.STAGING_TABLES:
            self.assertIn(f"create table if not exists public.{tbl}", migration)
            self.assertIn(f"alter table public.{tbl} enable row level security;", migration)
        for staging_tbl in ("clubs", "players", "matches", "standings"):
            self.assertIn(f"uq_ingest_staging_{staging_tbl}_current", migration)
            self.assertNotIn(f"uq_ingest_staging_{staging_tbl}_active_hash", migration)
            self.assertIn(f"on public.ingest_staging_{staging_tbl} (source, season, dedupe_key)", migration)
        self.assertIn("create or replace function public.ingest_stage_record(", migration)
        self.assertIn("security invoker", migration)
        self.assertIn("pg_advisory_xact_lock", migration)
        self.assertIn("for update", migration)
        self.assertIn("revoke all on function public.ingest_stage_record(text, jsonb) from public, anon, authenticated;", migration)
        self.assertIn("grant execute on function public.ingest_stage_record(text, jsonb) to service_role;", migration)
        self.assertIn("revoke all on table public.%I from public, anon, authenticated", migration)
        self.assertIn("grant all on table public.%I to service_role", migration)
        self.assertIn("set search_path = public", migration)
        self.assertIn("chk_afad_squad_ownership_only", migration)
        self.assertIn("^https://(www\\.)?afad\\.ci(/|$)", migration)
        self.assertIn("chk_player_dedupe_key_season", migration)
        self.assertIn("chk_player_validated_requires_ownership", migration)
        self.assertIn("chk_discrepancy_distinct_values", migration)
        self.assertIn("chk_discrepancy_blocking_not_ignored", migration)
        self.assertIn("chk_discrepancy_resolution_traceable", migration)
        self.assertIn("create or replace function public.can_promote_staging_record(", migration)
        self.assertIn("p_dedupe_key like (p_entity_type || ':' || p_season || ':%')", migration)
        self.assertIn("c.is_current = true", migration)
        self.assertIn("p.club_ownership_verified = true", migration)
        self.assertIn("validation_status in ('divergent', 'rejected')", migration)
        self.assertNotIn("alter table public.clubs", migration.lower())
        self.assertNotIn("alter table public.players", migration.lower())
        self.assertNotIn("alter table public.matches", migration.lower())
        self.assertNotIn("alter table public.standings", migration.lower())

    def test_isolated_staging_runner_rejects_production_identifiers(self) -> None:
        from onze_scraper.run_staging_postgres_validation import verify_staging_isolation

        prod_ref = "prodprojref12345"
        base_prod_env = {
            "SUPABASE_URL": f"https://{prod_ref}.supabase.co",
            "NEXT_PUBLIC_SUPABASE_URL": f"https://{prod_ref}.supabase.co",
            "SUPABASE_SERVICE_ROLE_KEY": "prod-secret-key",
        }

        # 1. Missing STAGING_PG_DSN -> blocked
        ok1, errs1, meta1 = verify_staging_isolation({**base_prod_env})
        self.assertFalse(ok1)
        self.assertFalse(meta1["staging_dsn_configured"])
        self.assertTrue(any("STAGING_PG_DSN" in e for e in errs1))

        # 2. DSN referencing production project ref in host -> blocked
        ok2, errs2, _ = verify_staging_isolation(
            {
                **base_prod_env,
                "STAGING_PG_DSN": f"postgresql://postgres:pw@db.{prod_ref}.supabase.co:5432/postgres",
            }
        )
        self.assertFalse(ok2)
        self.assertTrue(any("matches the production Supabase project reference" in e for e in errs2))

        # 3. DSN pooler user referencing production project ref -> blocked
        ok3, _, _ = verify_staging_isolation(
            {
                **base_prod_env,
                "STAGING_PG_DSN": f"postgresql://postgres.{prod_ref}:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres",
            }
        )
        self.assertFalse(ok3)

        # 4. Matching STAGING_SUPABASE_URL or service key -> blocked
        ok4, _, _ = verify_staging_isolation(
            {
                **base_prod_env,
                "STAGING_PG_DSN": "postgresql://postgres:pw@db.stagingref99999.supabase.co:5432/postgres",
                "STAGING_SUPABASE_URL": f"https://{prod_ref}.supabase.co",
                "STAGING_SUPABASE_SERVICE_ROLE_KEY": "prod-secret-key",
            }
        )
        self.assertFalse(ok4)

        # 5. Fully distinct staging credentials -> allowed & metadata contains ZERO secrets
        ok5, errs5, meta5 = verify_staging_isolation(
            {
                **base_prod_env,
                "STAGING_PG_DSN": "postgresql://postgres:super-secret-pw@db.stagingref99999.supabase.co:5432/postgres",
                "STAGING_SUPABASE_URL": "https://stagingref99999.supabase.co",
                "STAGING_SUPABASE_SERVICE_ROLE_KEY": "staging-secret-key",
            }
        )
        self.assertTrue(ok5)
        self.assertEqual(errs5, [])
        self.assertTrue(meta5["staging_distinct_from_production"])
        self.assertNotIn("super-secret-pw", json.dumps(meta5))
        self.assertNotIn("staging-secret-key", json.dumps(meta5))

    def test_staging_rest_e2e_checks_and_isolation(self) -> None:
        from onze_scraper.verify_staging_rest_e2e import run_staging_rest_e2e

        # 1. Refuses when staging REST vars match production or are absent
        blocked_report = run_staging_rest_e2e(
            execute_writes=True,
            env={
                "SUPABASE_URL": "https://prodref12345.supabase.co",
                "SUPABASE_SERVICE_ROLE_KEY": "prod-svc",
                "STAGING_SUPABASE_URL": "https://prodref12345.supabase.co",
                "STAGING_SUPABASE_SERVICE_ROLE_KEY": "prod-svc",
                "STAGING_SUPABASE_PUBLISHABLE_KEY": "stg-pub",
            },
        )
        self.assertFalse(blocked_report["connection_ok"])
        self.assertFalse(blocked_report["isolation"]["staging_distinct_from_production"])

        # 2. Exercises full REST, dedupe, versioning, RLS (8 tables + 2 RPCs), gate, and Auth on local mock
        state = _MockPostgRESTState()
        server, base_url = _start_mock_postgrest(state, service_key="stg-svc-secret")
        try:
            report = run_staging_rest_e2e(
                execute_writes=True,
                env={
                    "SUPABASE_URL": "https://prodref12345.supabase.co",
                    "SUPABASE_SERVICE_ROLE_KEY": "prod-svc",
                    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": "prod-pub",
                    "STAGING_SUPABASE_URL": base_url,
                    "STAGING_SUPABASE_SERVICE_ROLE_KEY": "stg-svc-secret",
                    "STAGING_SUPABASE_PUBLISHABLE_KEY": "stg-pub-secret",
                    "STAGING_ADMIN_TEST_JWT": "valid-staging-admin-jwt",
                    "STAGING_NONADMIN_TEST_JWT": "valid-staging-member-jwt",
                },
            )
            self.assertTrue(report["connection_ok"])
            self.assertTrue(report["migration_applied"])
            self.assertTrue(report["env"]["Python_environment_received"])
            self.assertTrue(report["env"]["STAGING_SUPABASE_URL_configured"])
            self.assertTrue(report["env"]["STAGING_SUPABASE_SERVICE_ROLE_KEY_configured"])
            self.assertTrue(report["env"]["STAGING_SUPABASE_PUBLISHABLE_KEY_configured"])
            self.assertTrue(report["env"]["env_loader_preserved_injected_secrets"])
            self.assertTrue(report["rls_anon_tables"]["all_blocked_for_anon"])
            self.assertTrue(report["rls_anon_rpcs"]["ingest_stage_record"]["blocked_for_anon"])
            self.assertTrue(report["rls_anon_rpcs"]["can_promote_staging_record"]["blocked_for_anon"])
            self.assertTrue(all(report["promotion_gate_checks"].values()))
            self.assertEqual(report["write_dedupe_version_check"]["pass1_errors"], 0)
            self.assertEqual(report["write_dedupe_version_check"]["pass2_dedupe_skipped"], 2)
            self.assertEqual(report["write_dedupe_version_check"]["pass3_versioned"], 1)
            self.assertEqual(report["write_dedupe_version_check"]["current_versions_count"], 1)
            self.assertTrue(report["write_dedupe_version_check"]["version_chain_linked"])
            self.assertEqual(report["staging_auth_check"]["unauthenticated_status"], 401)
            self.assertEqual(report["staging_auth_check"]["invalid_jwt_status"], 401)
            self.assertTrue(report["staging_auth_check"]["nonadmin_check"]["rejected_as_admin"])
            self.assertTrue(report["staging_auth_check"]["admin_check"]["app_metadata_admin_verified"])
            self.assertNotIn("stg-svc-secret", json.dumps(report))
            self.assertNotIn("valid-staging-admin-jwt", json.dumps(report))
        finally:
            server.shutdown()
            server.server_close()


    def test_v2_migration_companions_and_run_lifecycle_hardening(self) -> None:
        from onze_scraper.contracts import ConcurrentPipelineRunError

        proposals_dir = Path(__file__).resolve().parents[2] / "supabase" / "proposals"
        v2_sql = (proposals_dir / "20261215000001_ligue1_staging_hardening_v2_proposed.sql").read_text(
            encoding="utf-8"
        )
        pre_audit_sql = (proposals_dir / "20261215000001_ligue1_staging_hardening_pre_audit.sql").read_text(
            encoding="utf-8"
        )
        pre_audit_v2_sql = (proposals_dir / "20261215000002_ligue1_staging_hardening_pre_audit_v2.sql").read_text(
            encoding="utf-8"
        )
        post_verify_sql = (proposals_dir / "20261215000001_ligue1_staging_hardening_post_verify.sql").read_text(
            encoding="utf-8"
        )
        rollback_sql = (proposals_dir / "20261215000001_ligue1_staging_hardening_rollback.sql").read_text(
            encoding="utf-8"
        )

        self.assertIn("begin;", v2_sql.lower())
        self.assertIn("commit;", v2_sql.lower())
        self.assertIn("create or replace function public.compute_discrepancy_key(", v2_sql)
        self.assertIn("set search_path = public, extensions", v2_sql)
        self.assertIn("trg_ingest_discrepancies_ensure_key", v2_sql)
        self.assertIn("uq_ingest_staging_standings_validated_rank", v2_sql)
        self.assertIn("points_adjustment", v2_sql)
        self.assertIn("recover_abandoned_ingest_run", v2_sql)
        self.assertNotIn("delete from public.ingest_discrepancies", v2_sql.lower())
        self.assertNotIn("delete from public.ingest_runs", v2_sql.lower())
        self.assertIn("having count(*) > 1", pre_audit_sql.lower())
        self.assertIn("begin transaction read only;", pre_audit_v2_sql.lower())
        self.assertIn("current_setting('transaction_read_only') <> 'on'", pre_audit_v2_sql.lower())
        self.assertNotIn("extensions.digest(", pre_audit_v2_sql.lower())
        pre_audit_v2_code = "\n".join(
            line.split("--", 1)[0] for line in pre_audit_v2_sql.splitlines()
        ).lower()
        for mutating in ("insert into", "update public.", "delete from", "alter table", "drop table", "ingest_stage_record(", "recover_abandoned_ingest_run("):
            self.assertNotIn(mutating, pre_audit_v2_code)
        self.assertIn("rollback;", post_verify_sql.lower())
        self.assertIn("create or replace function public.ingest_stage_record(", rollback_sql)
        self.assertIn("drop trigger if exists trg_ingest_discrepancies_ensure_key", rollback_sql)

        # Verify active run 409 conflict, failed run closing, and preserved initial error on close failure
        state = _MockPostgRESTState()
        server, base_url = _start_mock_postgrest(state, service_key="svc-secret")
        try:
            storage = SupabasePostgRESTStorage(supabase_url=base_url, service_role_key="svc-secret")
            # 1. Existing running run triggers HTTP 409 -> ConcurrentPipelineRunError
            state.tables["ingest_runs"].append(
                {
                    "id": "existing-run-1",
                    "competition_slug": "ligue-1-ci",
                    "season": "2025-2026",
                    "source": "10namic,afad",
                    "status": "running",
                }
            )
            with self.assertRaises(ConcurrentPipelineRunError):
                storage.persist_report(self._sample_report(), "2025-2026")
            state.tables["ingest_runs"].clear()

            # 2. Failure mid-run patches ingest_runs to status='failed' with finished_at
            state.fail_on_table_post["ingest_error_logs"] = (500, "Simulated error log insert outage")
            res_failed = storage.persist_report(self._sample_report(), "2025-2026")
            self.assertEqual(res_failed.run_status, "failed")
            self.assertTrue(res_failed.run_status_confirmed)
            self.assertEqual(len(res_failed.storage_errors), 1)
            self.assertEqual(res_failed.storage_errors[0].error_type, "HTTP500")
            self.assertEqual(state.tables["ingest_runs"][-1]["status"], "failed")
            self.assertIsNotNone(state.tables["ingest_runs"][-1]["finished_at"])

            # 3. If closing the failed run ALSO fails, initial error is preserved and status is unconfirmed
            state.fail_patch_on_run_close = True
            res_unconfirmed = storage.persist_report(self._sample_report(), "2025-2026")
            self.assertEqual(res_unconfirmed.run_status, "unconfirmed")
            self.assertFalse(res_unconfirmed.run_status_confirmed)
            self.assertEqual([e.error_type for e in res_unconfirmed.storage_errors], ["HTTP500", "RunCloseFailed"])

            # 4. Direct discrepancy insert without discrepancy_key auto-computes canonical key,
            #    while tampered discrepancy_key is rejected with HTTP 400
            state.fail_patch_on_run_close = False
            created_disc = storage._request(
                "POST",
                "ingest_discrepancies",
                payload={
                    "season": "2026-2027",
                    "entity_type": "standing",
                    "dedupe_key": "standing:2026-2027:isca",
                    "field_name": "points",
                    "primary_source": "10namic",
                    "primary_value": "19",
                    "secondary_source": "afad",
                    "secondary_value": "14",
                    "resolution_status": "open",
                },
            )
            self.assertEqual(
                created_disc[0]["discrepancy_key"],
                "119588de0cfd484d1f8f60b17720eb030ca1680dfc3e5548b2baf6151a54cf1f",
            )

            with self.assertRaises(urllib.error.HTTPError) as tampered_ctx:
                storage._request(
                    "POST",
                    "ingest_discrepancies",
                    payload={
                        "season": "2026-2027",
                        "entity_type": "standing",
                        "dedupe_key": "standing:2026-2027:isca",
                        "field_name": "points",
                        "primary_source": "10namic",
                        "primary_value": "20",
                        "secondary_source": "afad",
                        "secondary_value": "14",
                        "discrepancy_key": "0" * 64,
                        "resolution_status": "open",
                    },
                )
            self.assertEqual(tampered_ctx.exception.code, 400)

            # 5. Validated staging record without season_verified=True is refused (HTTP 400),
            #    and duplicate validated rank is refused (HTTP 409)
            with self.assertRaises(urllib.error.HTTPError) as unverified_ctx:
                storage._stage_record_atomically(
                    "ingest_staging_standings",
                    {
                        "source": "10namic",
                        "url": "https://10namic.ci/",
                        "season": "2026-2027",
                        "validation_status": "validated",
                        "dedupe_key": "standing:2026-2027:bouake-fc",
                        "payload_hash": "b1",
                        "club_slug": "bouake-fc",
                        "club_name": "Bouaké FC",
                        "rank": 1,
                        "season_verified": False,
                    },
                )
            self.assertEqual(unverified_ctx.exception.code, 400)

            ok_rank1 = storage._stage_record_atomically(
                "ingest_staging_standings",
                {
                    "source": "10namic",
                    "url": "https://10namic.ci/",
                    "season": "2026-2027",
                    "validation_status": "validated",
                    "dedupe_key": "standing:2026-2027:bouake-fc",
                    "payload_hash": "b1",
                    "club_slug": "bouake-fc",
                    "club_name": "Bouaké FC",
                    "rank": 1,
                    "season_verified": True,
                },
            )
            self.assertEqual(ok_rank1, "inserted")

            with self.assertRaises(urllib.error.HTTPError) as dup_rank_ctx:
                storage._stage_record_atomically(
                    "ingest_staging_standings",
                    {
                        "source": "10namic",
                        "url": "https://10namic.ci/",
                        "season": "2026-2027",
                        "validation_status": "validated",
                        "dedupe_key": "standing:2026-2027:stella-club",
                        "payload_hash": "s1",
                        "club_slug": "stella-club",
                        "club_name": "Stella Club",
                        "rank": 1,
                        "season_verified": True,
                    },
                )
            self.assertEqual(dup_rank_ctx.exception.code, 409)
        finally:
            server.shutdown()
            server.server_close()

        # Verify balanced SQL dollar-quoting tags and parens across V2 companion files
        for name, sql_text in (
            ("v2_proposed", v2_sql),
            ("pre_audit", pre_audit_sql),
            ("pre_audit_v2", pre_audit_v2_sql),
            ("post_verify", post_verify_sql),
            ("rollback", rollback_sql),
        ):
            self.assertEqual(sql_text.count("$$") % 2, 0, f"Unbalanced $$ in {name}")


if __name__ == "__main__":
    unittest.main()
