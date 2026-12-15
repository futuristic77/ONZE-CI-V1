-- ONZE CI — MIGRATION ADDITIVE DE DURCISSEMENT STAGING V2 (PROPOSITION LOCALE)
-- STATUT : NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord `20261215000001_ligue1_staging_hardening_pre_audit.sql`.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT), additive et idempotente.
--   2. Ne supprime JAMAIS automatiquement des divergences historiques ni des runs.
--   3. Refuse explicitement l'application si des données existantes sont incompatibles.
--   4. Conserve intactes toutes les tables de Production et l'Edge Function `sync-ligue1` V6.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Fonction canonique de hash SHA-256 (parité bit-à-bit avec Python `canonical.py`)
-- ---------------------------------------------------------------------------
create or replace function public.compute_discrepancy_key(
  p_season text,
  p_entity_type text,
  p_dedupe_key text,
  p_field_name text,
  p_primary_source text,
  p_primary_value text,
  p_secondary_source text,
  p_secondary_value text
) returns text
language sql
immutable
security invoker
set search_path = public, extensions
as $$
  select encode(
    digest(
      convert_to(
        concat_ws(
          '|',
          'v1',
          case when p_season is null then 'N' else 'S:' || encode(convert_to(p_season, 'UTF8'), 'hex') end,
          case when p_entity_type is null then 'N' else 'S:' || encode(convert_to(p_entity_type, 'UTF8'), 'hex') end,
          case when p_dedupe_key is null then 'N' else 'S:' || encode(convert_to(p_dedupe_key, 'UTF8'), 'hex') end,
          case when p_field_name is null then 'N' else 'S:' || encode(convert_to(p_field_name, 'UTF8'), 'hex') end,
          case when p_primary_source is null then 'N' else 'S:' || encode(convert_to(p_primary_source, 'UTF8'), 'hex') end,
          case when p_primary_value is null then 'N' else 'S:' || encode(convert_to(p_primary_value, 'UTF8'), 'hex') end,
          case when p_secondary_source is null then 'N' else 'S:' || encode(convert_to(p_secondary_source, 'UTF8'), 'hex') end,
          case when p_secondary_value is null then 'N' else 'S:' || encode(convert_to(p_secondary_value, 'UTF8'), 'hex') end
        ),
        'UTF8'
      ),
      'sha256'::text
    ),
    'hex'
  );
$$;

-- ---------------------------------------------------------------------------
-- 2. Contrôles préalables bloquants (refus explicite sans destruction)
-- ---------------------------------------------------------------------------
do $$
declare
  v_dup_open int;
  v_dup_runs int;
  v_unverified_validated int;
  v_dup_ranks int;
begin
  select count(*) into v_dup_open
  from (
    select public.compute_discrepancy_key(
      season, entity_type, dedupe_key, field_name,
      primary_source, primary_value, secondary_source, secondary_value
    ) as dkey
    from public.ingest_discrepancies
    where resolution_status = 'open'
    group by 1
    having count(*) > 1
  ) t;
  if v_dup_open > 0 then
    raise exception 'ABORT MIGRATION: % duplicate open discrepancy group(s) exist in public.ingest_discrepancies. Run pre-audit and resolve manually without deleting history.', v_dup_open;
  end if;

  select count(*) into v_dup_runs
  from (
    select competition_slug, season, source
    from public.ingest_runs
    where status = 'running'
    group by competition_slug, season, source
    having count(*) > 1
  ) r;
  if v_dup_runs > 0 then
    raise exception 'ABORT MIGRATION: % conflicting active running ingest_runs group(s) exist. Inspect manually via pre-audit before indexing.', v_dup_runs;
  end if;

  -- Ne jamais promouvoir ou marquer season_verified=true automatiquement sur d'anciens enregistrements
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ingest_staging_standings' and column_name = 'season_verified'
  ) then
    select
      (select count(*) from public.ingest_staging_clubs where validation_status in ('validated', 'promoted'))
      + (select count(*) from public.ingest_staging_players where validation_status in ('validated', 'promoted'))
      + (select count(*) from public.ingest_staging_matches where validation_status in ('validated', 'promoted'))
      + (select count(*) from public.ingest_staging_standings where validation_status in ('validated', 'promoted'))
    into v_unverified_validated;

    if v_unverified_validated > 0 then
      raise exception 'ABORT MIGRATION: % existing validated/promoted staging row(s) predate season_verified tracking. Review or re-stage them cleanly before enabling strict season_verified constraints.', v_unverified_validated;
    end if;
  end if;

  select count(*) into v_dup_ranks
  from (
    select source, season, rank
    from public.ingest_staging_standings
    where is_current = true
      and validation_status in ('validated', 'promoted')
      and rank is not null
    group by source, season, rank
    having count(*) > 1
  ) s;
  if v_dup_ranks > 0 then
    raise exception 'ABORT MIGRATION: % duplicate rank group(s) exist among validated/promoted current standings.', v_dup_ranks;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Déduplication & réouverture traçable sur `ingest_discrepancies`
