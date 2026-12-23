-- ONZE CI — VÉRIFICATION POST-ACTIVATION & SÉCURITÉ RLS (PHASE 3.18 — LECTURE SEULE)
-- STATUT : PROPOSITION LOCALE — NON EXÉCUTÉ.
-- CIBLE : STAGING uniquement (`rolpapzbszmfdhrfqkfy`) après approbation et application éventuelle.

-- 1. Vérifier l'activation RLS sur toutes les tables `admin_*`
select
  relname as table_name,
  relrowsecurity as rls_enabled,
  relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and relname in (
    'admin_club_identities',
    'admin_club_aliases',
    'admin_club_alias_history',
    'admin_anomaly_proposals',
    'admin_editorial_decisions',
    'admin_audit_logs'
  )
order by relname;

-- 2. Vérifier les politiques RLS présentes
select
  tablename,
  policyname,
  roles,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
  and tablename like 'admin_%'
order by tablename, policyname;

-- 3. Vérifier l'absence de privilèges `anon` sur les tables `admin_*`
select
  table_name,
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name like 'admin_%'
  and grantee in ('PUBLIC', 'anon')
order by table_name, grantee, privilege_type;

-- 4. Vérifier les droits d'exécution des fonctions RPC (`get_approved_club_aliases`, `get_admin_governance_counts`, `is_onze_admin`)
select
  routine_name,
  grantee,
  privilege_type
from information_schema.role_routine_grants
where routine_schema = 'public'
  and routine_name in (
    'is_onze_admin',
    'get_approved_club_aliases',
    'get_admin_governance_counts',
    'prevent_admin_audit_mutation'
  )
order by routine_name, grantee, privilege_type;

-- 5. Vérifier les triggers d'immuabilité actifs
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

-- 6. Non-régression des données STAGING existantes (J2, J5 et 80 matchs actifs attendus)
select
  count(*) filter (where is_current = true) as active_matches_count,
  count(*) as total_match_versions
from public.ingest_staging_matches;

select
  dedupe_key,
  source,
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
