-- ONZE CI — Ligue 1 Ivoirienne Scraping Staging & Audit Schema
-- Strict constraints:
--   1. Additive staging/audit tables only. Does NOT modify existing production tables.
--   2. Does NOT modify or replace the Supabase Edge Function "sync-ligue1" V6.
--   3. No contradictory or unverified data may be auto-promoted into production tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Ingestion Run Journal
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_runs (
  id uuid primary key default gen_random_uuid(),
  competition_slug text not null default 'ligue-1-ci' check (competition_slug = 'ligue-1-ci'),
  season text not null check (length(trim(season)) > 0),
  source text not null check (length(trim(source)) > 0),
  provider_mode text not null default 'scraper' check (provider_mode in ('scraper', 'api_provider')),
  status text not null default 'running' check (status in ('running', 'completed', 'completed_with_warnings', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  raw_snapshots_count integer not null default 0 check (raw_snapshots_count >= 0),
  staged_records_count integer not null default 0 check (staged_records_count >= 0),
  discrepancies_count integer not null default 0 check (discrepancies_count >= 0),
  errors_count integer not null default 0 check (errors_count >= 0),
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_ingest_runs_season_source
  on public.ingest_runs (season, source, started_at desc);

-- ---------------------------------------------------------------------------
-- 2. Raw Captured Payloads (stored BEFORE normalization)
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_raw_snapshots (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  source text not null,
  url text not null,
  collected_at timestamptz not null default now(),
  season text not null,
  validation_status text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'divergent', 'rejected', 'promoted')),
  http_status integer check (http_status is null or (http_status >= 100 and http_status <= 599)),
  content_type text,
  content_hash text not null,
  raw_html text,
  raw_json jsonb,
  response_headers jsonb not null default '{}'::jsonb,
  constraint ingest_raw_snapshots_payload_present check (raw_html is not null or raw_json is not null)
);

create index if not exists idx_ingest_raw_snapshots_lookup
  on public.ingest_raw_snapshots (source, url, season, collected_at desc);

create index if not exists idx_ingest_raw_snapshots_hash
  on public.ingest_raw_snapshots (source, content_hash);

-- ---------------------------------------------------------------------------
-- 3. Staging: Clubs
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_staging_clubs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  raw_snapshot_id uuid references public.ingest_raw_snapshots (id) on delete set null,
  source text not null,
  url text not null,
  collected_at timestamptz not null default now(),
  season text not null,
  validation_status text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'divergent', 'rejected', 'promoted')),
  dedupe_key text not null,
  payload_hash text not null,
  canonical_slug text not null,
  name text not null,
  short_name text,
  city text,
  stadium text,
  coach text,
  crest_url text,
  official_website text,
  previous_version_id uuid references public.ingest_staging_clubs (id) on delete set null,
  is_current boolean not null default true,
  superseded_at timestamptz,
  promoted_at timestamptz,
  constraint chk_club_dedupe_key_season check (dedupe_key like ('club:' || season || ':%')),
  constraint chk_club_version_not_self check (previous_version_id is null or previous_version_id <> id)
);

create index if not exists idx_ingest_staging_clubs_dedupe
  on public.ingest_staging_clubs (dedupe_key, source, season, is_current);

-- Guarantees at most ONE current active version per (source, season, dedupe_key)
create unique index if not exists uq_ingest_staging_clubs_current
  on public.ingest_staging_clubs (source, season, dedupe_key)
  where is_current = true;