-- ---------------------------------------------------------------------------
alter table public.ingest_discrepancies
  add column if not exists discrepancy_key text,
  add column if not exists reopened_from_id uuid references public.ingest_discrepancies (id) on delete set null;

alter table public.ingest_discrepancies
  drop constraint if exists chk_discrepancy_reopen_not_self,
  add constraint chk_discrepancy_reopen_not_self check (
    reopened_from_id is null or reopened_from_id <> id
  );

update public.ingest_discrepancies
set discrepancy_key = public.compute_discrepancy_key(
  season, entity_type, dedupe_key, field_name,
  primary_source, primary_value, secondary_source, secondary_value
)
where discrepancy_key is null
   or length(trim(discrepancy_key)) = 0;

alter table public.ingest_discrepancies
  alter column discrepancy_key set not null;

-- Trigger garantissant que les insertions SQL directes (sans discrepancy_key explicite)
-- calculent automatiquement l'empreinte canonique, et rejetant toute empreinte falsifiée.
create or replace function public.ingest_discrepancies_ensure_key()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_expected text;
begin
  v_expected := public.compute_discrepancy_key(
    new.season,
    new.entity_type,
    new.dedupe_key,
    new.field_name,
    new.primary_source,
    new.primary_value,
    new.secondary_source,
    new.secondary_value
  );
  if new.discrepancy_key is null or length(trim(new.discrepancy_key)) = 0 then
    new.discrepancy_key := v_expected;
  elsif new.discrepancy_key <> v_expected then
    raise exception 'Provided discrepancy_key (%) does not match canonical SHA-256 (%)', new.discrepancy_key, v_expected;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_ingest_discrepancies_ensure_key on public.ingest_discrepancies;
create trigger trg_ingest_discrepancies_ensure_key
  before insert or update of season, entity_type, dedupe_key, field_name, primary_source, primary_value, secondary_source, secondary_value, discrepancy_key
  on public.ingest_discrepancies
  for each row
  execute function public.ingest_discrepancies_ensure_key();

create unique index if not exists uq_ingest_discrepancies_open_key
  on public.ingest_discrepancies (discrepancy_key)
  where resolution_status = 'open';

create index if not exists idx_ingest_discrepancies_key_detected
  on public.ingest_discrepancies (discrepancy_key, detected_at desc);

-- ---------------------------------------------------------------------------
-- 4. Colonnes de vérification de saison, quarantaine, indicateur & pénalités FTF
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
  add column if not exists standing_indicator text,
  add column if not exists points_adjustment integer not null default 0,
  add column if not exists points_adjustment_reason text;

-- ---------------------------------------------------------------------------
-- 5. Contraintes d'intégrité sur les 4 catégories
-- ---------------------------------------------------------------------------
alter table public.ingest_staging_clubs
  drop constraint if exists chk_club_validated_season,
  add constraint chk_club_validated_season check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
    )
  );

alter table public.ingest_staging_players
  drop constraint if exists chk_player_validated_season,
  add constraint chk_player_validated_season check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
    )
  );

alter table public.ingest_staging_standings
  drop constraint if exists chk_standing_points_adjustment_reason,
  add constraint chk_standing_points_adjustment_reason check (
    points_adjustment = 0
    or length(trim(coalesce(points_adjustment_reason, ''))) > 0
  );

-- Note métier : `points = (3 * won) + drawn + points_adjustment` autorise les sanctions/pénalités
-- administratives officielles FTF (ex. -3 points) uniquement lorsqu'elles sont explicitement documentées
-- via `points_adjustment_reason`. Tout écart non documenté (points_adjustment = 0) reste bloqué.
alter table public.ingest_staging_standings
  drop constraint if exists chk_standing_validated_math,
  add constraint chk_standing_validated_math check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
      and (played is null or won is null or drawn is null or lost is null or played = won + drawn + lost)
      and (played is null or (coalesce(won, 0) + coalesce(drawn, 0) + coalesce(lost, 0)) <= played)
      and (points is null or won is null or drawn is null or points = ((3 * won) + drawn + points_adjustment))
      and (goal_diff is null or goals_for is null or goals_against is null or goal_diff = goals_for - goals_against)
    )
  );

