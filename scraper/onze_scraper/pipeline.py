"""Orchestrator pipeline and CLI entrypoint for ONZE CI Ligue 1 staging ingestion."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from onze_scraper.collectors.afad import AfadCollector
from onze_scraper.collectors.api_football import ApiFootballControlCollector
from onze_scraper.collectors.club_sites import ClubSiteConfig, ClubSitesCollector
from onze_scraper.collectors.tennamic import TennamicCollector
from onze_scraper.contracts import SportsDataProvider
from onze_scraper.env_loader import load_server_env
from onze_scraper.http_client import PoliteHttpClient
from onze_scraper.reconciliation import ReconciliationReport, reconcile_bundles
from onze_scraper.storage.supabase_staging import (
    LocalJsonStagingStorage,
    PersistResult,
    StagingStorage,
    SupabasePostgRESTStorage,
)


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
    ) -> None:
        self.providers = providers
        self.storage = storage

    def run(self, season: str) -> tuple[ReconciliationReport, PersistResult]:
        bundles = [provider.collect(season) for provider in self.providers]
        report = reconcile_bundles(bundles, auto_validate_uncontested=False)
        persist_result = self.storage.persist_report(report, season)
        return report, persist_result


def build_default_providers(
    *,
    include_api_football: bool = False,
    club_configs: list[ClubSiteConfig] | None = None,
    http_client: PoliteHttpClient | None = None,
) -> list[SportsDataProvider]:
    client = http_client or PoliteHttpClient()
    providers: list[SportsDataProvider] = [
        TennamicCollector(http_client=client),
        AfadCollector(http_client=client),
    ]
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
        "--dry-run-dir",
        default="scraper/.staging-dry-run",
        help="Output folder for --dry-run JSON artifacts",
    )
    parser.add_argument(
        "--include-api-football",
        action="store_true",
        help="Also run API-Football as secondary control source (requires APIFOOTBALL_API_KEY)",
    )
    args = parser.parse_args(argv)

    load_server_env()
    providers = build_default_providers(include_api_football=args.include_api_football)
    if args.dry_run:
        storage: StagingStorage = LocalJsonStagingStorage(Path(args.dry_run_dir))
    else:
        sb_storage = SupabasePostgRESTStorage()
        if not sb_storage.is_configured():
            print(
                json.dumps(
                    {
                        "error": "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required unless --dry-run is passed."
                    }
                ),
                file=sys.stderr,
            )
            return 2
        storage = sb_storage

    pipeline = Ligue1IngestionPipeline(providers=providers, storage=storage)
    report, persist = pipeline.run(args.season)
    summary = {
        "season": args.season,
        "dry_run": args.dry_run,
        "snapshots_saved": persist.snapshots_saved,
        "staging_records_saved": persist.staging_records_saved,
        "staging_records_unchanged_skipped": persist.staging_records_unchanged_skipped,
        "staging_records_versioned": persist.staging_records_versioned,
        "duplicates_collapsed": report.duplicates_collapsed,
        "discrepancies_detected": len(report.discrepancies),
        "rejected_records": report.rejected_count,
        "divergent_records": report.divergent_count,
        "pending_review_records": report.pending_review_count,
        "errors_logged": sum(len(b.errors) for b in report.bundles),
    }
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