-- ---------------------------------------------------------------------------
-- 4. Staging: Players & Club Squad Ownership
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_staging_players (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  raw_snapshot_id uuid references public.ingest_raw_snapshots (id) on delete set null,
  source text not null,
  url text not null,
  collected_at timestamptz not null default now(),
  season text not null,
  validation_status text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'divergent', 'rejected', 'promoted')),
  dedupe_key text not null,
  payload_hash text not null,
  club_slug text not null,
  club_name text not null,
  club_ownership_verified boolean not null default false,
  ownership_note text,
  full_name text not null,
  first_name text,
  last_name text,
  shirt_number integer check (shirt_number is null or (shirt_number >= 1 and shirt_number <= 99)),
  position_code text,
  position_label text,
  nationality text,
  date_of_birth date,
  portrait_url text,
  profile_url text,
  stats_json jsonb not null default '{}'::jsonb,
  previous_version_id uuid references public.ingest_staging_players (id) on delete set null,
  is_current boolean not null default true,
  superseded_at timestamptz,
  promoted_at timestamptz,
  constraint chk_player_dedupe_key_season check (dedupe_key like ('player:' || season || ':%')),
  constraint chk_player_version_not_self check (previous_version_id is null or previous_version_id <> id),
  -- Safety guard 1: an AFAD record can NEVER be validated/promoted for a non-AFAD club,
  -- nor from a non-afad.ci URL, nor without traceable ownership proof.
  constraint chk_afad_squad_ownership_only check (
    source <> 'afad'
    or (
      club_slug = 'afad-plateau'
      and club_ownership_verified = true
      and length(trim(coalesce(ownership_note, ''))) > 0
      and lower(url) ~ '^https://(www\.)?afad\.ci(/|$)'
      and (
        lower(url) not like '%/club/%'
        or lower(url) ~ '^https://(www\.)?afad\.ci/club/(afad-plateau|afad)(/|$|\?)'
      )
    )
    or validation_status = 'rejected'
  ),
  -- Safety guard 2: NO player from any source may be validated or promoted without verified ownership proof
  constraint chk_player_validated_requires_ownership check (
    validation_status not in ('validated', 'promoted')
    or (
      club_ownership_verified = true
      and length(trim(coalesce(ownership_note, ''))) > 0
    )
  )
);

create index if not exists idx_ingest_staging_players_dedupe
  on public.ingest_staging_players (dedupe_key, source, season, is_current);

create unique index if not exists uq_ingest_staging_players_current
  on public.ingest_staging_players (source, season, dedupe_key)
  where is_current = true;

-- ---------------------------------------------------------------------------
-- 5. Staging: Matches (Calendar & Results)
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_staging_matches (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  raw_snapshot_id uuid references public.ingest_raw_snapshots (id) on delete set null,
  source text not null,
  url text not null,
  collected_at timestamptz not null default now(),
  season text not null,
  validation_status text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'divergent', 'rejected', 'promoted')),
  dedupe_key text not null,
  payload_hash text not null,
  competition text not null default 'Ligue 1',
  matchday integer check (matchday is null or matchday >= 1),
  home_club_slug text not null,
  home_club_name text not null,
  away_club_slug text not null,
  away_club_name text not null,
  kickoff_at timestamptz,
  kickoff_time_label text,
  status text not null check (status in ('scheduled', 'live', 'finished', 'postponed', 'suspended', 'cancelled', 'unknown')),
  home_score integer check (home_score is null or home_score >= 0),
  away_score integer check (away_score is null or away_score >= 0),
  venue text,
  previous_version_id uuid references public.ingest_staging_matches (id) on delete set null,
  is_current boolean not null default true,
  superseded_at timestamptz,
  promoted_at timestamptz,
  constraint chk_match_dedupe_key_season check (dedupe_key like ('match:' || season || ':%')),
  constraint chk_match_version_not_self check (previous_version_id is null or previous_version_id <> id),
  constraint chk_match_distinct_clubs check (home_club_slug <> away_club_slug)
);

create index if not exists idx_ingest_staging_matches_dedupe
  on public.ingest_staging_matches (dedupe_key, source, season, is_current);

create unique index if not exists uq_ingest_staging_matches_current
  on public.ingest_staging_matches (source, season, dedupe_key)
  where is_current = true;