-- Protège les classements validés/promus contre les rangs dupliqués par (source, season)
-- tout en permettant de stocker les lignes rejetées/en quarantaine pour audit.
create unique index if not exists uq_ingest_staging_standings_validated_rank
  on public.ingest_staging_standings (source, season, rank)
  where is_current = true
    and validation_status in ('validated', 'promoted')
    and rank is not null;

alter table public.ingest_staging_matches
  drop constraint if exists chk_match_validated_consistency,
  add constraint chk_match_validated_consistency check (
    validation_status not in ('validated', 'promoted')
    or (
      season_verified = true
      and quarantine_reason is null
      and status not in ('unknown', 'live', 'suspended')
      and (home_score is null) = (away_score is null)
      and (status <> 'finished' or (home_score is not null and away_score is not null))
      and (status not in ('scheduled', 'postponed', 'cancelled') or (home_score is null and away_score is null))
    )
  );

-- ---------------------------------------------------------------------------
-- 6. Mise à jour des RPC sécurisées (signatures préservées)
-- ---------------------------------------------------------------------------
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

  perform pg_advisory_xact_lock(
    hashtext(p_table_name),
    hashtext(v_source || '|' || v_season || '|' || v_dedupe_key)
  );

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
      coach, crest_url, official_website, season_verified, detected_season, quarantine_reason,
      previous_version_id, is_current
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
      coalesce((p_record->>'season_verified')::boolean, false),
      nullif(p_record->>'detected_season', ''),
      nullif(p_record->>'quarantine_reason', ''),
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_players' then
    insert into public.ingest_staging_players (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, club_slug, club_name, club_ownership_verified, ownership_note,
      full_name, first_name, last_name, shirt_number, position_code, position_label,
      nationality, date_of_birth, portrait_url, profile_url, stats_json,
      season_verified, detected_season, quarantine_reason, previous_version_id, is_current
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
      coalesce((p_record->>'season_verified')::boolean, false),
      nullif(p_record->>'detected_season', ''),
      nullif(p_record->>'quarantine_reason', ''),
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_matches' then
    insert into public.ingest_staging_matches (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, competition, matchday, home_club_slug, home_club_name,
      away_club_slug, away_club_name, kickoff_at, kickoff_time_label, status,
      home_score, away_score, venue, season_verified, detected_season, quarantine_reason,
      previous_version_id, is_current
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
      coalesce((p_record->>'season_verified')::boolean, false),
      nullif(p_record->>'detected_season', ''),
      nullif(p_record->>'quarantine_reason', ''),
      v_prev_id,
      true
    ) returning id into v_new_id;
  elsif p_table_name = 'ingest_staging_standings' then
    insert into public.ingest_staging_standings (
      run_id, raw_snapshot_id, source, url, collected_at, season, validation_status,
      dedupe_key, payload_hash, club_slug, club_name, rank, played, won, drawn,
      lost, goals_for, goals_against, goal_diff, points, standing_indicator,
      points_adjustment, points_adjustment_reason, season_verified, detected_season,
      quarantine_reason, previous_version_id, is_current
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
      nullif(p_record->>'standing_indicator', ''),
      coalesce(nullif(p_record->>'points_adjustment', '')::integer, 0),
      nullif(p_record->>'points_adjustment_reason', ''),
      coalesce((p_record->>'season_verified')::boolean, false),
      nullif(p_record->>'detected_season', ''),
      nullif(p_record->>'quarantine_reason', ''),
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
            and c.season_verified = true
            and c.quarantine_reason is null
        )
        and not exists (
          select 1 from public.ingest_staging_clubs c2
          where c2.dedupe_key = p_dedupe_key
            and c2.season = p_season
            and c2.is_current = true
            and (c2.validation_status in ('divergent', 'rejected') or c2.quarantine_reason is not null)
        )
      )
      when 'player' then (
        exists (
          select 1 from public.ingest_staging_players p
          where p.dedupe_key = p_dedupe_key
            and p.season = p_season
            and p.is_current = true
            and p.validation_status = 'validated'
            and p.season_verified = true
            and p.quarantine_reason is null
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
            and (p2.validation_status in ('divergent', 'rejected') or p2.quarantine_reason is not null)
        )
      )
      when 'match' then (
        exists (
          select 1 from public.ingest_staging_matches m
          where m.dedupe_key = p_dedupe_key
            and m.season = p_season
            and m.is_current = true
            and m.validation_status = 'validated'
            and m.season_verified = true
            and m.quarantine_reason is null
            and m.status not in ('unknown', 'live', 'suspended')
            and (m.home_score is null) = (m.away_score is null)
            and (m.status <> 'finished' or (m.home_score is not null and m.away_score is not null))
            and (m.status not in ('scheduled', 'postponed', 'cancelled') or (m.home_score is null and m.away_score is null))
        )
        and not exists (
          select 1 from public.ingest_staging_matches m2
          where m2.dedupe_key = p_dedupe_key
            and m2.season = p_season
            and m2.is_current = true
            and (m2.validation_status in ('divergent', 'rejected') or m2.quarantine_reason is not null)
        )
      )
      when 'standing' then (
        exists (
          select 1 from public.ingest_staging_standings s
          where s.dedupe_key = p_dedupe_key
            and s.season = p_season
            and s.is_current = true
            and s.validation_status = 'validated'
            and s.season_verified = true
            and s.quarantine_reason is null
            and (s.points_adjustment = 0 or length(trim(coalesce(s.points_adjustment_reason, ''))) > 0)
            and (s.played is null or s.won is null or s.drawn is null or s.lost is null or s.played = s.won + s.drawn + s.lost)
            and (s.played is null or (coalesce(s.won, 0) + coalesce(s.drawn, 0) + coalesce(s.lost, 0)) <= s.played)
            and (s.points is null or s.won is null or s.drawn is null or s.points = ((3 * s.won) + s.drawn + s.points_adjustment))
            and (s.goal_diff is null or s.goals_for is null or s.goals_against is null or s.goal_diff = s.goals_for - s.goals_against)
            and not exists (
              select 1 from public.ingest_staging_standings s_dup
              where s_dup.source = s.source
                and s_dup.season = s.season
                and s_dup.is_current = true
                and s_dup.rank is not null
                and s_dup.rank = s.rank
                and s_dup.id <> s.id
            )
        )
        and not exists (
          select 1 from public.ingest_staging_standings s2
          where s2.dedupe_key = p_dedupe_key
            and s2.season = p_season
            and s2.is_current = true
            and (s2.validation_status in ('divergent', 'rejected') or s2.quarantine_reason is not null)
        )
      )
      else false
    end;
