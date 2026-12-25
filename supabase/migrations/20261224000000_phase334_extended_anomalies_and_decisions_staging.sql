-- ============================================================================
-- ONZE CI — Phase 3.34 Additive Migration on STAGING ONLY
-- Authorized STAGING project ref : rolpapzbszmfdhrfqkfy
-- Forbidden Production ref       : nbstkcvovldxjqddvrvn (NEVER apply there)
-- ============================================================================
-- Guarantees:
--   1. Strictly additive, transactional (BEGIN ... COMMIT), idempotent.
--   2. Zero drops/truncates/modifications to existing rows, J2/J5 invariants,
--      admin_editorial_settings safety locks, or auth.users.
--   3. Widens anomaly_type check constraint for Phase 3.34 real-data diagnostics
--      and entity_type check constraint on admin_editorial_decisions to allow
--      human arbitration on player and club records in addition to match/standing.
-- ============================================================================

begin;

-- 1. Extend admin_anomaly_proposals.anomaly_type CHECK constraint additively
alter table public.admin_anomaly_proposals
  drop constraint if exists admin_anomaly_proposals_anomaly_type_check;

alter table public.admin_anomaly_proposals
  add constraint admin_anomaly_proposals_anomaly_type_check
  check (
    anomaly_type = any (
      array[
        'unknown_club'::text,
        'unknown_player'::text,
        'probable_alias'::text,
        'potential_duplicate'::text,
        'divergent_score'::text,
        'inconsistent_standing'::text,
        'unreliable_match_status'::text,
        'stale_season_data'::text,
        'source_inaccessible'::text,
        'divergent_date'::text,
        'contradictory_player_stat'::text,
        'html_structure_changed'::text,
        'missing_data'::text
      ]
    )
  );

-- 2. Extend admin_editorial_decisions.entity_type CHECK constraint additively
alter table public.admin_editorial_decisions
  drop constraint if exists admin_editorial_decisions_entity_type_check;

alter table public.admin_editorial_decisions
  add constraint admin_editorial_decisions_entity_type_check
  check (
    entity_type = any (
      array[
        'match'::text,
        'standing'::text,
        'player'::text,
        'club'::text
      ]
    )
  );

-- 3. Seed baseline source registry rows idempotently (safety locks preserved)
insert into public.admin_source_registry (
  id,
  name,
  reference_url,
  collection_type,
  authorization_status,
  auto_collect_enabled,
  robots_allowed,
  accessible_categories,
  authority_weight,
  freshness_status,
  note
)
values
  (
    '10namic',
    '10namic.ci (Ligue 1)',
    'https://www.10namic.ci/ligue-1',
    'html_scraper',
    'authorized_robots',
    true,
    true,
    '["clubs","matches","standings","results"]'::jsonb,
    0.90,
    'pending_check',
    'Source publique prioritaire pour les rencontres, résultats et classements.'
  ),
  (
    'gsa',
    'Global Sports Archive',
    'https://globalsportsarchive.com/en/soccer/competition/lonaci-ligue-1-2026-2027/81742',
    'html_public',
    'authorized_robots',
    true,
    true,
    '["clubs","standings","matches","top_scorers"]'::jsonb,
    0.84,
    'pending_check',
    'Collecte HTML publique respectant robots.txt ; aucune copie d''image tierce.'
  ),
  (
    'afad',
    'AFAD Plateau (Officiel)',
    'https://www.afad.ci/',
    'club_site',
    'authorized_robots',
    true,
    true,
    '["club","squad","standings","matches"]'::jsonb,
    0.95,
    'pending_check',
    'Source officielle prioritaire pour l''effectif AFAD Plateau.'
  ),
  (
    'asec',
    'ASEC Mimosas (Officiel)',
    'https://www.asec.ci/',
    'club_site',
    'authorized_robots',
    true,
    true,
    '["club","squad","matches"]'::jsonb,
    0.95,
    'pending_check',
    'Source officielle prioritaire pour l''effectif ASEC Mimosas.'
  ),
  (
    'sofascore',
    'SofaScore (Référence manuelle)',
    'https://www.sofascore.com/fr/football/tournament/ivory-coast/ligue-1/1211#id:104331',
    'manual_reference',
    'blocked_fail_closed',
    false,
    false,
    '[]'::jsonb,
    0.00,
    'blocked',
    'Verrou permanent fail-closed (HTTP 403 / robots) : référence manuelle uniquement.'
  ),
  (
    'fifciv',
    'FIF Côte d''Ivoire',
    'https://www.fifciv.com/',
    'html_public',
    'pending_authorization',
    false,
    false,
    '[]'::jsonb,
    0.98,
    'blocked',
    'Accès public bloqué (HTTP 403) lors des audits précédents.'
  ),
  (
    'api_football',
    'API-Football (Exclu)',
    'https://www.api-football.com/',
    'excluded',
    'excluded',
    false,
    false,
    '[]'::jsonb,
    0.00,
    'excluded',
    'Totalement exclu — budget 0 FCFA.'
  )
on conflict (id) do nothing;

commit;
