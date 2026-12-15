-- =============================================================================
-- ONZE CI — PRÉ-AUDIT POSTGRESQL V2 STRICTEMENT LECTURE SEULE (STAGING UNIQUEMENT)
-- Fichier : supabase/proposals/20261215000002_ligue1_staging_hardening_pre_audit_v2.sql
--
-- GARANTIES ABSOLUES :
--   1. Exécuté exclusivement dans `BEGIN TRANSACTION READ ONLY; ... COMMIT;`.
--   2. Refuse immédiatement de continuer si `transaction_read_only <> 'on'`.
--   3. Zéro INSERT, UPDATE, DELETE, DDL, ni appel RPC à effet de bord.
--   4. Ne suppose jamais que `pgcrypto` est déjà installé ni dans un schéma fixe.
--   5. Ne modifie aucune donnée existante ni la table de Production.
-- =============================================================================

begin transaction read only;

-- ---------------------------------------------------------------------------
-- 0. Garde impératif de lecture seule
-- Résultat attendu : aucune erreur ; échec immédiat si exécuté hors READ ONLY.
-- ---------------------------------------------------------------------------
do $$
begin
  if current_setting('transaction_read_only') <> 'on' then
    raise exception 'ABORT PRE-AUDIT: transaction_read_only must be ON (current=%)', current_setting('transaction_read_only');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Inventaire des extensions et disponibilité du hash SHA-256 (pgcrypto)
-- Résultat attendu :
--   - `pgcrypto` présent dans `installed_extensions` (sinon vérifié disponible
--     dans `pg_available_extensions` pour la migration V2).
--   - `digest_functions` montre le schéma exact (`extensions` ou `public`).
-- ---------------------------------------------------------------------------
select
  e.extname as installed_extension,
  n.nspname as extension_schema,
  e.extversion as version
from pg_extension e
join pg_namespace n on n.oid = e.extnamespace
where e.extname in ('pgcrypto', 'uuid-ossp')
order by e.extname;

select
  name as available_extension,
  default_version,
  installed_version
from pg_available_extensions
where name = 'pgcrypto';

select
  n.nspname as function_schema,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as signature
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname in ('digest', 'compute_discrepancy_key')
order by n.nspname, p.proname, signature;

-- ---------------------------------------------------------------------------
-- 2. Inventaire des 8 tables `ingest_*` attendues
-- Résultat attendu : 8 lignes avec `exists_in_public = true` et `rls_enabled = true`.
-- ---------------------------------------------------------------------------
with expected(table_name) as (
  values
    ('ingest_runs'),
    ('ingest_raw_snapshots'),
    ('ingest_staging_clubs'),
    ('ingest_staging_players'),
    ('ingest_staging_matches'),
    ('ingest_staging_standings'),
    ('ingest_discrepancies'),
    ('ingest_error_logs')
)
select
  e.table_name,
  (c.oid is not null) as exists_in_public,
  coalesce(c.relrowsecurity, false) as rls_enabled,
  coalesce(c.relforcerowsecurity, false) as force_rls
from expected e
left join pg_namespace n on n.nspname = 'public'
left join pg_class c on c.relnamespace = n.oid and c.relname = e.table_name and c.relkind = 'r'
order by e.table_name;

-- ---------------------------------------------------------------------------
-- 3. Inventaire des colonnes et types réellement installés sur `ingest_*`
-- Résultat attendu : liste complète des colonnes V1 (et éventuelles colonnes V2
-- déjà présentes si la migration a déjà été testée/appliquée).
-- ---------------------------------------------------------------------------
select
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  is_nullable,
  column_default
from information_schema.columns
where table_schema = 'public'
  and table_name like 'ingest\_%' escape '\'
order by table_name, ordinal_position;

-- ---------------------------------------------------------------------------
-- 4. Inventaire des contraintes et index existants (détection de conflits V2)
-- Résultat attendu : présence des contraintes V1 (`chk_*`) et des index
-- `uq_ingest_staging_*_current` ; absence d'index incompatibles portant les
-- noms cibles de V2 avec une autre définition.
-- ---------------------------------------------------------------------------
select
  c.relname as table_name,
  con.conname as constraint_name,
  con.contype as constraint_type,
  pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname like 'ingest\_%' escape '\'
order by c.relname, con.conname;

select
  tablename as table_name,
  indexname as index_name,
  indexdef as definition
from pg_indexes
where schemaname = 'public'
  and tablename like 'ingest\_%' escape '\'
order by tablename, indexname;

-- ---------------------------------------------------------------------------
-- 5. Inventaire des fonctions / RPC staging et de leurs signatures exactes
-- Résultat attendu : `ingest_stage_record(p_table_name text, p_record jsonb)`
-- et `can_promote_staging_record(p_entity_type text, p_dedupe_key text, p_season text, p_validation_status text)`,
-- en `SECURITY INVOKER` avec `search_path` fixé.
-- ---------------------------------------------------------------------------
select
  n.nspname as schema_name,
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as identity_args,
  pg_get_function_result(p.oid) as return_type,
  p.prosecdef as is_security_definer,
  p.proconfig as config_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'ingest_stage_record',
    'can_promote_staging_record',
    'compute_discrepancy_key',
    'ingest_discrepancies_ensure_key',
    'recover_abandoned_ingest_run'
  )
