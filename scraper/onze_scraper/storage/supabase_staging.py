"""Staging storage adapters for Supabase PostgREST (`ingest_*` tables) and local dry-run JSON."""

from __future__ import annotations

import io
import json
import os
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from onze_scraper.canonical import compute_payload_hash, compute_sha256
from onze_scraper.contracts import (
    CollectionBundle,
    ConcurrentPipelineRunError,
    DiscrepancyRecord,
    ErrorLogRecord,
    utc_now_iso,
)
from onze_scraper.editorial_decisions import is_editorial_discrepancy_protected
from onze_scraper.reconciliation import ReconciliationReport


@dataclass(slots=True)
class PersistResult:
    run_id: str | None
    run_status: str = "unconfirmed"
    run_status_confirmed: bool = False
    snapshots_saved: int = 0
    staging_records_saved: int = 0
    staging_records_unchanged_skipped: int = 0
    staging_records_versioned: int = 0
    staging_records_superseded_orphans: int = 0
    discrepancies_saved: int = 0
    discrepancies_unchanged_skipped: int = 0
    discrepancies_reopened: int = 0
    discrepancies_editorial_protected_skipped: int = 0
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
        self._discrepancy_state_file = self.output_dir / "discrepancies_state.json"

    def lock_scope(self, season: str) -> str:
        return compute_sha256(f"local:{self.output_dir.resolve()}:{season}")

    def _load_history(self) -> dict[str, str]:
        if self._history_file.exists():
            return json.loads(self._history_file.read_text(encoding="utf-8"))
        return {}

    def _save_history(self, index: dict[str, str]) -> None:
        self._history_file.write_text(json.dumps(index, indent=2, ensure_ascii=False), encoding="utf-8")

    def _load_discrepancy_events(self) -> list[dict[str, Any]]:
        if self._discrepancy_state_file.exists():
            data = json.loads(self._discrepancy_state_file.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data
        return []

    def _save_discrepancy_events(self, events: list[dict[str, Any]]) -> None:
        self._discrepancy_state_file.write_text(
            json.dumps(events, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    def persist_report(self, report: ReconciliationReport, season: str) -> PersistResult:
        result = PersistResult(run_id=f"dryrun-{utc_now_iso()}")
        history = self._load_history()
        existing_events = self._load_discrepancy_events()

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
                "anomalies_count": getattr(report, "anomalies_count", 0),
                "season_summary": getattr(report, "season_summary", {}),
                "source_outcomes": report.source_outcomes,
                "freshness_summary": getattr(report, "freshness_summary", {}),
                "cadence_summary": getattr(report, "cadence_summary", {}),
                "alerts": getattr(report, "alerts", []),
            },
            "raw_snapshots": [],
            "staging_clubs": [],
            "staging_players": [],
            "staging_matches": [],
            "staging_standings": [],
            "discrepancies": [],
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

        # Deduplicate open discrepancies, protect editorial arbitrations, and reopen generic resolved ones
        for diff in report.discrepancies:
            d_key = diff.deduplication_key()
            matching = [e for e in existing_events if e.get("discrepancy_key") == d_key]
            if any(e.get("resolution_status") == "open" for e in matching):
                result.discrepancies_unchanged_skipped += 1
                continue
            if is_editorial_discrepancy_protected(diff, matching) is not None:
                result.discrepancies_editorial_protected_skipped += 1
                result.discrepancies_unchanged_skipped += 1
                continue

            row = diff.to_row(result.run_id)
            row["resolution_status"] = "open"
            event_id = compute_sha256(f"{d_key}:{result.run_id}:{len(existing_events)}")[:24]
            row["id"] = event_id
            row["discrepancy_key"] = d_key
            if matching:
                prev = matching[-1]
                row["reopened_from_id"] = prev.get("id")
                row["resolution_notes"] = (
                    f"Reopened reoccurring discrepancy (previous_event_id={prev.get('id')}, "
                    f"previous_status={prev.get('resolution_status')}, "
                    f"resolved_at={prev.get('resolved_at')}, resolved_by={prev.get('resolved_by')})"
                )
                result.discrepancies_reopened += 1

            existing_events.append(row)
            staged_payload["discrepancies"].append(row)
            result.discrepancies_saved += 1

        self._save_history(history)
        self._save_discrepancy_events(existing_events)

        out_path = self.output_dir / f"staging_run_{season}.json"
        out_path.write_text(json.dumps(staged_payload, indent=2, ensure_ascii=False), encoding="utf-8")
        result.run_status = (
            "completed_with_warnings"
            if (result.discrepancies_saved > 0 or result.errors_saved > 0)
            else "completed"
        )
        result.run_status_confirmed = True
        return result


class SupabasePostgRESTStorage:
    """
    Persists raw snapshots and staged records exclusively into `ingest_*` Supabase
    staging tables via PostgREST using `STAGING_SUPABASE_URL` and `STAGING_SUPABASE_SERVICE_ROLE_KEY`.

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
        self.supabase_url = (supabase_url or os.environ.get("STAGING_SUPABASE_URL") or "").rstrip("/")
        self.service_role_key = service_role_key or os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or ""
        self.timeout_seconds = timeout_seconds
        self._ssl_ctx = ssl.create_default_context()

    def lock_scope(self, season: str) -> str:
        return compute_sha256(f"supabase:{self.supabase_url}:{season}")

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
            raise RuntimeError(
                "STAGING_SUPABASE_URL and STAGING_SUPABASE_SERVICE_ROLE_KEY must be set in environment."
            )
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

    @staticmethod
    def _safe_read_http_error(exc: urllib.error.HTTPError) -> str:
        try:
            return exc.read().decode("utf-8", errors="replace")
        except Exception as read_exc:
            return f"{exc.reason} (body unread: {type(read_exc).__name__})"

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
            err_body = self._safe_read_http_error(exc)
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
                "detail": self._safe_read_http_error(exc)[:200],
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

    def _fetch_current_table_index(
        self, table: str, source: str, season: str
    ) -> dict[str, dict[str, Any]]:
        index: dict[str, dict[str, Any]] = {}
        page_size = 1000
        offset = 0
        while True:
            q = urllib.parse.urlencode(
                {
                    "select": (
                        "id,dedupe_key,payload_hash,validation_status,"
                        "season_verified,detected_season,quarantine_reason"
                    ),
                    "source": f"eq.{source}",
                    "season": f"eq.{season}",
                    "is_current": "eq.true",
                    "order": "id.asc",
                    "limit": str(page_size),
                    "offset": str(offset),
                }
            )
            batch = self._request("GET", f"{table}?{q}") or []
            for row in batch:
                d_key = row.get("dedupe_key")
                if d_key:
                    index[str(d_key)] = row
            if len(batch) < page_size:
                break
            offset += page_size
        return index

    @staticmethod
    def _governance_state_hash(base_payload_hash: str, row: dict[str, Any]) -> str:
        return compute_payload_hash(
            {
                "base_payload_hash": base_payload_hash,
                "validation_status": row.get("validation_status"),
                "season_verified": bool(row.get("season_verified", False)),
                "detected_season": row.get("detected_season"),
                "quarantine_reason": row.get("quarantine_reason"),
            }
        )

    @classmethod
    def _resolve_effective_payload_hash(
        cls, row: dict[str, Any], existing_row: dict[str, Any] | None
    ) -> str:
        raw_hash = str(row["payload_hash"])
        if existing_row is None:
            return raw_hash
        gov_hash = cls._governance_state_hash(raw_hash, row)
        existing_hash = existing_row.get("payload_hash")
        existing_gov = (
            existing_row.get("validation_status"),
            bool(existing_row.get("season_verified", False)),
            existing_row.get("detected_season"),
            existing_row.get("quarantine_reason"),
        )
        new_gov = (
            row.get("validation_status"),
            bool(row.get("season_verified", False)),
            row.get("detected_season"),
            row.get("quarantine_reason"),
        )
        if existing_hash == gov_hash and existing_gov == new_gov:
            return gov_hash
        if existing_gov != new_gov:
            return gov_hash
        return raw_hash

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

    def _persist_discrepancy(self, diff: DiscrepancyRecord, run_id: str | None) -> str:
        """
        Deduplicate identical open discrepancies by `discrepancy_key`, preserving all
        previously resolved rows, linking `reopened_from_id` on reoccurrence, and
        handling concurrent HTTP 409 conflicts safely without masking real errors.
        Returns: 'unchanged_skipped' | 'reopened' | 'inserted'.
        """
        d_key = diff.deduplication_key()
        q = urllib.parse.urlencode(
            {
                "select": (
                    "id,discrepancy_key,season,entity_type,dedupe_key,field_name,"
                    "primary_source,primary_value,secondary_source,secondary_value,"
                    "resolution_status,resolved_at,resolved_by,resolution_notes,detected_at,reopened_from_id"
                ),
                "discrepancy_key": f"eq.{d_key}",
                "order": "detected_at.desc",
            }
        )
        existing_rows = self._request("GET", f"ingest_discrepancies?{q}") or []
        matching = [
            r
            for r in existing_rows
            if r.get("discrepancy_key") == d_key
            or (
                r.get("discrepancy_key") is None
                and r.get("season") == diff.season
                and r.get("entity_type") == diff.entity_type
                and r.get("dedupe_key") == diff.dedupe_key
                and r.get("field_name") == diff.field_name
                and r.get("primary_source") == diff.primary_source
                and r.get("secondary_source") == diff.secondary_source
                and r.get("primary_value") == diff.primary_value
                and r.get("secondary_value") == diff.secondary_value
            )
        ]

        if any(r.get("resolution_status") == "open" for r in matching):
            return "unchanged_skipped"

        if is_editorial_discrepancy_protected(diff, matching) is not None:
            return "editorial_arbitrated_skipped"

        payload = diff.to_row(run_id)
        payload["discrepancy_key"] = d_key
        # Never automatically mark a discrepancy as resolved.
        payload["resolution_status"] = "open"

        action = "inserted"
        if matching:
            latest_resolved = max(
                matching,
                key=lambda r: (str(r.get("detected_at") or ""), str(r.get("id") or "")),
            )
            payload["reopened_from_id"] = latest_resolved.get("id")
            payload["resolution_notes"] = (
                f"Reopened reoccurring discrepancy (previous_event_id={latest_resolved.get('id')}, "
                f"previous_status={latest_resolved.get('resolution_status')}, "
                f"resolved_at={latest_resolved.get('resolved_at')}, "
                f"resolved_by={latest_resolved.get('resolved_by')})"
            )
            action = "reopened"

        try:
            self._request("POST", "ingest_discrepancies", payload=payload)
            return action
        except urllib.error.HTTPError as exc:
            err_body = self._safe_read_http_error(exc)
            if exc.code == 409:
                check_q = urllib.parse.urlencode(
                    {
                        "select": "id,resolution_status",
                        "discrepancy_key": f"eq.{d_key}",
                        "resolution_status": "eq.open",
                        "limit": "1",
                    }
                )
                concurrent_open = self._request("GET", f"ingest_discrepancies?{check_q}") or []
                if any(r.get("resolution_status") == "open" for r in concurrent_open):
                    return "unchanged_skipped"
            raise urllib.error.HTTPError(
                exc.url,
                exc.code,
                f"{exc.reason}: {err_body}" if err_body else str(exc.reason),
                exc.headers,
                io.BytesIO(err_body.encode("utf-8")),
            ) from exc

    def _finalize_failed_run(
        self,
        run_id: str,
        result: PersistResult,
        error_summary: str,
    ) -> None:
        """Best-effort update of an already-created `ingest_runs` row to `status='failed'`."""
        try:
            q = urllib.parse.urlencode({"id": f"eq.{run_id}"})
            self._request(
                "PATCH",
                f"ingest_runs?{q}",
                payload={
                    "status": "failed",
                    "finished_at": utc_now_iso(),
                    "raw_snapshots_count": result.snapshots_saved,
                    "staged_records_count": result.staging_records_saved,
                    "discrepancies_count": result.discrepancies_saved,
                    "errors_count": result.errors_saved,
                    "metadata": {"failure_error": error_summary[:500]},
                },
                prefer="return=minimal",
            )
            result.run_status = "failed"
            result.run_status_confirmed = True
        except Exception as close_exc:
            result.run_status = "unconfirmed"
            result.run_status_confirmed = False
            close_msg = f"{type(close_exc).__name__}: {close_exc}"
            if isinstance(close_exc, urllib.error.HTTPError):
                body = self._safe_read_http_error(close_exc)
                close_msg = f"HTTP {close_exc.code}: {body or close_exc.reason}"
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    url=self.supabase_url,
                    stage="storage",
                    error_type="RunCloseFailed",
                    error_message=f"Failed to mark ingest_run {run_id} as failed: {close_msg}",
                )
            )

    def persist_report(self, report: ReconciliationReport, season: str) -> PersistResult:
        result = PersistResult(run_id=None, run_status="unconfirmed", run_status_confirmed=False)
        if not self.is_configured():
            result.run_status = "failed"
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    stage="storage",
                    error_type="SupabaseCredentialsMissing",
                    error_message="SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY not configured.",
                )
            )
            return result

        canonical_source = ",".join(sorted({b.source for b in report.bundles if b.source})) or "unknown"
        run_id: str | None = None

        # 1. Create ingest_run (HTTP 409 -> explicit active run lock concurrency error)
        try:
            run_rows = self._request(
                "POST",
                "ingest_runs",
                payload={
                    "competition_slug": "ligue-1-ci",
                    "season": season,
                    "source": canonical_source,
                    "provider_mode": "scraper",
                    "status": "running",
                },
            )
            run_id = run_rows[0]["id"] if run_rows else None
            result.run_id = run_id
            result.run_status = "running"
        except urllib.error.HTTPError as exc:
            err_body = self._safe_read_http_error(exc)
            if exc.code == 409:
                raise ConcurrentPipelineRunError(
                    f"Active remote ingest_run conflict for season '{season}' ({canonical_source}): {err_body or exc.reason}"
                ) from exc
            result.run_status = "failed"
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
            return result
        except Exception as exc:
            result.run_status = "failed"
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

        try:
            snapshot_id_by_hash: dict[tuple[str, str], str] = {}

            # 2. Save raw snapshots BEFORE normalized records
            for bundle in report.bundles:
                for snap in bundle.snapshots:
                    inserted = self._request("POST", "ingest_raw_snapshots", payload=snap.to_row(run_id))
                    if inserted:
                        snapshot_id_by_hash[(snap.source, snap.content_hash)] = inserted[0]["id"]
                        result.snapshots_saved += 1

                bundle_clean_for_retirement = (
                    bundle.season_verification_status != "contradictory"
                    and not any(err.stage in {"robots", "fetch", "parse"} for err in bundle.errors)
                )

                # 3. Persist normalized staging entities via atomic transactional RPC
                for table, records in (
                    ("ingest_staging_clubs", bundle.clubs),
                    ("ingest_staging_players", bundle.players),
                    ("ingest_staging_matches", bundle.matches),
                    ("ingest_staging_standings", bundle.standings),
                ):
                    if not records:
                        continue
                    existing_index = self._fetch_current_table_index(table, bundle.source, season)
                    emitted_keys: set[str] = set()
                    for rec in records:
                        emitted_keys.add(rec.dedupe_key)
                        snap_id = snapshot_id_by_hash.get((bundle.source, rec.raw_snapshot_hash or ""))
                        row = rec.to_row(run_id=run_id, raw_snapshot_id=snap_id)
                        if table == "ingest_staging_players" and row.get("date_of_birth") is not None:
                            dob_val = str(row["date_of_birth"]).strip()[:10]
                            if not re.match(r"^(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$", dob_val):
                                row["date_of_birth"] = None
                            else:
                                row["date_of_birth"] = dob_val
                        row["payload_hash"] = self._resolve_effective_payload_hash(
                            row, existing_index.get(rec.dedupe_key)
                        )
                        action = self._stage_record_atomically(table, row)
                        if action == "unchanged_skipped":
                            result.staging_records_unchanged_skipped += 1
                        elif action == "versioned":
                            result.staging_records_versioned += 1
                            result.staging_records_saved += 1
                        else:
                            result.staging_records_saved += 1

                    # Non-destructively supersede orphaned active rows ONLY after a clean full-source sweep
                    if bundle_clean_for_retirement:
                        for orphan_key, orphan_row in existing_index.items():
                            if orphan_key not in emitted_keys and orphan_row.get("id"):
                                self._supersede_staging_row(table, str(orphan_row["id"]))
                                result.staging_records_superseded_orphans += 1

                for err in bundle.errors:
                    self._request("POST", "ingest_error_logs", payload=err.to_row(run_id))
                    result.errors_saved += 1

            # 4. Save cross-source discrepancies with deduplication & reopen traceability
            for diff in report.discrepancies:
                action = self._persist_discrepancy(diff, run_id)
                if action == "unchanged_skipped":
                    result.discrepancies_unchanged_skipped += 1
                elif action == "editorial_arbitrated_skipped":
                    result.discrepancies_editorial_protected_skipped += 1
                    result.discrepancies_unchanged_skipped += 1
                elif action == "reopened":
                    result.discrepancies_reopened += 1
                    result.discrepancies_saved += 1
                else:
                    result.discrepancies_saved += 1

            # 5. Finalize ingest_run and confirm final status only after PATCH succeeds
            final_status = (
                "completed_with_warnings"
                if (result.discrepancies_saved > 0 or result.errors_saved > 0)
                else "completed"
            )
            if run_id:
                q = urllib.parse.urlencode({"id": f"eq.{run_id}"})
                run_patch: dict[str, Any] = {
                    "status": final_status,
                    "finished_at": utc_now_iso(),
                    "raw_snapshots_count": result.snapshots_saved,
                    "staged_records_count": result.staging_records_saved,
                    "discrepancies_count": result.discrepancies_saved,
                    "errors_count": result.errors_saved,
                }
                if (
                    report.source_outcomes
                    or report.duplicates_collapsed
                    or getattr(report, "season_summary", None)
                    or getattr(report, "anomalies_count", 0)
                    or getattr(report, "freshness_summary", None)
                    or getattr(report, "cadence_summary", None)
                    or getattr(report, "alerts", None)
                ):
                    run_patch["metadata"] = {
                        "source_outcomes": report.source_outcomes,
                        "duplicates_collapsed": report.duplicates_collapsed,
                        "anomalies_count": getattr(report, "anomalies_count", 0),
                        "season_summary": getattr(report, "season_summary", {}),
                        "freshness_summary": getattr(report, "freshness_summary", {}),
                        "cadence_summary": getattr(report, "cadence_summary", {}),
                        "alerts": getattr(report, "alerts", []),
                    }
                self._request(
                    "PATCH",
                    f"ingest_runs?{q}",
                    payload=run_patch,
                    prefer="return=minimal",
                )
                result.run_status = final_status
                result.run_status_confirmed = True
            else:
                result.run_status = "unconfirmed"
                result.run_status_confirmed = False
                result.storage_errors.append(
                    ErrorLogRecord(
                        source="supabase_staging",
                        url=self.supabase_url,
                        stage="storage",
                        error_type="RunIdMissing",
                        error_message="ingest_runs insert did not return a run_id; run status unconfirmed.",
                    )
                )
        except urllib.error.HTTPError as exc:
            err_body = self._safe_read_http_error(exc)
            initial_msg = err_body or str(exc.reason)
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    url=self.supabase_url,
                    stage="storage",
                    error_type=f"HTTP{exc.code}",
                    error_message=initial_msg,
                    retryable=exc.code in {429, 500, 502, 503, 504},
                )
            )
            if run_id:
                self._finalize_failed_run(run_id, result, f"HTTP {exc.code}: {initial_msg}")
            else:
                result.run_status = "failed"
                result.run_status_confirmed = False
        except Exception as exc:
            initial_msg = f"{type(exc).__name__}: {exc}"
            result.storage_errors.append(
                ErrorLogRecord(
                    source="supabase_staging",
                    url=self.supabase_url,
                    stage="storage",
                    error_type=type(exc).__name__,
                    error_message=str(exc),
                )
            )
            if run_id:
                self._finalize_failed_run(run_id, result, initial_msg)
            else:
                result.run_status = "failed"
                result.run_status_confirmed = False
        except BaseException as exc:
            if run_id:
                self._finalize_failed_run(run_id, result, f"{type(exc).__name__}: {exc}")
            raise

        return result
