-- ONZE CI — PRÉ-AUDIT READ-ONLY DE GOUVERNANCE ADMIN AUTONOME (PHASE 3.17)
-- STATUT : SCRIPT DE LECTURE SEULE (PROPOSITION LOCALE — NON EXÉCUTÉ).
-- OBJECTIF : Vérifier les prérequis d'environnement et l'absence de collisions avant
--            d'appliquer `20261217000000_admin_governance_autonome_proposed.sql` sur STAGING.

-- 1. Vérifier que les tables staging de base existent
select
  table_name,
  'present' as status
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'ingest_runs',
    'ingest_raw_snapshots',
    'ingest_staging_clubs',
    'ingest_staging_players',
    'ingest_staging_matches',
    'ingest_staging_standings',
    'ingest_discrepancies',
    'ingest_error_logs'
  )
order by table_name;

-- 2. Vérifier l'état éventuel des tables admin_* si une tentative antérieure existe
select
  table_name,
  'already_exists' as status
from information_schema.tables
where table_schema = 'public'
  and table_name like 'admin_%'
order by table_name;

-- 3. Contrôler l'intégrité des décisions protégées J2 et J5 dans ingest_staging_matches (lecture seule)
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

-- 4. Compter les divergences ouvertes actuelles par type d'entité
select
  season,
  entity_type,
  resolution_status,
  count(*) as total
from public.ingest_discrepancies
group by season, entity_type, resolution_status
order by season desc, entity_type, resolution_status;
