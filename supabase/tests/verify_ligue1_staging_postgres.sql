-- ONZE CI — Phase 3 Real PostgreSQL Staging Validation Script
-- Target: ISOLATED STAGING PostgreSQL ONLY (NEVER run against production).
-- Wraps all writes inside BEGIN ... ROLLBACK so test fixtures leave zero rows behind.

begin;

-- ---------------------------------------------------------------------------
-- 1. Schema, Tables, Unique Indexes, FKs, Functions & Privilege Audit
-- ---------------------------------------------------------------------------
do $$
declare
  v_missing int;
  v_rls_disabled int;
  v_anon_privs int;
  v_func_privs int;
begin
  select count(*) into v_missing
  from unnest(array[
    'ingest_runs',
    'ingest_raw_snapshots',
    'ingest_staging_clubs',
    'ingest_staging_players',
    'ingest_staging_matches',
    'ingest_staging_standings',
    'ingest_discrepancies',
    'ingest_error_logs'
  ]) as t(name)
  where not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = t.name
  );
  if v_missing > 0 then
    raise exception 'Missing % ingest_* staging table(s)', v_missing;
  end if;

  select count(*) into v_rls_disabled
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname like 'ingest_%'
    and c.relkind = 'r'
    and c.relrowsecurity = false;
  if v_rls_disabled > 0 then
    raise exception 'RLS disabled on % ingest_* table(s)', v_rls_disabled;
  end if;

  select count(*) into v_anon_privs
  from information_schema.role_table_grants
  where table_schema = 'public'
    and table_name like 'ingest_%'
    and grantee in ('PUBLIC', 'anon', 'authenticated');
  if v_anon_privs > 0 then
    raise exception 'Unexpected table grants to PUBLIC/anon/authenticated on ingest_*';
  end if;

  select count(*) into v_func_privs
  from information_schema.role_routine_grants
  where routine_schema = 'public'
    and routine_name in ('ingest_stage_record', 'can_promote_staging_record')
    and grantee in ('PUBLIC', 'anon', 'authenticated');
  if v_func_privs > 0 then
    raise exception 'Unexpected EXECUTE grants to PUBLIC/anon/authenticated on staging RPCs';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Functional, Versioning, FK, CHECK & SQL Injection Tests (service_role)
-- ---------------------------------------------------------------------------
do $$
declare
  v_run_id uuid;
  v_snap_id uuid;
  v_res jsonb;
  v_curr_count int;
  v_v1_id uuid;
  v_v2_id uuid;
  v_gate boolean;
  v_blocked boolean;
