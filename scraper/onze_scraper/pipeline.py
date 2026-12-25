"""Orchestrator pipeline and CLI entrypoint for ONZE CI Ligue 1 staging ingestion."""

from __future__ import annotations

import argparse
import errno
import fcntl
import json
import os
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Sequence

from onze_scraper.canonical import compute_sha256
from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.api_football import ApiFootballControlCollector
from onze_scraper.collectors.asec import AsecCollector
from onze_scraper.collectors.club_sites import (
    ClubSiteConfig,
    ClubSitesCollector,
    DEFAULT_VERIFIED_CLUB_SITE_CONFIGS,
)
from onze_scraper.collectors.gsa import GsaCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import (
    CollectionBundle,
    ConcurrentPipelineRunError,
    ErrorLogRecord,
    SourceCollectionOutcome,
    SportsDataProvider,
    ValidationStatus,
    resolve_season_status,
    utc_now_iso,
)
from onze_scraper.editorial_decisions import (
    APPROVED_EDITORIAL_DECISIONS,
    EditorialDecision,
    load_active_editorial_decisions_from_postgrest,
)
from onze_scraper.env_loader import load_server_env
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.reconciliation import ReconciliationReport, reconcile_bundles
from onze_scraper.scheduler import (
    AdaptiveRefreshScheduler,
    DEFAULT_CADENCE_POLICIES,
)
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
        scheduler: AdaptiveRefreshScheduler | None = None,
    ) -> None:
        self.providers = providers
        self.storage = storage
        self.enable_run_lock = enable_run_lock
        self.lock_dir = lock_dir
        self.editorial_decisions = editorial_decisions
        self.scheduler = scheduler

    def _resolve_lock_scope(self, season: str) -> str:
        if hasattr(self.storage, "lock_scope"):
            return str(self.storage.lock_scope(season))
        return compute_sha256(f"{type(self.storage).__name__}:{season}")

    @staticmethod
    def build_source_outcome(bundle: CollectionBundle, duration_ms: float) -> SourceCollectionOutcome:
        all_records = [*bundle.clubs, *bundle.players, *bundle.matches, *bundle.standings]
        records_count = len(all_records)
        collected_count = records_count
        rejected_count = sum(1 for r in all_records if r.validation_status == ValidationStatus.REJECTED)
        normalized_count = sum(1 for r in all_records if r.validation_status != ValidationStatus.REJECTED)
        unverified_count = sum(1 for r in all_records if not getattr(r, "season_verified", False))
        verified_season_count = 0
        inferred_season_count = 0
        unknown_season_count = 0
        conflicting_season_count = 0
        for rec in all_records:
            st = resolve_season_status(rec)
            if st == "verified":
                verified_season_count += 1
            elif st == "inferred":
                inferred_season_count += 1
            elif st == "conflicting":
                conflicting_season_count += 1
            else:
                unknown_season_count += 1

        error_types = sorted({e.error_type for e in bundle.errors if e.error_type})
        urls_attempted = sorted(
            {
                u
                for u in (
                    [s.url for s in bundle.snapshots]
                    + [e.url for e in bundle.errors if e.url]
                )
                if u
            }
        )
        http_status = bundle.snapshots[-1].http_status if bundle.snapshots else None
        robots_blocked = any(
            e.stage == "robots" or e.error_type.startswith("Robots")
            for e in bundle.errors
        )
        robots_allowed: bool | None = False if robots_blocked else (True if bundle.snapshots else None)

        has_http_or_net_error = any(
            (e.stage in {"robots", "fetch"} and e.error_type != "ApiKeyNotConfigured")
            or (e.error_type.startswith("HTTP") or e.error_type in {"URLError", "TimeoutError", "NetworkError"})
            for e in bundle.errors
        )
        has_structure_missing = any(
            e.error_type.endswith("Missing") or e.error_type in {"SquadNotFound", "CollectorException"}
            for e in bundle.errors
        )
        has_parse_error = any(
            e.stage == "parse"
            and e.error_type not in {"SeasonUnverified", "SeasonInferredUnconfirmed", "SeasonMismatchQuarantine"}
            for e in bundle.errors
        )
        has_collect_crash = any(e.stage == "collect" for e in bundle.errors)

        if any(e.error_type == "ApiKeyNotConfigured" for e in bundle.errors) and records_count == 0:
            status = "skipped"
        elif (has_http_or_net_error or robots_blocked or has_collect_crash) and records_count == 0:
            status = "inaccessible"
        elif has_structure_missing and records_count == 0:
            status = "unknown_structure"
        elif has_parse_error and records_count == 0:
            status = "parse_error"
        elif (bundle.season_verification_status == "contradictory" or (records_count > 0 and rejected_count == records_count)):
            status = "rejected"
        elif records_count == 0:
            status = "empty"
        elif len(bundle.errors) > 0 or unverified_count > 0 or rejected_count > 0:
            status = "partial"
        else:
            status = "success"

        retry_count = 0
        source_published_at: str | None = None
        for snap in bundle.snapshots:
            hdrs = snap.response_headers or {}
            try:
                attempts_val = int(hdrs.get("x-onze-attempts", 1))
                if attempts_val > 1:
                    retry_count += attempts_val - 1
            except (TypeError, ValueError):
                pass
            if not source_published_at and hdrs.get("x-onze-source-published-at"):
                source_published_at = str(hdrs.get("x-onze-source-published-at"))

        freshness_status = "fresh" if status in {"success", "partial"} else ("unknown" if status == "skipped" else "stale")
        stale_after_seconds = DEFAULT_CADENCE_POLICIES["results"].stale_after_seconds

        return SourceCollectionOutcome(
            source=bundle.source,
            provider_mode=bundle.provider_mode,
            status=status,
            duration_ms=round(duration_ms, 1),
            http_status=http_status,
            robots_allowed=robots_allowed,
            urls_attempted=urls_attempted,
            snapshots_count=len(bundle.snapshots),
            records_count=records_count,
            collected_count=collected_count,
            normalized_count=normalized_count,
            rejected_count=rejected_count,
            unverified_count=unverified_count,
            verified_season_count=verified_season_count,
            inferred_season_count=inferred_season_count,
            unknown_season_count=unknown_season_count,
            conflicting_season_count=conflicting_season_count,
            errors_count=len(bundle.errors),
            error_types=error_types,
            season_verification_status=bundle.season_verification_status,
            season_governance_status=bundle.season_governance_status,
            retry_count=retry_count,
            freshness_status=freshness_status,
            source_published_at=source_published_at,
            last_success_at=utc_now_iso() if status in {"success", "partial"} else None,
            consecutive_failures=0 if status in {"success", "partial", "skipped"} else 1,
            stale_after_seconds=stale_after_seconds,
        )

    def _collect_isolated(self, season: str) -> tuple[list[CollectionBundle], dict[str, float]]:
        bundles: list[CollectionBundle] = []
        durations: dict[str, float] = {}
        for provider in self.providers:
            t0 = time.monotonic()
            try:
                bundle = provider.collect(season)
            except Exception as exc:
                bundle = CollectionBundle(
                    source=getattr(provider, "source_name", type(provider).__name__),
                    season=season,
                    provider_mode=getattr(provider, "provider_mode", "scraper"),
                )
                bundle.errors.append(
                    ErrorLogRecord(
                        source=bundle.source,
                        stage="collect",
                        error_type=f"Collector{type(exc).__name__}",
                        error_message=f"Isolated collector exception in {type(provider).__name__}: {exc}",
                        retryable=False,
                    )
                )
            durations[bundle.source] = (time.monotonic() - t0) * 1000.0
            bundles.append(bundle)
        return bundles, durations

    def _run_unlocked(self, season: str) -> tuple[ReconciliationReport, PersistResult]:
        from onze_scraper.anomalies import detect_anomalies

        bundles, durations = self._collect_isolated(season)
        report = reconcile_bundles(
            bundles,
            auto_validate_uncontested=False,
            editorial_decisions=self.editorial_decisions,
        )
        scheduler = self.scheduler or AdaptiveRefreshScheduler()
        outcomes: dict[str, dict[str, Any]] = {}
        for bundle in report.bundles:
            outcome = self.build_source_outcome(bundle, durations.get(bundle.source, 0.0))
            scope = "standings" if bundle.standings and not bundle.matches else ("players_stats" if bundle.players and not bundle.matches and not bundle.standings else "results")
            if outcome.status in {"success", "partial"}:
                st = scheduler.record_success(
                    bundle.source,
                    scope,
                    records_count=outcome.records_count,
                    http_status=outcome.http_status,
                    duration_ms=outcome.duration_ms,
                    freshness_status=outcome.freshness_status,
                )
            elif outcome.status != "skipped":
                err_msg = "; ".join(e.error_type for e in bundle.errors[:3]) or outcome.status
                st = scheduler.record_failure(
                    bundle.source,
                    scope,
                    err_msg,
                    http_status=outcome.http_status,
                    duration_ms=outcome.duration_ms,
                )
            else:
                st = scheduler.get_state(bundle.source, scope)
            outcome.last_success_at = st.last_success_at
            outcome.consecutive_failures = st.consecutive_failures
            outcome.freshness_status = st.freshness_status
            outcomes[bundle.source] = outcome.to_dict()
        report.source_outcomes = outcomes
        anomalies = detect_anomalies(report.bundles, report, requested_season=season)
        report.anomalies_count = len(anomalies)
        report.season_summary = {
            "collected_count": sum(o.get("collected_count", 0) for o in outcomes.values()),
            "normalized_count": sum(o.get("normalized_count", 0) for o in outcomes.values()),
            "rejected_count": sum(o.get("rejected_count", 0) for o in outcomes.values()),
            "verified": sum(o.get("verified_season_count", 0) for o in outcomes.values()),
            "inferred": sum(o.get("inferred_season_count", 0) for o in outcomes.values()),
            "unknown": sum(o.get("unknown_season_count", 0) for o in outcomes.values()),
            "conflicting": sum(o.get("conflicting_season_count", 0) for o in outcomes.values()),
        }
        matchday_active = scheduler.is_matchday_window(
            [m.kickoff_at for b in report.bundles for m in b.matches]
        )
        report.cadence_summary = scheduler.summarize_schedule(matchday_active=matchday_active)
        report.alerts = list(report.cadence_summary.get("alerts", []))
        fresh_counts = {"fresh": 0, "aging": 0, "stale": 0, "unknown": 0}
        for o in outcomes.values():
            f_st = str(o.get("freshness_status") or "unknown")
            fresh_counts[f_st if f_st in fresh_counts else "unknown"] += 1
        report.freshness_summary = {
            "sources_by_freshness": fresh_counts,
            "sources_total": len(outcomes),
            "matchday_window_active": matchday_active,
        }
        persist_result = self.storage.persist_report(report, season)
        return report, persist_result

    def run(self, season: str) -> tuple[ReconciliationReport, PersistResult]:
        if not self.enable_run_lock:
            return self._run_unlocked(season)

        scope = self._resolve_lock_scope(season)
        with PipelineRunLock(scope, season=season, lock_dir=self.lock_dir):
            return self._run_unlocked(season)