$$;

revoke all on function public.can_promote_staging_record(text, text, text, text) from public, anon, authenticated;
grant execute on function public.can_promote_staging_record(text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Verrouillage distribué des runs actifs & récupération contrôlée des runs abandonnés
-- ---------------------------------------------------------------------------
alter table public.ingest_runs
  add column if not exists last_heartbeat_at timestamptz not null default now(),
  add column if not exists failure_reason text;

create unique index if not exists uq_ingest_runs_active_run_lock
  on public.ingest_runs (competition_slug, season, source)
  where status = 'running';

-- Récupération manuelle et auditée d'un run confirmé abandonné (ne devine jamais par l'âge seul).
create or replace function public.recover_abandoned_ingest_run(
  p_run_id uuid,
  p_operator text,
  p_reason text
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_updated_id uuid;
begin
  if p_run_id is null then
    raise exception 'p_run_id is required';
  end if;
  if length(trim(coalesce(p_operator, ''))) = 0 then
    raise exception 'p_operator is required for audited recovery';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'p_reason is required for audited recovery';
  end if;

  update public.ingest_runs
  set
    status = 'failed',
    finished_at = now(),
    failure_reason = trim(p_reason),
    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
      'recovered_by', trim(p_operator),
      'recovery_reason', trim(p_reason),
      'recovered_at', now()
    )
  where id = p_run_id
    and status = 'running'
  returning id into v_updated_id;

  if v_updated_id is null then
    raise exception 'No active running ingest_run found for id=%', p_run_id;
  end if;

  return jsonb_build_object('run_id', v_updated_id, 'status', 'failed');
end;
$$;

revoke all on function public.recover_abandoned_ingest_run(uuid, text, text) from public, anon, authenticated;
grant execute on function public.recover_abandoned_ingest_run(uuid, text, text) to service_role;

revoke all on function public.compute_discrepancy_key(text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.compute_discrepancy_key(text, text, text, text, text, text, text, text) to service_role;

commit;
