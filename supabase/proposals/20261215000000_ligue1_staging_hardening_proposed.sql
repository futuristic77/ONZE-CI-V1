-- ONZE CI — PROPOSED ADDITIVE STAGING HARDENING MIGRATION (LOCAL PROPOSAL ONLY)
-- STATUS: NOT APPLIED TO STAGING OR PRODUCTION.
-- PURPOSE:
--   1. Enforce DB-level deduplication of open discrepancies (`discrepancy_key`) + reopen FK traceability.
--   2. Add standing arithmetic / match consistency / season verification / quarantine columns & guards.
--   3. Add cross-host distributed run locking for multi-worker deployments.
-- NOTE: Requires explicit human approval and staging testing before any remote application.

-- ---------------------------------------------------------------------------
-- 1. Discrepancy Deduplication & Reopen Traceability
-- ---------------------------------------------------------------------------
alter table public.ingest_discrepancies
  add column if not exists discrepancy_key text,
  add column if not exists reopened_from_id uuid references public.ingest_discrepancies (id) on delete set null;

update public.ingest_discrepancies
set discrepancy_key = encode(
  digest(
    concat_ws(
      '|',
      season,
      entity_type,
      dedupe_key,
      field_name,
      primary_source,
      coalesce(primary_value, ''),
      secondary_source,
      coalesce(secondary_value, '')
    ),
    'sha256'
  ),
  'hex'
)
where discrepancy_key is null;

alter table public.ingest_discrepancies
  alter column discrepancy_key set not null;

-- Allows multiple historical resolved rows, but guarantees at most ONE open row per logical discrepancy
create unique index if not exists uq_ingest_discrepancies_open_key
  on public.ingest_discrepancies (discrepancy_key)
  where resolution_status = 'open';

-- ---------------------------------------------------------------------------
-- 2. Season Verification, Quarantine Reason & Math/Match Integrity Guards
-- ---------------------------------------------------------------------------
alter table public.ingest_staging_clubs
  add column if not exists season_verified boolean not null default false,
  add column if not exists detected_season text,
  add column if not exists quarantine_reason text;

alter table public.ingest_staging_players
  add column if not exists season_verified boolean not null default false,
  add column if not exists detected_season text,
  add column if not exists quarantine_reason text;

alter table public.ingest_staging_matches
  add column if not exists season_verified boolean not null default false,
  add column if not exists detected_season text,
  add column if not exists quarantine_reason text;

alter table public.ingest_staging_standings
  add column if not exists season_verified boolean not null default false,
  add column if not exists detected_season text,
  add column if not exists quarantine_reason text,
  add column if not exists standing_indicator text;

-- Enforce that non-quarantined validated records must have verified season & consistent math/match state
alter table public.ingest_staging_standings
  drop constraint if exists chk_standing_validated_math,
  add constraint chk_standing_validated_math check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
      and (played is null or won is null or drawn is null or lost is null or played = won + drawn + lost)
      and (points is null or won is null or drawn is null or points = (3 * won) + drawn)
      and (goal_diff is null or goals_for is null or goals_against is null or goal_diff = goals_for - goals_against)
    )
  );

alter table public.ingest_staging_matches
  drop constraint if exists chk_match_validated_consistency,
  add constraint chk_match_validated_consistency check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
      and status <> 'unknown'
      and (status <> 'finished' or (home_score is not null and away_score is not null))
      and (status not in ('scheduled', 'postponed', 'cancelled') or (home_score is null and away_score is null))
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Distributed Cross-Host Pipeline Run Lock (Multi-Worker Protection)
-- ---------------------------------------------------------------------------
-- Prevents two separate containers / cron workers from launching concurrent runs
-- for the same (competition_slug, season, source) while a run is actively running.
create unique index if not exists uq_ingest_runs_active_run_lock
  on public.ingest_runs (competition_slug, season, source)
  where status = 'running';
