-- ONZE CI — PRÉ-AUDIT COMPLET EN LECTURE SEULE STAGING (PHASE 3.21)
-- STATUT : SCRIPT STRICTEMENT EN LECTURE SEULE (PROPOSITION LOCALE — NON EXÉCUTÉ).
-- CIBLE : Supabase STAGING uniquement (`rolpapzbszmfdhrfqkfy`). JAMAIS Production (`nbstkcvovldxjqddvrvn`).
-- GARANTIE : Requêtes SELECT uniquement (zéro DDL, zéro DML, zéro effet de bord).

-- 1. Identité de session, version PostgreSQL et mode lecture seule
select
  current_database() as database_name,
  current_user as connected_role,
  current_setting('server_version') as postgres_version,
  current_setting('transaction_read_only') as transaction_read_only,
  current_setting('search_path') as search_path;

-- 2. Inventaire des tables admin_* et ingest_* + activation RLS
select
  c.relname as table_name,
  n.nspname as schema_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
  and (c.relname like 'admin_%' or c.relname like 'ingest_%')
order by c.relname;

-- 3. Structure complète (colonnes, types, nullabilité, valeurs par défaut)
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
  and (table_name like 'admin_%' or table_name like 'ingest_%')
order by table_name, ordinal_position;

-- 4. Contraintes d'intégrité (PK, FK, UNIQUE, CHECK)
select
  conrelid::regclass::text as table_name,
  conname as constraint_name,
  contype as constraint_type,
  pg_get_constraintdef(oid) as definition
from pg_constraint
where connamespace = 'public'::regnamespace
  and (conrelid::regclass::text like 'admin_%' or conrelid::regclass::text like 'ingest_%'
       or conrelid::regclass::text like 'public.admin_%' or conrelid::regclass::text like 'public.ingest_%')
order by table_name, contype, conname;

-- 5. Index (y compris index uniques et partiels)
select
  tablename as table_name,
  indexname as index_name,
  indexdef
from pg_indexes
where schemaname = 'public'
  and (tablename like 'admin_%' or tablename like 'ingest_%')
order by tablename, indexname;

-- 6. Politiques RLS actives
select
  tablename as table_name,
  policyname as policy_name,
  permissive,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and (tablename like 'admin_%' or tablename like 'ingest_%')
order by tablename, policyname;

-- 7. Privilèges de table (PUBLIC, anon, authenticated, service_role)
select
  table_name,
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and (table_name like 'admin_%' or table_name like 'ingest_%')
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by table_name, grantee, privilege_type;

-- 8. Audit des fonctions et RPC (SECURITY DEFINER vs INVOKER, search_path)
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as args,
  case when p.prosecdef then 'SECURITY DEFINER' else 'SECURITY INVOKER' end as security_mode,
  coalesce(array_to_string(p.proconfig, ', '), '(none)') as config_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_onze_admin',
    'prevent_admin_audit_mutation',
    'get_approved_club_aliases',
    'get_admin_governance_counts',
    'ingest_stage_record',
    'can_promote_staging_record',
    'admin_rpc_upsert_club_alias',
    'admin_rpc_delete_draft_alias',
    'admin_rpc_review_anomaly',
    'admin_rpc_record_match_arbitration',
    'admin_rpc_upsert_anomalies'
  )
order by p.proname;

-- 9. Droits EXECUTE sur les fonctions et RPC
select
  routine_name,
  grantee,
  privilege_type
from information_schema.role_routine_grants
where routine_schema = 'public'
  and routine_name in (
    'is_onze_admin',
    'prevent_admin_audit_mutation',
    'get_approved_club_aliases',
    'get_admin_governance_counts',
    'ingest_stage_record',
    'can_promote_staging_record',
    'admin_rpc_upsert_club_alias',
    'admin_rpc_delete_draft_alias',
    'admin_rpc_review_anomaly',
    'admin_rpc_record_match_arbitration',
    'admin_rpc_upsert_anomalies'
  )
  and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
order by routine_name, grantee, privilege_type;

-- 10. Triggers d'immuabilité
select
  event_object_table as table_name,
  trigger_name,
  event_manipulation,
  action_timing
from information_schema.triggers
where trigger_schema = 'public'
  and trigger_name in (
    'trg_admin_audit_logs_immutable',
    'trg_admin_club_alias_history_immutable'
  )
order by table_name, trigger_name, event_manipulation;

-- 11. Non-régression J2 / J5 et comptage matchs actifs (table ingest_staging_matches)
select
  count(*) filter (where is_current = true) as active_matches_count,
  count(*) as total_match_versions
from public.ingest_staging_matches;

select
  season,
  source,
  dedupe_key,
  status,
  home_score,
  away_score,
  validation_status,
  is_current
from public.ingest_staging_matches
where is_current = true
  and dedupe_key in (
    'match:2026-2027:j2:asec-mimosas-vs-stella-club',
    'match:2026-2027:j5:sol-fc-vs-es-agboville'
  )
order by dedupe_key, source;

-- 12. Référentiel des clubs observés dans ingest_staging_clubs (si alimentée)
select
  canonical_slug,
  count(distinct source) as source_count,
  array_agg(distinct name order by name) as raw_names
from public.ingest_staging_clubs
where is_current = true
group by canonical_slug
order by canonical_slug;