def build_default_providers(
    *,
    include_api_football: bool = False,
    include_asec: bool = False,
    include_extended_afad: bool = False,
    include_player_profiles: bool = False,
    afad_club_match_urls: list[str] | None = None,
    club_configs: list[ClubSiteConfig] | None = None,
    http_client: PoliteHttpClient | None = None,
) -> list[SportsDataProvider]:
    client = http_client or PoliteHttpClient()
    afad_collector = AfadCollector(
        http_client=client,
        standings_url="https://afad.ci/classement/classement-ligue1/" if include_extended_afad else None,
        club_match_urls=afad_club_match_urls,
        collect_player_profiles=include_player_profiles,
    )
    providers: list[SportsDataProvider] = [
        TennamicCollector(http_client=client),
        afad_collector,
    ]
    if include_asec:
        providers.append(
            AsecCollector(
                http_client=client,
                collect_player_profiles=include_player_profiles,
            )
        )
    if club_configs:
        providers.append(ClubSitesCollector(club_configs=club_configs, http_client=client))
    if include_api_football:
        providers.append(ApiFootballControlCollector(http_client=client))
    return providers


def build_operational_free_providers(
    *,
    include_asec: bool = True,
    include_extended_afad: bool = True,
    include_gsa: bool = False,
    include_gsa_squads: bool = False,
    include_player_profiles: bool = False,
    include_club_sites: bool = False,
    afad_club_match_urls: list[str] | None = None,
    club_configs: list[ClubSiteConfig] | None = None,
    http_client: PoliteHttpClient | None = None,
) -> list[SportsDataProvider]:
    """Build the 0-FCFA free operational collector suite (10namic + AFAD extended + ASEC + optional GSA & official club sites). API-Football and SofaScore auto-collect strictly excluded."""
    client = http_client or PoliteHttpClient()
    effective_club_configs = club_configs
    if effective_club_configs is None and include_club_sites:
        effective_club_configs = list(DEFAULT_VERIFIED_CLUB_SITE_CONFIGS)
    providers = build_default_providers(
        include_api_football=False,
        include_asec=include_asec,
        include_extended_afad=include_extended_afad,
        include_player_profiles=include_player_profiles,
        afad_club_match_urls=afad_club_match_urls,
        club_configs=effective_club_configs,
        http_client=client,
    )
    if include_gsa:
        providers.append(GsaCollector(http_client=client, collect_squads=include_gsa_squads))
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
    parser.add_argument(
        "--prevalidate",
        action="store_true",
        help="Run dry-run prevalidation gate and attach simulation eligibility summary",
    )
    parser.add_argument(
        "--operational",
        action="store_true",
        help="Enable full 0-FCFA free operational collector suite (10namic + extended AFAD + ASEC; excludes API-Football)",
    )
    parser.add_argument(
        "--include-gsa",
        action="store_true",
        help="Include polite robots.txt-enforced Global Sports Archive public HTML collector (no logo/photo copy)",
    )
    parser.add_argument(
        "--include-gsa-squads",
        action="store_true",
        help="Collect public 2026-2027 club squad pages from Global Sports Archive (requires --include-gsa)",
    )
    parser.add_argument(
        "--include-player-profiles",
        action="store_true",
        help="Enrich official club squad players (AFAD / ASEC) from public club profile pages",
    )
    parser.add_argument(
        "--include-club-sites",
        action="store_true",
        help="Include verified official club sites squad collectors (e.g. Stade d'Abidjan)",
    )
    parser.add_argument(
        "--scheduler-state-file",
        default="scraper/.staging-dry-run/scheduler_state.json",
        help="Optional local JSON state file for adaptive refresh cadence and failure tracking",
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
        active_alias_registry,
        build_runtime_alias_registry,
        load_approved_aliases_from_json,
        load_approved_aliases_from_server,
    )

    dynamic_rules = ()
    alias_load_warning: str | None = None
    if args.alias_file:
        alias_path = Path(args.alias_file)
        if not alias_path.exists():
            alias_load_warning = f"Alias file not found: {alias_path.name}"
        else:
            try:
                dynamic_rules = load_approved_aliases_from_json(alias_path)
            except Exception as exc:
                alias_load_warning = f"Failed to load alias file ({type(exc).__name__})."
                dynamic_rules = ()
    elif os.environ.get("ONZE_APPROVED_ALIASES_URL"):
        try:
            dynamic_rules = load_approved_aliases_from_server(
                os.environ["ONZE_APPROVED_ALIASES_URL"],
                collector_token=os.environ.get("ONZE_INTERNAL_COLLECTOR_TOKEN"),
            )
        except Exception as exc:
            alias_load_warning = f"Failed to fetch approved aliases from server ({type(exc).__name__})."
            dynamic_rules = ()
    alias_registry = build_runtime_alias_registry(dynamic_rules)

    providers = (
        build_operational_free_providers(
            include_gsa=args.include_gsa,
            include_gsa_squads=args.include_gsa_squads,
            include_player_profiles=args.include_player_profiles,
            include_club_sites=args.include_club_sites,
        )
        if args.operational
        else build_default_providers(
            include_api_football=args.include_api_football,
            include_player_profiles=args.include_player_profiles,
            club_configs=list(DEFAULT_VERIFIED_CLUB_SITE_CONFIGS) if args.include_club_sites else None,
        )
    )
    if args.include_gsa and not args.operational:
        providers.append(GsaCollector(collect_squads=args.include_gsa_squads))

    editorial_decisions: Sequence[EditorialDecision] = APPROVED_EDITORIAL_DECISIONS
    if args.write:
        st_url = os.environ.get("STAGING_SUPABASE_URL") or ""
        st_key = os.environ.get("STAGING_SUPABASE_SERVICE_ROLE_KEY") or ""
        if st_url and st_key:
            try:
                editorial_decisions = load_active_editorial_decisions_from_postgrest(
                    st_url,
                    st_key,
                    season=args.season,
                )
            except Exception:
                editorial_decisions = APPROVED_EDITORIAL_DECISIONS

    scheduler = AdaptiveRefreshScheduler(
        state_file=args.scheduler_state_file if args.scheduler_state_file else None
    )
    pipeline = Ligue1IngestionPipeline(
        providers=providers,
        storage=storage,
        editorial_decisions=editorial_decisions,
        scheduler=scheduler,
    )
    try:
        with active_alias_registry(alias_registry):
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
        "alias_load_warning": alias_load_warning,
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
        "season_summary": report.season_summary,
        "source_outcomes": report.source_outcomes,
        "freshness_summary": report.freshness_summary,
        "cadence_summary": report.cadence_summary,
        "alerts": report.alerts,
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
    if args.prevalidate:
        from onze_scraper.prevalidation import evaluate_bundle_prevalidation

        preval = evaluate_bundle_prevalidation(
            report,
            anomalies=anomalies,
            registry=alias_registry,
        )
        summary["prevalidation"] = preval.to_dict()
        summary["real_publication_executed"] = False

    print(json.dumps(summary, indent=2, ensure_ascii=False))
    if persist.storage_errors or not persist.run_status_confirmed:
        return 1
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
