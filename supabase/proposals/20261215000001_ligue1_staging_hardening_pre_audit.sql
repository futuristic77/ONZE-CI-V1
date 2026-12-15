-- ONZE CI — PRE-AUDIT LECTURE SEULE AVANT MIGRATION HARDENING V2
-- STATUT : LECTURE SEULE (AUCUNE ÉCRITURE, AUCUNE SUPPRESSION, AUCUNE MODIFICATION).
-- CIBLE : Projet Supabase STAGING uniquement.
-- OBJECTIF : Détecter toute donnée existante incompatible avant d'exécuter
--            `20261215000001_ligue1_staging_hardening_v2_proposed.sql`.

-- 1. Vérifier la disponibilité de pgcrypto / digest()
select
  n.nspname as pgcrypto_schema,
  p.proname as function_name
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where p.proname = 'digest';

-- 2. Lister d'éventuelles divergences `open` en double (bloqueraient `uq_ingest_discrepancies_open_key`)
with keyed as (
  select
    id,
    season,
    entity_type,
    dedupe_key,
    field_name,
    primary_source,
    primary_value,
    secondary_source,
    secondary_value,
    detected_at,
    encode(
      extensions.digest(
        convert_to(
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
          ),
          'UTF8'
        ),
        'sha256'::text
      ),
      'hex'
    ) as canonical_key
  from public.ingest_discrepancies
  where resolution_status = 'open'
)
select
  canonical_key,
  count(*) as duplicate_open_count,
  array_agg(id order by detected_at asc) as discrepancy_ids
from keyed
group by canonical_key
having count(*) > 1;

-- 3. Lister d'éventuels runs actifs (`status = 'running'`) en conflit ou anciens à inspecter manuellement
select
  competition_slug,
  season,
  source,
  count(*) as running_count,
  array_agg(id order by started_at asc) as run_ids,
  min(started_at) as oldest_started_at,
  max(started_at) as newest_started_at
from public.ingest_runs
where status = 'running'
group by competition_slug, season, source;

-- 4. Lister d'éventuels enregistrements déjà marqués `validated` ou `promoted`
--    (Ne jamais les passer automatiquement à `season_verified = true` sans audit humain)
select 'ingest_staging_clubs' as table_name, count(*) as validated_or_promoted_count
from public.ingest_staging_clubs
where validation_status in ('validated', 'promoted')
union all
select 'ingest_staging_players', count(*)
from public.ingest_staging_players
where validation_status in ('validated', 'promoted')
union all
select 'ingest_staging_matches', count(*)
from public.ingest_staging_matches
where validation_status in ('validated', 'promoted')
union all
select 'ingest_staging_standings', count(*)
from public.ingest_staging_standings
where validation_status in ('validated', 'promoted');

-- 5. Lister d'éventuelles anomalies mathématiques sur les classements déjà en staging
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

-- 6. Lister d'éventuels rangs dupliqués dans les classements courants
select
  source,
  season,
  rank,
  count(*) as rank_count,
  array_agg(dedupe_key order by collected_at desc) as dedupe_keys
from public.ingest_staging_standings
where is_current = true
  and rank is not null
group by source, season, rank
having count(*) > 1;

-- 7. Lister d'éventuelles incohérences matchs déjà en staging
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