begin
  -- Run & raw snapshot parent rows
  insert into public.ingest_runs (season, source, provider_mode, status)
  values ('2025-2026', 'afad,10namic', 'scraper', 'running')
  returning id into v_run_id;

  insert into public.ingest_raw_snapshots (run_id, source, url, season, content_hash, http_status, raw_html)
  values (v_run_id, 'afad', 'https://afad.ci/equipe/', '2025-2026', 'hash-snap-1', 200, '<html>ok</html>')
  returning id into v_snap_id;

  -- A. SQL injection via p_table_name MUST fail
  v_blocked := false;
  begin
    perform public.ingest_stage_record('ingest_staging_clubs; drop table public.ingest_runs;--', '{}'::jsonb);
  exception when others then
    v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'SQL injection check failed: unsupported table name was not rejected';
  end if;

  -- B. Insert 4 entity types via ingest_stage_record
  v_res := public.ingest_stage_record('ingest_staging_clubs', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', 'afad', 'url', 'https://afad.ci/',
    'season', '2025-2026', 'validation_status', 'pending', 'dedupe_key', 'club:2025-2026:afad-plateau',
    'payload_hash', 'club-h1', 'canonical_slug', 'afad-plateau', 'name', 'AFAD Plateau'
  ));
  if v_res->>'action' <> 'inserted' then
    raise exception 'Expected inserted club, got %', v_res;
  end if;

  v_res := public.ingest_stage_record('ingest_staging_players', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', 'afad', 'url', 'https://afad.ci/equipe/',
    'season', '2025-2026', 'validation_status', 'pending', 'dedupe_key', 'player:2025-2026:afad-plateau:kacou-luc',
    'payload_hash', 'player-h1', 'club_slug', 'afad-plateau', 'club_name', 'AFAD Plateau',
    'club_ownership_verified', true, 'ownership_note', 'Verified https://afad.ci/equipe/ [snap:hash-snap-1]',
    'full_name', 'Kacou Luc', 'shirt_number', 16, 'stats_json', null, 'season_verified', true
  ));
  if v_res->>'action' <> 'inserted' then
    raise exception 'Expected inserted player, got %', v_res;
  end if;

  v_res := public.ingest_stage_record('ingest_staging_matches', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', '10namic', 'url', 'https://10namic.ci/competitions/ligue-1',
    'season', '2025-2026', 'validation_status', 'pending', 'dedupe_key', 'match:2025-2026:j1:afad-plateau-vs-asec-mimosas',
    'payload_hash', 'match-h1', 'matchday', 1, 'home_club_slug', 'afad-plateau', 'home_club_name', 'AFAD Plateau',
    'away_club_slug', 'asec-mimosas', 'away_club_name', 'ASEC Mimosas', 'status', 'finished', 'home_score', 1, 'away_score', 1
  ));
  if v_res->>'action' <> 'inserted' then
    raise exception 'Expected inserted match, got %', v_res;
  end if;

  v_res := public.ingest_stage_record('ingest_staging_standings', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', '10namic', 'url', 'https://10namic.ci/competitions/ligue-1',
    'season', '2025-2026', 'validation_status', 'pending', 'dedupe_key', 'standing:2025-2026:isca',
    'payload_hash', 'st-h1', 'club_slug', 'isca', 'club_name', 'ISCA', 'rank', 2, 'played', 9, 'points', 16
  ));
  v_v1_id := (v_res->>'id')::uuid;
  if v_res->>'action' <> 'inserted' then
    raise exception 'Expected inserted standing, got %', v_res;
  end if;

  -- C. Dedupe skip & version rotation
  v_res := public.ingest_stage_record('ingest_staging_standings', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', '10namic', 'url', 'https://10namic.ci/competitions/ligue-1',
    'season', '2025-2026', 'validation_status', 'pending', 'dedupe_key', 'standing:2025-2026:isca',
    'payload_hash', 'st-h1', 'club_slug', 'isca', 'club_name', 'ISCA', 'rank', 2, 'played', 9, 'points', 16
  ));
  if v_res->>'action' <> 'unchanged_skipped' then
    raise exception 'Expected unchanged_skipped, got %', v_res;
  end if;

  v_res := public.ingest_stage_record('ingest_staging_standings', jsonb_build_object(
    'run_id', v_run_id, 'raw_snapshot_id', v_snap_id, 'source', '10namic', 'url', 'https://10namic.ci/competitions/ligue-1',
    'season', '2025-2026', 'validation_status', 'validated', 'dedupe_key', 'standing:2025-2026:isca',
    'payload_hash', 'st-h2', 'club_slug', 'isca', 'club_name', 'ISCA', 'rank', 1, 'played', 9, 'points', 19,
    'season_verified', true
  ));
  v_v2_id := (v_res->>'id')::uuid;
  if v_res->>'action' <> 'versioned' or (v_res->>'previous_version_id')::uuid <> v_v1_id then
    raise exception 'Expected versioned row chained to v1, got %', v_res;
  end if;

  select count(*) into v_curr_count
  from public.ingest_staging_standings
  where source = '10namic' and season = '2025-2026' and dedupe_key = 'standing:2025-2026:isca' and is_current = true;
  if v_curr_count <> 1 then
    raise exception 'Expected exactly 1 current version, got %', v_curr_count;
  end if;

  -- D. Negative CHECK & FK tests
  -- D1. Foreign key failure on bad raw_snapshot_id
  v_blocked := false;
  begin
    insert into public.ingest_staging_clubs (source, url, season, dedupe_key, payload_hash, canonical_slug, name, raw_snapshot_id)
    values ('afad', 'https://afad.ci/', '2025-2026', 'club:2025-2026:test', 'h', 'test', 'Test', gen_random_uuid());
  exception when foreign_key_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'FK raw_snapshot_id failed to block orphan'; end if;

  -- D2. AFAD player on non-AFAD club MUST fail CHECK
  v_blocked := false;
  begin
    insert into public.ingest_staging_players (
      source, url, season, validation_status, dedupe_key, payload_hash,
      club_slug, club_name, club_ownership_verified, ownership_note, full_name
    ) values (
      'afad', 'https://afad.ci/equipe/', '2025-2026', 'validated',
      'player:2025-2026:asec-mimosas:fake', 'h', 'asec-mimosas', 'ASEC Mimosas', true, 'note', 'Fake'
    );
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'chk_afad_squad_ownership_only failed to block non-AFAD club'; end if;

  -- D3. AFAD player on external domain MUST fail CHECK
  v_blocked := false;
  begin
    insert into public.ingest_staging_players (
      source, url, season, validation_status, dedupe_key, payload_hash,
      club_slug, club_name, club_ownership_verified, ownership_note, full_name
    ) values (
      'afad', 'https://evil.example/equipe/', '2025-2026', 'pending',
      'player:2025-2026:afad-plateau:fake2', 'h', 'afad-plateau', 'AFAD Plateau', true, 'note', 'Fake2'
    );
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'chk_afad_squad_ownership_only failed to block external domain'; end if;

  -- D4. Validated player without ownership_note MUST fail CHECK
  v_blocked := false;
  begin
    insert into public.ingest_staging_players (
      source, url, season, validation_status, dedupe_key, payload_hash,
      club_slug, club_name, club_ownership_verified, ownership_note, full_name
    ) values (
      'club_official_site', 'https://asec.ci/effectif', '2025-2026', 'validated',
      'player:2025-2026:asec-mimosas:no-note', 'h', 'asec-mimosas', 'ASEC Mimosas', true, '  ', 'No Note'
    );
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'chk_player_validated_requires_ownership failed to block empty note'; end if;

  -- D5. Season/dedupe_key mismatch MUST fail CHECK
  v_blocked := false;
  begin
    insert into public.ingest_staging_standings (
      source, url, season, dedupe_key, payload_hash, club_slug, club_name
    ) values ('10namic', 'https://10namic.ci/', '2025-2026', 'standing:2024-2025:isca', 'h', 'isca', 'ISCA');
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'chk_standing_dedupe_key_season failed to block cross-season key'; end if;

  -- D6. Blocking discrepancy marked ignored MUST fail CHECK
  v_blocked := false;
  begin
    insert into public.ingest_discrepancies (
      season, entity_type, dedupe_key, field_name, primary_source, primary_value,
      secondary_source, secondary_value, severity, blocks_publication, resolution_status, resolved_at, resolved_by
    ) values (
      '2025-2026', 'standing', 'standing:2025-2026:isca', 'points', '10namic', '19', 'afad', '14',
      'blocking', true, 'ignored', now(), 'admin@onze-ci'
    );
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'chk_discrepancy_blocking_not_ignored failed'; end if;

  -- E. Publication Gate Tests (can_promote_staging_record)
  -- E1. Pending club -> FALSE
  if public.can_promote_staging_record('club', 'club:2025-2026:afad-plateau', '2025-2026', 'pending') then
    raise exception 'Pending record unexpectedly promotable';
  end if;

  -- E2. Validated standing WITHOUT discrepancy -> TRUE
  if not public.can_promote_staging_record('standing', 'standing:2025-2026:isca', '2025-2026', 'validated') then
    raise exception 'Clean validated standing should be promotable';
  end if;

  -- E3. Wrong season or fake key -> FALSE
  if public.can_promote_staging_record('standing', 'standing:2025-2026:isca', '2024-2025', 'validated') then
    raise exception 'Cross-season call should return FALSE';
  end if;
  if public.can_promote_staging_record('standing', 'standing:2025-2026:fake-club', '2025-2026', 'validated') then
    raise exception 'Fake dedupe_key should return FALSE';
  end if;

  -- E4. Open blocking discrepancy blocks even validated standing -> FALSE
  insert into public.ingest_discrepancies (
    run_id, season, entity_type, dedupe_key, field_name, primary_source, primary_value,
    secondary_source, secondary_value, severity, blocks_publication, resolution_status
  ) values (
    v_run_id, '2025-2026', 'standing', 'standing:2025-2026:isca', 'points', '10namic', '19', 'afad', '14',
    'blocking', true, 'open'
  );
  if public.can_promote_staging_record('standing', 'standing:2025-2026:isca', '2025-2026', 'validated') then
    raise exception 'Open discrepancy failed to block promotion';
  end if;

  -- E5. Sibling divergent source blocks promotion even when one source is validated
  insert into public.ingest_staging_standings (
    run_id, source, url, season, validation_status, dedupe_key, payload_hash, club_slug, club_name, rank, points
  ) values (
    v_run_id, 'afad', 'https://afad.ci/', '2025-2026', 'divergent', 'standing:2025-2026:isca', 'st-afad-div', 'isca', 'ISCA', 3, 14
  );
  delete from public.ingest_discrepancies where dedupe_key = 'standing:2025-2026:isca';
  if public.can_promote_staging_record('standing', 'standing:2025-2026:isca', '2025-2026', 'validated') then
    raise exception 'Sibling divergent source failed to block promotion';
  end if;

  -- E6. Direct post-validation tampering on player ownership MUST be blocked by CHECK
  update public.ingest_staging_players set validation_status = 'validated'
  where dedupe_key = 'player:2025-2026:afad-plateau:kacou-luc';

  v_blocked := false;
  begin
    update public.ingest_staging_players set club_ownership_verified = false
    where dedupe_key = 'player:2025-2026:afad-plateau:kacou-luc';
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Post-validation tampering on club_ownership_verified was allowed'; end if;

  raise notice 'PHASE3_SQL_FUNCTIONAL_AND_GATE_CHECKS_OK';
