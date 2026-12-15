-- ONZE CI — STRATÉGIE ET SCRIPT DE ROLLBACK POUR LA MIGRATION HARDENING V2
-- CIBLE : Projet Supabase STAGING uniquement (JAMAIS Production).
-- OBJECTIF : Revenir proprement à l'état exact de `20261214000000_ligue1_scraping_staging.sql`
--            sans détruire aucune ligne de données existante (uniquement suppression des
--            objets ajoutés par V2 et restauration exacte des RPC V1).
--
-- PROCÉDURE OPÉRATIONNELLE DE RÉCUPÉRATION :
--   1. Exporter un snapshot des colonnes V2 (`discrepancy_key`, `reopened_from_id`,
--      `season_verified`, `quarantine_reason`, `points_adjustment*`, `failure_reason`) si audit nécessaire.
--   2. Exécuter ce script transactionnel (`BEGIN ... COMMIT`).
--   3. Vérifier ensuite l'état V1 avec `supabase/tests/verify_ligue1_staging_postgres.sql`.

begin;

-- 1. Restauration des RPC V1 exactes (issues de `20261214000000_ligue1_scraping_staging.sql`)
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

-- 2. Suppression des index, triggers, fonctions et contraintes ajoutés par V2
drop index if exists public.uq_ingest_runs_active_run_lock;
drop index if exists public.uq_ingest_staging_standings_validated_rank;
drop index if exists public.uq_ingest_discrepancies_open_key;
drop index if exists public.idx_ingest_discrepancies_key_detected;

drop trigger if exists trg_ingest_discrepancies_ensure_key on public.ingest_discrepancies;
drop function if exists public.ingest_discrepancies_ensure_key();
drop function if exists public.recover_abandoned_ingest_run(uuid, text, text);
drop function if exists public.compute_discrepancy_key(text, text, text, text, text, text, text, text);

alter table public.ingest_staging_clubs
  drop constraint if exists chk_club_validated_season,
  drop column if exists season_verified,
  drop column if exists detected_season,
  drop column if exists quarantine_reason;

alter table public.ingest_staging_players
  drop constraint if exists chk_player_validated_season,
  drop column if exists season_verified,
  drop column if exists detected_season,
  drop column if exists quarantine_reason;

alter table public.ingest_staging_matches
  drop constraint if exists chk_match_validated_consistency,
  drop column if exists season_verified,
  drop column if exists detected_season,
  drop column if exists quarantine_reason;

alter table public.ingest_staging_standings
  drop constraint if exists chk_standing_validated_math,
  drop constraint if exists chk_standing_points_adjustment_reason,
  drop column if exists season_verified,
  drop column if exists detected_season,
  drop column if exists quarantine_reason,
  drop column if exists standing_indicator,
  drop column if exists points_adjustment,
  drop column if exists points_adjustment_reason;

alter table public.ingest_discrepancies
  drop constraint if exists chk_discrepancy_reopen_not_self,
  drop column if exists reopened_from_id,
  drop column if exists discrepancy_key;

alter table public.ingest_runs
  drop column if exists failure_reason,
  drop column if exists last_heartbeat_at;

commit;