-- ---------------------------------------------------------------------------
-- 6. Staging: Standings
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_staging_standings (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  raw_snapshot_id uuid references public.ingest_raw_snapshots (id) on delete set null,
  source text not null,
  url text not null,
  collected_at timestamptz not null default now(),
  season text not null,
  validation_status text not null default 'pending'
    check (validation_status in ('pending', 'validated', 'divergent', 'rejected', 'promoted')),
  dedupe_key text not null,
  payload_hash text not null,
  club_slug text not null,
  club_name text not null,
  rank integer check (rank is null or rank >= 1),
  played integer check (played is null or played >= 0),
  won integer check (won is null or won >= 0),
  drawn integer check (drawn is null or drawn >= 0),
  lost integer check (lost is null or lost >= 0),
  goals_for integer check (goals_for is null or goals_for >= 0),
  goals_against integer check (goals_against is null or goals_against >= 0),
  goal_diff integer,
  points integer check (points is null or points >= 0),
  previous_version_id uuid references public.ingest_staging_standings (id) on delete set null,
  is_current boolean not null default true,
  superseded_at timestamptz,
  promoted_at timestamptz,
  constraint chk_standing_dedupe_key_season check (dedupe_key like ('standing:' || season || ':%')),
  constraint chk_standing_version_not_self check (previous_version_id is null or previous_version_id <> id)
);

create index if not exists idx_ingest_staging_standings_dedupe
  on public.ingest_staging_standings (dedupe_key, source, season, is_current);

create unique index if not exists uq_ingest_staging_standings_current
  on public.ingest_staging_standings (source, season, dedupe_key)
  where is_current = true;

-- ---------------------------------------------------------------------------
-- 7. Cross-Source Discrepancies & Error Journal
-- ---------------------------------------------------------------------------
create table if not exists public.ingest_discrepancies (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  season text not null,
  entity_type text not null check (entity_type in ('club', 'player', 'match', 'standing')),
  dedupe_key text not null,
  field_name text not null,
  primary_source text not null,
  primary_value text,
  secondary_source text not null,
  secondary_value text,
  severity text not null default 'warning' check (severity in ('info', 'warning', 'blocking')),
  blocks_publication boolean not null default true,
  resolution_status text not null default 'open' check (resolution_status in ('open', 'accepted_primary', 'accepted_secondary', 'ignored', 'resolved')),
  detected_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text,
  resolution_notes text,
  constraint chk_discrepancy_distinct_values check (primary_value is distinct from secondary_value),
  constraint chk_discrepancy_blocking_not_ignored check (not (severity = 'blocking' and resolution_status = 'ignored')),
  constraint chk_discrepancy_resolution_traceable check (
    resolution_status = 'open'
    or (resolved_at is not null and length(trim(coalesce(resolved_by, ''))) > 0)
  )
);

create index if not exists idx_ingest_discrepancies_open
  on public.ingest_discrepancies (season, entity_type, resolution_status, blocks_publication);

create table if not exists public.ingest_error_logs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid references public.ingest_runs (id) on delete set null,
  source text not null,
  url text,
  stage text not null check (stage in ('robots', 'fetch', 'parse', 'ownership_guard', 'normalize', 'reconcile', 'storage')),
  error_type text not null,
  error_message text not null,
  attempt integer not null default 1 check (attempt >= 1),
  retryable boolean not null default false,
  occurred_at timestamptz not null default now(),
  context jsonb not null default '{}'::jsonb
);

create index if not exists idx_ingest_error_logs_source_time
  on public.ingest_error_logs (source, occurred_at desc);