order by p.proname;

-- ---------------------------------------------------------------------------
-- 6. Vérification RLS (politiques) et privilèges tables / RPC
-- Résultat attendu :
--   - Chaque table `ingest_*` possède une politique pour `service_role`.
--   - `anon`, `authenticated` et `PUBLIC` n'ont ZÉRO privilège sur les 8
--     tables et ZÉRO droit EXECUTE sur les fonctions staging (0 ligne ci-dessous).
-- ---------------------------------------------------------------------------
select
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd
from pg_policies
where schemaname = 'public'
  and tablename like 'ingest\_%' escape '\'
order by tablename, policyname;

select
  table_name,
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name like 'ingest\_%' escape '\'
  and grantee in ('PUBLIC', 'anon', 'authenticated')
order by table_name, grantee, privilege_type;

select
  routine_name,
  grantee,
  privilege_type
from information_schema.role_routine_grants
where routine_schema = 'public'
  and routine_name in (
    'ingest_stage_record',
    'can_promote_staging_record',
    'compute_discrepancy_key',
    'recover_abandoned_ingest_run'
  )
  and grantee in ('PUBLIC', 'anon', 'authenticated')
order by routine_name, grantee;

-- ---------------------------------------------------------------------------
-- 7. Décompte global de volumétrie actuelle sur STAGING
-- Résultat attendu : vue synthétique de chaque table `ingest_*`.
-- ---------------------------------------------------------------------------
select 'ingest_runs' as table_name, count(*) as row_count from public.ingest_runs
union all select 'ingest_raw_snapshots', count(*) from public.ingest_raw_snapshots
union all select 'ingest_staging_clubs', count(*) from public.ingest_staging_clubs
union all select 'ingest_staging_players', count(*) from public.ingest_staging_players
union all select 'ingest_staging_matches', count(*) from public.ingest_staging_matches
union all select 'ingest_staging_standings', count(*) from public.ingest_staging_standings
union all select 'ingest_discrepancies', count(*) from public.ingest_discrepancies
union all select 'ingest_error_logs', count(*) from public.ingest_error_logs
order by table_name;

