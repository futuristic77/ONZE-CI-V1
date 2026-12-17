"""Orchestrator pipeline and CLI entrypoint for ONZE CI Ligue 1 staging ingestion."""

from __future__ import annotations

import argparse
import errno
import fcntl
import json
import os
import sys
import tempfile
from pathlib import Path
from typing import Any, Sequence

from onze_scraper.canonical import compute_sha256
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.api_football import ApiFootballControlCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.club_sites import ClubSiteConfig, ClubSitesCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import ConcurrentPipelineRunError, SportsDataProvider, utc_now_iso
from onze_scraper.editorial_decisions import APPROVED_EDITORIAL_DECISIONS, EditorialDecision
from onze_scraper.env_loader import load_server_env
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.reconciliation import ReconciliationReport, reconcile_bundles
from onze_scraper.storage.supabase_staging import (
    LocalJsonStagingStorage,
    PersistResult,
    StagingStorage,
    SupabasePostgRESTStorage,
)


class PipelineRunLock:
    """
    Host-local non-blocking advisory lock (`fcntl.flock`) preventing concurrent
    local runs for the same `(storage_scope, season)` without altering remote SQL.

    Note: Cross-host distributed locking requires a remote PostgreSQL advisory lock
    or lease table (documented in proposed-only migration, not applied here).
    """

    def __init__(
        self,
        scope_key: str,
        *,
        season: str = "",
        lock_dir: str | Path | None = None,
    ) -> None:
        self.scope_key = scope_key
        self.season = season
        base_dir = Path(lock_dir) if lock_dir is not None else Path(tempfile.gettempdir()) / "onze-ci-locks"
        base_dir.mkdir(parents=True, exist_ok=True)
        digest = compute_sha256(f"{scope_key}:{season}")[:24]
        self.lock_path = base_dir / f"onze_pipeline_{digest}.lock"
        self._fp: Any = None

    def __enter__(self) -> "PipelineRunLock":
        fp = open(self.lock_path, "a+", encoding="utf-8")
        try:
            fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            fp.close()
            if exc.errno in {errno.EAGAIN, errno.EACCES}:
                raise ConcurrentPipelineRunError(
                    f"Concurrent ONZE CI pipeline run blocked by local lock {self.lock_path}"
                ) from exc
            raise
        fp.seek(0)
        fp.truncate(0)
        fp.write(
            json.dumps(
                {
                    "pid": os.getpid(),
                    "scope_key": self.scope_key,
                    "season": self.season,
                    "acquired_at": utc_now_iso(),
                }
            )
            + "\n"
        )
        fp.flush()
        self._fp = fp
        return self

    def __exit__(self, exc_type: object, exc: object, tb: object) -> None:
        if self._fp is not None:
            try:
                fcntl.flock(self._fp.fileno(), fcntl.LOCK_UN)
            finally:
                self._fp.close()
                self._fp = None


class Ligue1IngestionPipeline:
    """
    Coordinates independent Ligue 1 collectors (or any SportsDataProvider),
    runs deduplication and cross-source discrepancy checks, and writes ONLY
    to the Supabase staging area (or local JSON in dry-run mode).
    """

    def __init__(
        self,
        providers: list[SportsDataProvider],
        storage: StagingStorage,
        *,
        enable_run_lock: bool = True,
        lock_dir: str | Path | None = None,
        editorial_decisions: Sequence[EditorialDecision] | None = APPROVED_EDITORIAL_DECISIONS,
    ) -> None:
        self.providers = providers
        self.storage = storage
        self.enable_run_lock = enable_run_lock
        self.lock_dir = lock_dir
        self.editorial_decisions = editorial_decisions

    def _resolve_lock_scope(self, season: str) -> str:
        if hasattr(self.storage, "lock_scope"):
            return str(self.storage.lock_scope(season))
        return compute_sha256(f"{type(self.storage).__name__}:{season}")

    def run(self, season: str) -> tuple[ReconciliationReport, PersistResult]:
        if not self.enable_run_lock:
            bundles = [provider.collect(season) for provider in self.providers]
            report = reconcile_bundles(
                bundles,
                auto_validate_uncontested=False,
                editorial_decisions=self.editorial_decisions,
            )
            persist_result = self.storage.persist_report(report, season)
            return report, persist_result

        scope = self._resolve_lock_scope(season)
        with PipelineRunLock(scope, season=season, lock_dir=self.lock_dir):
            bundles = [provider.collect(season) for provider in self.providers]
            report = reconcile_bundles(
                bundles,
                auto_validate_uncontested=False,
                editorial_decisions=self.editorial_decisions,
            )
            persist_result = self.storage.persist_report(report, season)
            return report, persist_result