-- ---------------------------------------------------------------------------
-- 8. Transactional Staging Versioning RPC (service_role only)
-- ---------------------------------------------------------------------------
-- Atomically deduplicates or rotates `is_current` versions within one transaction,
-- guaranteeing there can NEVER be two concurrent active versions or an orphaned gap.
create or replace function public.ingest_stage_record(
  p_table_name text,
  p_record jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_source text;
  v_season text;
  v_dedupe_key text;
  v_payload_hash text;
  v_prev_id uuid;
  v_prev_hash text;
  v_new_id uuid;
begin
  if p_table_name not in (
    'ingest_staging_clubs',
    'ingest_staging_players',
    'ingest_staging_matches',
    'ingest_staging_standings'
  ) then
    raise exception 'Unsupported staging table: %', p_table_name;
  end if;

  if p_record is null or jsonb_typeof(p_record) <> 'object' then
    raise exception 'p_record must be a JSON object';
  end if;

  v_source := p_record->>'source';
  v_season := p_record->>'season';
  v_dedupe_key := p_record->>'dedupe_key';
  v_payload_hash := p_record->>'payload_hash';

  if coalesce(trim(v_source), '') = ''
     or coalesce(trim(v_season), '') = ''
     or coalesce(trim(v_dedupe_key), '') = ''
     or coalesce(trim(v_payload_hash), '') = '' then
    raise exception 'Missing required staging identity fields (source, season, dedupe_key, payload_hash)';
  end if;

  -- Serialize concurrent cold-inserts and updates for the same logical key within this transaction
  perform pg_advisory_xact_lock(
    hashtext(p_table_name),
    hashtext(v_source || '|' || v_season || '|' || v_dedupe_key)
  );

  -- Lock current active row if present for deterministic concurrency safety
  execute format(
    'select id, payload_hash from public.%I where source = $1 and season = $2 and dedupe_key = $3 and is_current = true for update',
    p_table_name
  )
  into v_prev_id, v_prev_hash
  using v_source, v_season, v_dedupe_key;

  if v_prev_id is not null and v_prev_hash = v_payload_hash then
    return jsonb_build_object('action', 'unchanged_skipped', 'id', v_prev_id);
  end if;

  if v_prev_id is not null then
    execute format(
      'update public.%I set is_current = false, superseded_at = now() where id = $1',
      p_table_name
    )
    using v_prev_id;
  end if;

  if p_table_name = 'ingest_staging_clubs' then
    insert into public.ingest_staging_clubs (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, canonical_slug, name, short_name, city, stadium,
      coach, crest_url, official_website, previous_version_id, is_current
    ) values (
      nullif(p_record->>'run_id', '')::uuid,
      nullif(p_record->>'raw_snapshot_id', '')::uuid,
      v_source,
      p_record->>'url',
      coalesce(nullif(p_record->>'collected_at', '')::timestamptz, now()),
      v_season,
      coalesce(nullif(p_record->>'validation_status', ''), 'pending'),
      v_dedupe_key,
      v_payload_hash,
      p_record->>'canonical_slug',
      p_record->>'name',
      p_record->>'short_name',
      p_record->>'city',
      p_record->>'stadium',
      p_record->>'coach',
      p_record->>'crest_url',
      p_record->>'official_website',
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_players' then
    insert into public.ingest_staging_players (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, club_slug, club_name, club_ownership_verified, ownership_note,
      full_name, first_name, last_name, shirt_number, position_code, position_label,
      nationality, date_of_birth, portrait_url, profile_url, stats_json, previous_version_id, is_current
    ) values (
      nullif(p_record->>'run_id', '')::uuid,
      nullif(p_record->>'raw_snapshot_id', '')::uuid,
      v_source,
      p_record->>'url',
      coalesce(nullif(p_record->>'collected_at', '')::timestamptz, now()),
      v_season,
      coalesce(nullif(p_record->>'validation_status', ''), 'pending'),
      v_dedupe_key,
      v_payload_hash,
      p_record->>'club_slug',
      p_record->>'club_name',
      coalesce((p_record->>'club_ownership_verified')::boolean, false),
      p_record->>'ownership_note',
      p_record->>'full_name',
      p_record->>'first_name',
      p_record->>'last_name',
      nullif(p_record->>'shirt_number', '')::integer,
      p_record->>'position_code',
      p_record->>'position_label',
      p_record->>'nationality',
      nullif(p_record->>'date_of_birth', '')::date,
      p_record->>'portrait_url',
      p_record->>'profile_url',
      case
        when jsonb_typeof(p_record->'stats_json') = 'object' then p_record->'stats_json'
        else '{}'::jsonb
      end,
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_matches' then
    insert into public.ingest_staging_matches (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, competition, matchday, home_club_slug, home_club_name,
      away_club_slug, away_club_name, kickoff_at, kickoff_time_label, status,
      home_score, away_score, venue, previous_version_id, is_current
    ) values (
      nullif(p_record->>'run_id', '')::uuid,
      nullif(p_record->>'raw_snapshot_id', '')::uuid,
      v_source,
      p_record->>'url',
      coalesce(nullif(p_record->>'collected_at', '')::timestamptz, now()),
      v_season,
      coalesce(nullif(p_record->>'validation_status', ''), 'pending'),
      v_dedupe_key,
      v_payload_hash,
      coalesce(nullif(p_record->>'competition', ''), 'Ligue 1'),
      nullif(p_record->>'matchday', '')::integer,
      p_record->>'home_club_slug',
      p_record->>'home_club_name',
      p_record->>'away_club_slug',
      p_record->>'away_club_name',
      nullif(p_record->>'kickoff_at', '')::timestamptz,
      p_record->>'kickoff_time_label',
      p_record->>'status',
      nullif(p_record->>'home_score', '')::integer,
      nullif(p_record->>'away_score', '')::integer,
      p_record->>'venue',
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_standings' then
    insert into public.ingest_staging_standings (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, club_slug, club_name, rank, played, won, drawn,
      lost, goals_for, goals_against, goal_diff, points, previous_version_id, is_current
    ) values (
      nullif(p_record->>'run_id', '')::uuid,
      nullif(p_record->>'raw_snapshot_id', '')::uuid,
      v_source,
      p_record->>'url',
      coalesce(nullif(p_record->>'collected_at', '')::timestamptz, now()),
      v_season,
      coalesce(nullif(p_record->>'validation_status', ''), 'pending'),
      v_dedupe_key,
      v_payload_hash,
      p_record->>'club_slug',
      p_record->>'club_name',
      nullif(p_record->>'rank', '')::integer,
      nullif(p_record->>'played', '')::integer,
      nullif(p_record->>'won', '')::integer,
      nullif(p_record->>'drawn', '')::integer,
      nullif(p_record->>'lost', '')::integer,
      nullif(p_record->>'goals_for', '')::integer,
      nullif(p_record->>'goals_against', '')::integer,
      nullif(p_record->>'goal_diff', '')::integer,
      nullif(p_record->>'points', '')::integer,
      v_prev_id,
      true
    ) returning id into v_new_id;
  end if;

  return jsonb_build_object(
    'action', case when v_prev_id is not null then 'versioned' else 'inserted' end,
    'id', v_new_id,
    'previous_version_id', v_prev_id
  );
end;
$$;

revoke all on function public.ingest_stage_record(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_stage_record(text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Publication Gate Helpers & RLS
-- ---------------------------------------------------------------------------
-- Ensures unverified, divergent, ownership-unverified, or contradictory rows
-- can NEVER be auto-published. Must still be paired with explicit admin approval.
create or replace function public.can_promote_staging_record(
  p_entity_type text,
  p_dedupe_key text,
  p_season text,
  p_validation_status text
) returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    p_validation_status = 'validated'
    and length(trim(coalesce(p_dedupe_key, ''))) > 0
    and length(trim(coalesce(p_season, ''))) > 0
    and p_entity_type in ('club', 'player', 'match', 'standing')
    and p_dedupe_key like (p_entity_type || ':' || p_season || ':%')
    and not exists (
      select 1
      from public.ingest_discrepancies d
      where d.entity_type = p_entity_type
        and d.dedupe_key = p_dedupe_key
        and d.season = p_season
        and d.blocks_publication = true
        and (
          d.resolution_status = 'open'
          or (d.severity = 'blocking' and d.resolution_status = 'ignored')
        )
    )
    and case p_entity_type
      when 'club' then (
        exists (
          select 1 from public.ingest_staging_clubs c
          where c.dedupe_key = p_dedupe_key
            and c.season = p_season
            and c.is_current = true
            and c.validation_status = 'validated'
        )
        and not exists (
          select 1 from public.ingest_staging_clubs c2
          where c2.dedupe_key = p_dedupe_key
            and c2.season = p_season
            and c2.is_current = true
            and c2.validation_status in ('divergent', 'rejected')
        )
      )
      when 'player' then (
        exists (
          select 1 from public.ingest_staging_players p
          where p.dedupe_key = p_dedupe_key
            and p.season = p_season
            and p.is_current = true
            and p.validation_status = 'validated'
            and p.club_ownership_verified = true
            and length(trim(coalesce(p.ownership_note, ''))) > 0
            and (
              p.source <> 'afad'
              or (
                p.club_slug = 'afad-plateau'
                and lower(p.url) ~ '^https://(www\.)?afad\.ci(/|$)'
              )
            )
        )
        and not exists (
          select 1 from public.ingest_staging_players p2
          where p2.dedupe_key = p_dedupe_key
            and p2.season = p_season
            and p2.is_current = true
            and p2.validation_status in ('divergent', 'rejected')
        )
      )
      when 'match' then (
        exists (
          select 1 from public.ingest_staging_matches m
          where m.dedupe_key = p_dedupe_key
            and m.season = p_season
            and m.is_current = true
            and m.validation_status = 'validated'
        )
        and not exists (
          select 1 from public.ingest_staging_matches m2
          where m2.dedupe_key = p_dedupe_key
            and m2.season = p_season
            and m2.is_current = true
            and m2.validation_status in ('divergent', 'rejected')
        )
      )
      when 'standing' then (
        exists (
          select 1 from public.ingest_staging_standings s
          where s.dedupe_key = p_dedupe_key
            and s.season = p_season
            and s.is_current = true
            and s.validation_status = 'validated'
        )
        and not exists (
          select 1 from public.ingest_staging_standings s2
          where s2.dedupe_key = p_dedupe_key
            and s2.season = p_season
            and s2.is_current = true
            and s2.validation_status in ('divergent', 'rejected')
        )
      )
      else false
    end;
$$;

revoke all on function public.can_promote_staging_record(text, text, text, text) from public, anon, authenticated;
grant execute on function public.can_promote_staging_record(text, text, text, text) to service_role;

alter table public.ingest_runs enable row level security;
alter table public.ingest_raw_snapshots enable row level security;
alter table public.ingest_staging_clubs enable row level security;
alter table public.ingest_staging_players enable row level security;
alter table public.ingest_staging_matches enable row level security;
alter table public.ingest_staging_standings enable row level security;
alter table public.ingest_discrepancies enable row level security;
alter table public.ingest_error_logs enable row level security;

-- Restrict staging tables to service_role only (no public/anon/authenticated reads or writes)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'ingest_runs',
    'ingest_raw_snapshots',
    'ingest_staging_clubs',
    'ingest_staging_players',
    'ingest_staging_matches',
    'ingest_staging_standings',
    'ingest_discrepancies',
    'ingest_error_logs'
  ]
  loop
    execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
    execute format('grant all on table public.%I to service_role', tbl);
    execute format('drop policy if exists service_role_all on public.%I', tbl);
    execute format(
      'create policy service_role_all on public.%I for all to service_role using (true) with check (true)',
      tbl
    );
  end loop;
end $$;
