"""Staging storage adapters for Supabase PostgREST (`ingest_*` tables) and local dry-run JSON."""

from __future__ import annotations

import json
import os
import ssl
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from onze_scraper.contracts import (
    CollectionBundle,
    DiscrepancyRecord,
    ErrorLogRecord,
    utc_now_iso,
)
from onze_scraper.reconciliation import ReconciliationReport


@dataclass(slots=True)
class PersistResult:
    run_id: str | None
    snapshots_saved: int = 0
    staging_records_saved: int = 0
    staging_records_unchanged_skipped: int = 0
    staging_records_versioned: int = 0
    discrepancies_saved: int = 0
    errors_saved: int = 0
    storage_errors: list[ErrorLogRecord] = field(default_factory=list)


class StagingStorage(Protocol):
    def persist_report(self, report: ReconciliationReport, season: str) -> PersistResult:
        ...


class LocalJsonStagingStorage:
    """
    Writes raw snapshots, staged records, discrepancies, and errors to a local JSON
    staging directory for dry-run inspection without touching Supabase production data.
    """

    def __init__(self, output_dir: str | Path) -> None:
        self.output_dir = Path(output_dir)
        self.output_dir.mkdir(parents=True, exist_ok=True)
        # In-memory history index `{dedupe_key|source: payload_hash}` for deterministic versioning in dry-runs
        self._history_file = self.output_dir / "staging_history_index.json"

    def _load_history(self) -> dict[str, str]:
        if self._history_file.exists():
            return json.loads(self._history_file.read_text(encoding="utf-8"))
        return {}

    def _save_history(self, index: dict[str, str]) -> None:
        self._history_file.write_text(json.dumps(index, indent=2, ensure_ascii=False), encoding="utf-8")

    def persist_report(self, report: ReconciliationReport, season: str) -> PersistResult:
        result = PersistResult(run_id=f"dryrun-{utc_now_iso()}")
        history = self._load_history()

        staged_payload: dict[str, Any] = {
            "run_id": result.run_id,
            "season": season,
            "generated_at": utc_now_iso(),
            "summary": {
                "duplicates_collapsed": report.duplicates_collapsed,
                "rejected_count": report.rejected_count,
                "divergent_count": report.divergent_count,
                "pending_review_count": report.pending_review_count,
                "validated_count": report.validated_count,
            },
            "raw_snapshots": [],
            "staging_clubs": [],
            "staging_players": [],
            "staging_matches": [],
            "staging_standings": [],
            "discrepancies": [d.to_row(result.run_id) for d in report.discrepancies],
            "error_logs": [],
        }

        for bundle in report.bundles:
            for snap in bundle.snapshots:
                staged_payload["raw_snapshots"].append(snap.to_row(result.run_id))
                result.snapshots_saved += 1

            for err in bundle.errors:
                staged_payload["error_logs"].append(err.to_row(result.run_id))
                result.errors_saved += 1

            for bucket_name, records in (
                ("staging_clubs", bundle.clubs),
                ("staging_players", bundle.players),
                ("staging_matches", bundle.matches),
                ("staging_standings", bundle.standings),
            ):
                for rec in records:
                    hist_key = f"{bucket_name}:{rec.source}:{rec.season}:{rec.dedupe_key}"
                    prev_hash = history.get(hist_key)
                    if prev_hash == rec.payload_hash:
                        result.staging_records_unchanged_skipped += 1
                        continue
                    if prev_hash is not None:
                        result.staging_records_versioned += 1
                    history[hist_key] = rec.payload_hash
                    staged_payload[bucket_name].append(rec.to_row(result.run_id))
                    result.staging_records_saved += 1

        result.discrepancies_saved = len(report.discrepancies)
        self._save_history(history)

        out_path = self.output_dir / f"staging_run_{season}.json"
        out_path.write_text(json.dumps(staged_payload, indent=2, ensure_ascii=False), encoding="utf-8")
        return result


