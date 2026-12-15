-- ONZE CI — VÉRIFICATION POST-MIGRATION HARDENING V2 (ROLLBACK AUTOMATIQUE)
-- CIBLE : Base PostgreSQL STAGING isolée uniquement (JAMAIS Production).
-- Tout est exécuté dans BEGIN ... ROLLBACK afin de ne laisser aucune donnée de test.

begin;

-- ---------------------------------------------------------------------------
-- 1. Vérification des colonnes, index, triggers, contraintes, RPC et privilèges
-- ---------------------------------------------------------------------------
do $$
declare
  v_missing_cols int;
  v_missing_idx int;
  v_pub_privs int;
begin
  select count(*) into v_missing_cols
  from (
    values
      ('ingest_discrepancies', 'discrepancy_key'),
      ('ingest_discrepancies', 'reopened_from_id'),
      ('ingest_runs', 'last_heartbeat_at'),
      ('ingest_runs', 'failure_reason'),
      ('ingest_staging_clubs', 'season_verified'),
      ('ingest_staging_clubs', 'detected_season'),
      ('ingest_staging_clubs', 'quarantine_reason'),
      ('ingest_staging_players', 'season_verified'),
      ('ingest_staging_players', 'detected_season'),
      ('ingest_staging_players', 'quarantine_reason'),
      ('ingest_staging_matches', 'season_verified'),
      ('ingest_staging_matches', 'detected_season'),
      ('ingest_staging_matches', 'quarantine_reason'),
      ('ingest_staging_standings', 'season_verified'),
      ('ingest_staging_standings', 'detected_season'),
      ('ingest_staging_standings', 'quarantine_reason'),
      ('ingest_staging_standings', 'standing_indicator'),
      ('ingest_staging_standings', 'points_adjustment'),
      ('ingest_staging_standings', 'points_adjustment_reason')
  ) as req(tbl, col)
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = req.tbl and c.column_name = req.col
  );
  if v_missing_cols > 0 then
    raise exception 'Missing % expected column(s) after V2 hardening migration', v_missing_cols;
  end if;

  select count(*) into v_missing_idx
  from unnest(array[
    'uq_ingest_discrepancies_open_key',
    'uq_ingest_staging_standings_validated_rank',
    'uq_ingest_runs_active_run_lock'
  ]) as i(name)
  where not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and indexname = i.name
  );
  if v_missing_idx > 0 then
    raise exception 'Missing % expected unique index(es)', v_missing_idx;
  end if;

  select count(*) into v_pub_privs
  from information_schema.role_routine_grants
  where routine_schema = 'public'
    and routine_name in (
      'ingest_stage_record',
      'can_promote_staging_record',
      'recover_abandoned_ingest_run',
      'compute_discrepancy_key'
    )
    and grantee in ('PUBLIC', 'anon', 'authenticated');
  if v_pub_privs > 0 then
    raise exception 'Unexpected PUBLIC/anon/authenticated routine privileges on V2 RPCs';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Vecteurs partagés Python/SQL — Preuve d'égalité stricte SHA-256
-- ---------------------------------------------------------------------------
do $$
begin
  if public.compute_discrepancy_key(
    '2026-2027', 'standing', 'standing:2026-2027:isca', 'points', '10namic', '19', 'afad', '14'
  ) <> '119588de0cfd484d1f8f60b17720eb030ca1680dfc3e5548b2baf6151a54cf1f' then
    raise exception 'Shared vector mismatch: basic';
  end if;

  if public.compute_discrepancy_key(
    '2026-2027', 'club', 'club:2026-2027:bouake-fc', 'stadium', '10namic', null, 'afad', 'Stade de la Paix'
  ) <> '72f4d1e5116fa9bad66f01dd9d24961044e6372ce1da9bf1c2757ef8d1c98c80' then
    raise exception 'Shared vector mismatch: null_vs_empty_null';
  end if;

  if public.compute_discrepancy_key(
    '2026-2027', 'club', 'club:2026-2027:bouake-fc', 'stadium', '10namic', '', 'afad', 'Stade de la Paix'
  ) <> 'eeb70c9fbcbf6a11dccbb3b2ef89bbd763bd097ec36c62e1c14b64b1dac13089' then
    raise exception 'Shared vector mismatch: null_vs_empty_str';
  end if;

  if public.compute_discrepancy_key(
    '2026-2027', 'club', 'club:2026-2027:stade-abidjan', 'name', 'club_site:stade', 'Stade d’Abidjan | Élite "A"', '10namic', E'Stade Abidjan\nL1'
  ) <> 'a9f73e39aa6cd359ed4ef7328a9c799d910d8051c0ff4db057de25037e0f982e' then
    raise exception 'Shared vector mismatch: accents_and_pipes';
  end if;

  if public.compute_discrepancy_key(
    '2026-2027', 'match', 'match:2026-2027:j5:yakro-fc-vs-us-tchologo', 'venue', '10namic', E'N|S:123|\\', 'afad', 'S:|N'
  ) <> 'eb3b451e9a5f6473cb8065934ded6c8ff553566990a800264a1a7515c56dca15' then
    raise exception 'Shared vector mismatch: special_delimiters';
  end if;

  raise notice 'V2_SHARED_PYTHON_SQL_HASH_VECTORS_OK';