end $$;

-- ---------------------------------------------------------------------------
-- 3. RLS & Privilege Tests for anon and authenticated across ALL 8 tables + 2 RPCs
-- ---------------------------------------------------------------------------
do $$
declare
  v_denied boolean;
  v_role text;
  v_tbl text;
begin
  foreach v_role in array array['anon', 'authenticated']
  loop
    execute format('set local role %I', v_role);

    foreach v_tbl in array array[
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
      v_denied := false;
      begin
        execute format('select 1 from public.%I limit 1', v_tbl);
      exception when insufficient_privilege then
        v_denied := true;
      end;
      if not v_denied then
        raise exception 'Role % unexpectedly accessed table public.%', v_role, v_tbl;
      end if;
    end loop;

    v_denied := false;
    begin
      perform public.can_promote_staging_record('club', 'club:2025-2026:afad-plateau', '2025-2026', 'validated');
    exception when insufficient_privilege then
      v_denied := true;
    end;
    if not v_denied then
      raise exception 'Role % unexpectedly executed can_promote_staging_record', v_role;
    end if;

    v_denied := false;
    begin
      perform public.ingest_stage_record('ingest_staging_clubs', '{}'::jsonb);
    exception when insufficient_privilege then
      v_denied := true;
    end;
    if not v_denied then
      raise exception 'Role % unexpectedly executed ingest_stage_record', v_role;
    end if;

    reset role;
  end loop;

  raise notice 'PHASE3_SQL_RLS_AND_PRIVILEGES_OK';
end $$;

rollback;