def build_default_providers(
    *,
    include_api_football: bool = False,
    include_asec: bool = False,
    include_extended_afad: bool = False,
    afad_club_match_urls: list[str] | None = None,
    club_configs: list[ClubSiteConfig] | None = None,
    http_client: PoliteHttpClient | None = None,
) -> list[SportsDataProvider]:
    client = http_client or PoliteHttpClient()
    afad_collector = AfadCollector(
        http_client=client,
        standings_url="https://afad.ci/classement/classement-ligue1/" if include_extended_afad else None,
        club_match_urls=afad_club_match_urls,
    )
    providers: list[SportsDataProvider] = [
        TennamicCollector(http_client=client),
        afad_collector,
    ]
    if include_asec:
        providers.append(AsecCollector(http_client=client))
    if club_configs:
        providers.append(ClubSitesCollector(club_configs=club_configs, http_client=client))
    if include_api_football:
        providers.append(ApiFootballControlCollector(http_client=client))
    return providers


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="ONZE CI Ligue 1 staging scraping pipeline")
    parser.add_argument("--season", default="2025-2026", help="Target Ligue 1 season label")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Write raw snapshots and staging records to local JSON instead of Supabase",
    )
    parser.add_argument(
        "--write",
        action="store_true",
        help="Persist collected records into isolated Supabase STAGING (requires --confirm-isolated-staging)",
    )
    parser.add_argument(
        "--confirm-isolated-staging",
        action="store_true",
        help="Confirm STAGING_SUPABASE_* targets the isolated STAGING project and never Production",
    )
    parser.add_argument(
        "--dry-run-dir",
        default="scraper/.staging-dry-run",
        help="Output folder for --dry-run JSON artifacts",
    )
    parser.add_argument(
        "--include-api-football",
        action="store_true",
        help="Also run API-Football as secondary control source (requires APIFOOTBALL_API_KEY)",
    )
    parser.add_argument(
        "--alias-file",
        default=None,
        help="Optional path to local JSON file containing approved dynamic club aliases",
    )
    args = parser.parse_args(argv)

    load_server_env(candidate_files=(".env.staging", ".env.server", ".env.local"))
    if args.dry_run and args.write:
        print(
            json.dumps({"error": "--dry-run and --write cannot be combined."}),
            file=sys.stderr,
        )
        return 2

    if not args.dry_run and not args.write:
        print(
            json.dumps(
                {
                    "error": "Explicit mode required: pass --dry-run for local JSON or --write --confirm-isolated-staging for STAGING persistence."
                }
            ),
            file=sys.stderr,
        )
        return 2

    if args.dry_run:
        storage: StagingStorage = LocalJsonStagingStorage(Path(args.dry_run_dir))
    else:
        if not args.confirm_isolated_staging:
            print(
                json.dumps(
                    {
                        "error": "Refusing --write without --confirm-isolated-staging flag."
                    }
                ),
                file=sys.stderr,
            )
            return 2

        from onze_scraper.run_staging_postgres_validation import verify_staging_rest_isolation

        iso_ok, iso_errors, _ = verify_staging_rest_isolation(os.environ)
        if not iso_ok:
            print(
                json.dumps(
                    {
                        "error": "STAGING isolation check failed; refusing --write.",
                        "isolation_errors": iso_errors,
                    }
                ),
                file=sys.stderr,
            )
            return 2

        sb_storage = SupabasePostgRESTStorage(
            supabase_url=os.environ.get("STAGING_SUPABASE_URL"),
            service_role_key=os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY"),
        )
        if not sb_storage.is_configured():
            print(
                json.dumps(
                    {
                        "error": "STAGING_SUPABASE_URL and STAGING_SUPABASE_SERVICE_ROLE_KEY are required for --write."
                    }
                ),
                file=sys.stderr,
            )
            return 2
        storage = sb_storage

    from onze_scraper.anomalies import detect_anomalies
    from onze_scraper.canonical import (
        build_runtime_alias_registry,
        load_approved_aliases_from_json,
        load_approved_aliases_from_server,
    )

    dynamic_rules = ()
    if args.alias_file:
        dynamic_rules = load_approved_aliases_from_json(args.alias_file)
    elif os.environ.get("ONZE_APPROVED_ALIASES_URL"):
        try:
            dynamic_rules = load_approved_aliases_from_server(
                os.environ["ONZE_APPROVED_ALIASES_URL"],
                collector_token=os.environ.get("ONZE_INTERNAL_COLLECTOR_TOKEN"),
            )
        except Exception:
            dynamic_rules = ()
    alias_registry = build_runtime_alias_registry(dynamic_rules)

    providers = build_default_providers(include_api_football=args.include_api_football)

    pipeline = Ligue1IngestionPipeline(providers=providers, storage=storage)
    try:
        report, persist = pipeline.run(args.season)
    except ConcurrentPipelineRunError as exc:
        print(json.dumps({"error": str(exc), "error_type": "ConcurrentPipelineRunError"}), file=sys.stderr)
        return 3

    anomalies = detect_anomalies(
        report.bundles,
        report,
        requested_season=args.season,
        registry=alias_registry,
    )

    summary = {
        "season": args.season,
        "dry_run": args.dry_run,
        "run_id": persist.run_id,
        "run_status": persist.run_status,
        "run_status_confirmed": persist.run_status_confirmed,
        "dynamic_aliases_loaded": len(dynamic_rules),
        "snapshots_saved": persist.snapshots_saved,
        "staging_records_saved": persist.staging_records_saved,
        "staging_records_unchanged_skipped": persist.staging_records_unchanged_skipped,
        "staging_records_versioned": persist.staging_records_versioned,
        "staging_records_superseded_orphans": persist.staging_records_superseded_orphans,
        "duplicates_collapsed": report.duplicates_collapsed,
        "discrepancies_detected": len(report.discrepancies),
        "anomalies_detected": len(anomalies),
        "discrepancies_saved": persist.discrepancies_saved,
        "discrepancies_unchanged_skipped": persist.discrepancies_unchanged_skipped,
        "discrepancies_reopened": persist.discrepancies_reopened,
        "rejected_records": report.rejected_count,
        "divergent_records": report.divergent_count,
        "pending_review_records": report.pending_review_count,
        "errors_logged": sum(len(b.errors) for b in report.bundles),
        "storage_errors": len(persist.storage_errors),
        "storage_error_summaries": [
            {
                "source": err.source,
                "stage": err.stage,
                "error_type": err.error_type,
                "error_message": (err.error_message or "")[:200],
            }
            for err in persist.storage_errors
        ],
    }
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    if persist.storage_errors or not persist.run_status_confirmed:
        return 1
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