end $$;

-- ---------------------------------------------------------------------------
-- 3. Tests fonctionnels : trigger, déduplication, réouverture, contraintes, RPC & runs
-- ---------------------------------------------------------------------------
do $$
declare
  v_run1 uuid;
  v_disc1 uuid;
  v_disc2 uuid;
  v_blocked boolean;
  v_res jsonb;
begin
  -- A. Verrou d'exécution actif & récupération auditée
  insert into public.ingest_runs (season, source, status)
  values ('2026-2027', '10namic,afad', 'running')
  returning id into v_run1;

  v_blocked := false;
  begin
    insert into public.ingest_runs (season, source, status)
    values ('2026-2027', '10namic,afad', 'running');
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'uq_ingest_runs_active_run_lock failed to block overlapping running run'; end if;

  perform public.recover_abandoned_ingest_run(v_run1, 'ops@onze-ci', 'Confirmed crashed worker PID 999');

  -- B. Insertion directe d'une divergence (trigger calcule discrepancy_key) + blocage doublon open + réouverture
  insert into public.ingest_discrepancies (
    run_id, season, entity_type, dedupe_key, field_name, primary_source, primary_value,
    secondary_source, secondary_value, severity, blocks_publication, resolution_status
  ) values (
    v_run1, '2026-2027', 'standing', 'standing:2026-2027:isca', 'points', '10namic', '19', 'afad', '14',
    'blocking', true, 'open'
  ) returning id into v_disc1;

  v_blocked := false;
  begin
    insert into public.ingest_discrepancies (
      run_id, season, entity_type, dedupe_key, field_name, primary_source, primary_value,
      secondary_source, secondary_value, severity, blocks_publication, resolution_status
    ) values (
      v_run1, '2026-2027', 'standing', 'standing:2026-2027:isca', 'points', '10namic', '19', 'afad', '14',
      'blocking', true, 'open'
    );
  exception when unique_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'uq_ingest_discrepancies_open_key failed to block duplicate open row'; end if;

  update public.ingest_discrepancies
  set resolution_status = 'accepted_primary', resolved_by = 'admin@onze-ci', resolved_at = now()
  where id = v_disc1;

  insert into public.ingest_discrepancies (
    run_id, season, entity_type, dedupe_key, field_name, primary_source, primary_value,
    secondary_source, secondary_value, severity, blocks_publication, resolution_status, reopened_from_id
  ) values (
    v_run1, '2026-2027', 'standing', 'standing:2026-2027:isca', 'points', '10namic', '19', 'afad', '14',
    'blocking', true, 'open', v_disc1
  ) returning id into v_disc2;

  -- C. Pénalité administrative FTF documentée vs non documentée
  v_blocked := false;
  begin
    perform public.ingest_stage_record('ingest_staging_standings', jsonb_build_object(
      'run_id', v_run1, 'source', '10namic', 'url', 'https://10namic.ci/', 'season', '2026-2027',
      'validation_status', 'validated', 'dedupe_key', 'standing:2026-2027:zoman-fc', 'payload_hash', 'z1',
      'club_slug', 'zoman-fc', 'club_name', 'Zoman FC', 'rank', 5,
      'played', 4, 'won', 2, 'drawn', 1, 'lost', 1, 'goals_for', 5, 'goals_against', 3, 'goal_diff', 2,
      'points', 4, 'points_adjustment', -3, 'season_verified', true
    ));
  exception when check_violation then
    v_blocked := true;
  end;
  if not v_blocked then raise exception 'Undocumented points_adjustment was allowed'; end if;

  v_res := public.ingest_stage_record('ingest_staging_standings', jsonb_build_object(
    'run_id', v_run1, 'source', '10namic', 'url', 'https://10namic.ci/', 'season', '2026-2027',
    'validation_status', 'validated', 'dedupe_key', 'standing:2026-2027:zoman-fc', 'payload_hash', 'z2',
    'club_slug', 'zoman-fc', 'club_name', 'Zoman FC', 'rank', 5,
    'played', 4, 'won', 2, 'drawn', 1, 'lost', 1, 'goals_for', 5, 'goals_against', 3, 'goal_diff', 2,
    'points', 4, 'points_adjustment', -3, 'points_adjustment_reason', 'Sanction FTF -3 pts',
    'standing_indicator', '-1', 'season_verified', true
  ));
  if v_res->>'action' <> 'inserted' then
    raise exception 'Documented FTF points penalty standing failed: %', v_res;
  end if;

  -- D. Saison non vérifiée bloquée sur club / match
  v_res := public.ingest_stage_record('ingest_staging_clubs', jsonb_build_object(
    'run_id', v_run1, 'source', '10namic', 'url', 'https://10namic.ci/', 'season', '2026-2027',
    'validation_status', 'pending', 'dedupe_key', 'club:2026-2027:us-tchologo', 'payload_hash', 'c1',
    'canonical_slug', 'us-tchologo', 'name', 'US Tchologo', 'season_verified', false
  ));
  if public.can_promote_staging_record('club', 'club:2026-2027:us-tchologo', '2026-2027', 'validated') then
    raise exception 'Unverified season club was unexpectedly promotable';
  end if;

  raise notice 'V2_HARDENING_POST_VERIFY_OK';
end $$;

rollback;