-- ---------------------------------------------------------------------------
-- 8. Divergences `open` et doublons bloquants pour `uq_ingest_discrepancies_open_key`
-- NOTE : Ce contrôle n'appelle PAS `digest()` afin de fonctionner même si
-- `pgcrypto` n'est pas encore installée ou se trouve dans un autre schéma.
-- Résultat attendu :
--   - Vue de synthèse `resolution_status` ;
--   - `0 ligne` sur les doublons `open` (toute ligne bloque V2 jusqu'à revue humaine).
-- ---------------------------------------------------------------------------
select
  resolution_status,
  severity,
  count(*) as count
from public.ingest_discrepancies
group by resolution_status, severity
order by resolution_status, severity;

select
  season,
  entity_type,
  dedupe_key,
  field_name,
  primary_source,
  primary_value,
  secondary_source,
  secondary_value,
  count(*) as duplicate_open_count,
  array_agg(id order by detected_at asc) as discrepancy_ids,
  concat_ws(
    '|',
    'v1',
    'S:' || encode(convert_to(season, 'UTF8'), 'hex'),
    'S:' || encode(convert_to(entity_type, 'UTF8'), 'hex'),
    'S:' || encode(convert_to(dedupe_key, 'UTF8'), 'hex'),
    'S:' || encode(convert_to(field_name, 'UTF8'), 'hex'),
    'S:' || encode(convert_to(primary_source, 'UTF8'), 'hex'),
    case when primary_value is null then 'N' else 'S:' || encode(convert_to(primary_value, 'UTF8'), 'hex') end,
    'S:' || encode(convert_to(secondary_source, 'UTF8'), 'hex'),
    case when secondary_value is null then 'N' else 'S:' || encode(convert_to(secondary_value, 'UTF8'), 'hex') end
  ) as canonical_preimage
from public.ingest_discrepancies
where resolution_status = 'open'
group by
  season,
  entity_type,
  dedupe_key,
  field_name,
  primary_source,
  primary_value,
  secondary_source,
  secondary_value
having count(*) > 1;

-- ---------------------------------------------------------------------------
-- 9. Runs actifs ou potentiellement abandonnés (`status = 'running'`)
-- Résultat attendu :
--   - Liste de tous les runs `running` avec ancienneté.
--   - `0 ligne` sur les conflits `(competition_slug, season, source)` ; tout
--     conflit bloque `uq_ingest_runs_active_run_lock` dans V2.
-- ---------------------------------------------------------------------------
select
  id,
  competition_slug,
  season,
  source,
  started_at,
  now() - started_at as elapsed_since_start
from public.ingest_runs
where status = 'running'
order by started_at asc;

select
  competition_slug,
  season,
  source,
  count(*) as running_conflict_count,
  array_agg(id order by started_at asc) as conflicting_run_ids
from public.ingest_runs
where status = 'running'
group by competition_slug, season, source
having count(*) > 1;

-- ---------------------------------------------------------------------------
-- 10. Lignes `validated` / `promoted` antérieures au suivi `season_verified`
-- Résultat attendu : `0 ligne` avant la migration V2 initiale (si > 0 et que
-- `season_verified` n'existe pas encore, V2 refusera de s'appliquer afin de
-- ne jamais promouvoir/valider automatiquement sans vérification de saison).
-- ---------------------------------------------------------------------------
select 'ingest_staging_clubs' as table_name, validation_status, count(*) as row_count
from public.ingest_staging_clubs
where validation_status in ('validated', 'promoted')
group by validation_status
union all
select 'ingest_staging_players', validation_status, count(*)
from public.ingest_staging_players
where validation_status in ('validated', 'promoted')
group by validation_status
union all
select 'ingest_staging_matches', validation_status, count(*)
from public.ingest_staging_matches
where validation_status in ('validated', 'promoted')
group by validation_status
union all
select 'ingest_staging_standings', validation_status, count(*)
from public.ingest_staging_standings
where validation_status in ('validated', 'promoted')
group by validation_status
order by table_name, validation_status;

-- ---------------------------------------------------------------------------
-- 11. Rangs dupliqués sur `ingest_staging_standings`
-- Résultat attendu :
--   - Requête A (bloquante pour V2) : `0 ligne` parmi `validated` / `promoted`.
--   - Requête B (informative) : doublons sur autres statuts (`pending`/`rejected`).
-- ---------------------------------------------------------------------------
select
  source,
  season,
  rank,
  count(*) as validated_duplicate_rank_count,
  array_agg(dedupe_key order by collected_at desc) as dedupe_keys
from public.ingest_staging_standings
where is_current = true
  and validation_status in ('validated', 'promoted')
  and rank is not null
group by source, season, rank
having count(*) > 1;

select
  source,
  season,
  rank,
  array_agg(validation_status order by collected_at desc) as statuses,
  array_agg(dedupe_key order by collected_at desc) as dedupe_keys
from public.ingest_staging_standings
where is_current = true
  and rank is not null
group by source, season, rank
having count(*) > 1;

-- ---------------------------------------------------------------------------
-- 12. Anomalies mathématiques classements & incohérences matchs incompatibles V2
-- Résultat attendu : `0 ligne` sur les enregistrements `validated` / `promoted`.
-- Toute ligne ci-dessous violerait `chk_standing_validated_math` ou
-- `chk_match_validated_consistency` lors de la migration V2.
-- ---------------------------------------------------------------------------
select
  id,
  source,
  season,
  dedupe_key,
  validation_status,
  rank,
  played,
  won,
  drawn,
  lost,
  goals_for,
  goals_against,
  goal_diff,
  points
from public.ingest_staging_standings
where (played is not null and won is not null and drawn is not null and lost is not null and played <> won + drawn + lost)
   or (played is not null and (coalesce(won, 0) + coalesce(drawn, 0) + coalesce(lost, 0)) > played)
   or (points is not null and won is not null and drawn is not null and points <> (3 * won) + drawn)
   or (goal_diff is not null and goals_for is not null and goals_against is not null and goal_diff <> goals_for - goals_against);

select
  id,
  source,
  season,
  dedupe_key,
  validation_status,
  status,
  home_score,
  away_score
from public.ingest_staging_matches
where (home_score is null) <> (away_score is null)
   or (status = 'finished' and (home_score is null or away_score is null))
   or (status in ('scheduled', 'postponed', 'cancelled') and (home_score is not null or away_score is not null))
   or (validation_status in ('validated', 'promoted') and status in ('unknown', 'live', 'suspended'));

-- ---------------------------------------------------------------------------
-- 13. Doublons `is_current = true` sur les 4 tables staging (intégrité V1)
-- Résultat attendu : `0 ligne` (garanti par `uq_ingest_staging_*_current`).
-- ---------------------------------------------------------------------------
select 'ingest_staging_clubs' as table_name, source, season, dedupe_key, count(*) as current_count
from public.ingest_staging_clubs
where is_current = true
group by source, season, dedupe_key
having count(*) > 1
union all
select 'ingest_staging_players', source, season, dedupe_key, count(*)
from public.ingest_staging_players
where is_current = true
group by source, season, dedupe_key
having count(*) > 1
union all
select 'ingest_staging_matches', source, season, dedupe_key, count(*)
from public.ingest_staging_matches
where is_current = true
group by source, season, dedupe_key
having count(*) > 1
union all
select 'ingest_staging_standings', source, season, dedupe_key, count(*)
from public.ingest_staging_standings
where is_current = true
group by source, season, dedupe_key
having count(*) > 1;

commit;