class SupabasePostgRESTStorage:
    """
    Persists raw snapshots and staged records exclusively into `ingest_*` Supabase
    staging tables via PostgREST using `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

    Production tables and the `"sync-ligue1"` V6 Edge Function are NEVER touched.
    """

    STAGING_TABLES = (
        "ingest_runs",
        "ingest_raw_snapshots",
        "ingest_staging_clubs",
        "ingest_staging_players",
        "ingest_staging_matches",
        "ingest_staging_standings",
        "ingest_discrepancies",
        "ingest_error_logs",
    )

    def __init__(
        self,
        supabase_url: str | None = None,
        service_role_key: str | None = None,
        timeout_seconds: float = 15.0,
    ) -> None:
        self.supabase_url = (supabase_url or os.environ.get("SUPABASE_URL") or "").rstrip("/")
        self.service_role_key = service_role_key or os.environ.get("SUPABASE_SERVICE_ROLE_KEY") or ""
        self.timeout_seconds = timeout_seconds
        self._ssl_ctx = ssl.create_default_context()

    def is_configured(self) -> bool:
        return bool(self.supabase_url and self.service_role_key)

    def _request(
        self,
        method: str,
        path: str,
        *,
        payload: Any = None,
        prefer: str = "return=representation",
        api_key_override: str | None = None,
    ) -> Any:
        key = api_key_override if api_key_override is not None else self.service_role_key
        if not self.supabase_url or not key:
            raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in environment.")
        url = f"{self.supabase_url}/rest/v1/{path.lstrip('/')}"
        headers = {
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
            "Prefer": prefer,
        }
        data = json.dumps(payload, ensure_ascii=False, default=str).encode("utf-8") if payload is not None else None
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        with urllib.request.urlopen(req, timeout=self.timeout_seconds, context=self._ssl_ctx) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            if "count=exact" in prefer:
                content_range = resp.headers.get("Content-Range", "")
                return {"rows": json.loads(raw) if raw else [], "content_range": content_range}
            return json.loads(raw) if raw else None

    def check_table_access(self, table: str) -> dict[str, Any]:
        """Verify table existence and exact row count with service_role key."""
        try:
            res = self._request(
                "GET",
                f"{table}?select=id&limit=1",
                prefer="count=exact",
            )
            content_range = res.get("content_range", "")
            total = None
            if "/" in content_range:
                tail = content_range.split("/")[-1]
                if tail.isdigit():
                    total = int(tail)
            return {"table": table, "accessible": True, "row_count": total, "error": None}
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            return {"table": table, "accessible": False, "row_count": None, "error": f"HTTP {exc.code}: {err_body}"}
        except Exception as exc:
            return {"table": table, "accessible": False, "row_count": None, "error": f"{type(exc).__name__}: {exc}"}

    def check_anon_rls_blocked(self, publishable_key: str, table: str = "ingest_runs") -> dict[str, Any]:
        """Verify that anon/publishable client keys are blocked from reading staging tables."""
        try:
            self._request("GET", f"{table}?select=id&limit=1", api_key_override=publishable_key)
            return {"table": table, "blocked_for_anon": False, "status": 200, "detail": "Unexpected anon read allowed"}
        except urllib.error.HTTPError as exc:
            return {
                "table": table,
                "blocked_for_anon": exc.code in {401, 403},
                "status": exc.code,
                "detail": exc.read().decode("utf-8", errors="replace")[:200],
            }
        except Exception as exc:
            return {"table": table, "blocked_for_anon": False, "status": None, "detail": type(exc).__name__}

    def check_all_anon_rls_blocked(self, publishable_key: str) -> dict[str, Any]:
        """Verify RLS + SQL grants deny anon access on all 8 ingest_* staging tables."""
        per_table = [self.check_anon_rls_blocked(publishable_key, table=t) for t in self.STAGING_TABLES]
        return {
            "all_blocked_for_anon": all(item["blocked_for_anon"] for item in per_table),
            "tables": per_table,
        }

    def check_promotion_gate_readonly(self) -> dict[str, Any]:
        """Verify read-only can_promote_staging_record RPC refuses pending/divergent/rejected records."""
        try:
            res = self._request(
                "POST",
                "rpc/can_promote_staging_record",
                payload={
                    "p_entity_type": "player",
                    "p_dedupe_key": "__readonly_probe__",
                    "p_season": "2025-2026",
                    "p_validation_status": "pending",
                },
            )
            return {"gate_reachable": True, "blocks_pending_record": res is False}
        except urllib.error.HTTPError as exc:
            return {"gate_reachable": False, "blocks_pending_record": None, "status": exc.code}
        except Exception as exc:
            return {"gate_reachable": False, "blocks_pending_record": None, "error": type(exc).__name__}

    def _find_current_staging(
        self, table: str, source: str, season: str, dedupe_key: str
    ) -> dict[str, Any] | None:
        q = urllib.parse.urlencode(
            {
                "select": "id,payload_hash",
                "source": f"eq.{source}",
                "season": f"eq.{season}",
                "dedupe_key": f"eq.{dedupe_key}",
                "is_current": "eq.true",
                "limit": "1",
            }
        )
        rows = self._request("GET", f"{table}?{q}")
        return rows[0] if rows else None

    def _supersede_staging_row(self, table: str, row_id: str) -> None:
        q = urllib.parse.urlencode({"id": f"eq.{row_id}"})
        self._request(
            "PATCH",
            f"{table}?{q}",
            payload={"is_current": False, "superseded_at": utc_now_iso()},
            prefer="return=minimal",
        )

    def _stage_record_atomically(self, table: str, row: dict[str, Any]) -> str:
        """
        Prefer atomic PL/pgSQL RPC `ingest_stage_record` so superseding and inserting
        occur inside one Postgres transaction. Returns: 'unchanged_skipped' | 'versioned' | 'inserted'.
        """
        rpc_res = self._request(
            "POST",
            "rpc/ingest_stage_record",
            payload={"p_table_name": table, "p_record": row},
        )
        if isinstance(rpc_res, dict) and rpc_res.get("action") in {
            "unchanged_skipped",
            "versioned",
            "inserted",
        }:
            return str(rpc_res["action"])
        raise RuntimeError(f"Unexpected ingest_stage_record response for {table}")

    def persist_report(self, report: ReconciliationReport, season: str) -> PersistResult:
        result = PersistResult(run_id=None)
        if not self.is_configured():
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    stage="storage",
                    error_type="SupabaseCredentialsMissing",
                    error_message="SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured.",
                )
            )
            return result

        try:
            # 1. Create ingest_run
            run_rows = self._request(
                "POST",
                "ingest_runs",
                payload={
                    "competition_slug": "ligue-1-ci",
                    "season": season,
                    "source": ",".join(b.source for b in report.bundles),
                    "provider_mode": "scraper",
                    "status": "running",
                },
            )
            run_id = run_rows[0]["id"] if run_rows else None
            result.run_id = run_id

            snapshot_id_by_hash: dict[tuple[str, str], str] = {}

            # 2. Save raw snapshots BEFORE normalized records
            for bundle in report.bundles:
                for snap in bundle.snapshots:
                    inserted = self._request("POST", "ingest_raw_snapshots", payload=snap.to_row(run_id))
                    if inserted:
                        snapshot_id_by_hash[(snap.source, snap.content_hash)] = inserted[0]["id"]
                        result.snapshots_saved += 1

                # 3. Persist normalized staging entities via atomic transactional RPC
                for table, records in (
                    ("ingest_staging_clubs", bundle.clubs),
                    ("ingest_staging_players", bundle.players),
                    ("ingest_staging_matches", bundle.matches),
                    ("ingest_staging_standings", bundle.standings),
                ):
                    for rec in records:
                        snap_id = snapshot_id_by_hash.get((bundle.source, rec.raw_snapshot_hash or ""))
                        row = rec.to_row(run_id=run_id, raw_snapshot_id=snap_id)
                        action = self._stage_record_atomically(table, row)
                        if action == "unchanged_skipped":
                            result.staging_records_unchanged_skipped += 1
                        elif action == "versioned":
                            result.staging_records_versioned += 1
                            result.staging_records_saved += 1
                        else:
                            result.staging_records_saved += 1

                for err in bundle.errors:
                    self._request("POST", "ingest_error_logs", payload=err.to_row(run_id))
                    result.errors_saved += 1

            # 4. Save cross-source discrepancies (blocks auto-publication)
            for diff in report.discrepancies:
                self._request("POST", "ingest_discrepancies", payload=diff.to_row(run_id))
                result.discrepancies_saved += 1

            # 5. Finalize ingest_run
            final_status = (
                "completed_with_warnings"
                if (result.discrepancies_saved > 0 or result.errors_saved > 0)
                else "completed"
            )
            if run_id:
                q = urllib.parse.urlencode({"id": f"eq.{run_id}"})
                self._request(
                    "PATCH",
                    f"ingest_runs?{q}",
                    payload={
                        "status": final_status,
                        "finished_at": utc_now_iso(),
                        "raw_snapshots_count": result.snapshots_saved,
                        "staged_records_count": result.staging_records_saved,
                        "discrepancies_count": result.discrepancies_saved,
                        "errors_count": result.errors_saved,
                    },
                    prefer="return=minimal",
                )
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="replace")
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    url=self.supabase_url,
                    stage="storage",
                    error_type=f"HTTP{exc.code}",
                    error_message=err_body or str(exc.reason),
                    retryable=exc.code in {429, 500, 502, 503, 504},
                )
            )
        except Exception as exc:
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    url=self.supabase_url,
                    stage="storage",
                    error_type=type(exc).__name__,
                    error_message=str(exc),
                )
            )

        return result
