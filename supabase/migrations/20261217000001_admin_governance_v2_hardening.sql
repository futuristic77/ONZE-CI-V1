-- ONZE CI — MIGRATION STAGING VERSIONNÉE (PHASE 3.23)
-- SOURCE : supabase/proposals/20261217000001_admin_governance_v2_hardening_proposed.sql (proposition originale conservée intacte)
-- CIBLE AUTORISÉE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.

-- ONZE CI — COMPLÉMENT DE DURCISSEMENT GOUVERNANCE ADMIN V2 (PHASE 3.18 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord `20261217000000_admin_governance_pre_audit.sql`
--             puis `20261217000000_admin_governance_autonome_proposed.sql`.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT), additive et idempotente.
--   2. Ne modifie aucune table `ingest_*`, aucune table de Production, ni J2 / J5.
--   3. Ne touche pas à `sync-ligue1` V6.
--   4. Renforce l'immuabilité de l'historique des alias, les contraintes métier éditoriales
--      et la révocation explicite de `anon` sur les helpers SQL.

begin;

-- ---------------------------------------------------------------------------
-- 1. Révocation explicite de `public` et `anon` sur `is_onze_admin()`
-- ---------------------------------------------------------------------------
revoke all on function public.is_onze_admin() from public, anon;
grant execute on function public.is_onze_admin() to authenticated, service_role;
revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Immuabilité de `admin_club_alias_history` (alignée sur `admin_audit_logs`)
-- ---------------------------------------------------------------------------
drop trigger if exists trg_admin_club_alias_history_immutable on public.admin_club_alias_history;
create trigger trg_admin_club_alias_history_immutable
  before update or delete on public.admin_club_alias_history
  for each row
  execute function public.prevent_admin_audit_mutation();

-- ---------------------------------------------------------------------------
-- 3. Contraintes métier complémentaires sur `admin_club_aliases`
--    (traçabilité de désactivation + format normalisé canonique)
-- ---------------------------------------------------------------------------
alter table public.admin_club_aliases
  drop constraint if exists chk_alias_deactivation_traceable,
  add constraint chk_alias_deactivation_traceable check (
    validation_status <> 'deactivated'
    or (
      deactivated_at is not null
      and length(trim(coalesce(deactivation_reason, ''))) >= 4
    )
  );

alter table public.admin_club_aliases
  drop constraint if exists chk_alias_normalized_canonical,
  add constraint chk_alias_normalized_canonical check (
    normalized_alias = lower(trim(normalized_alias))
    and normalized_alias !~ '\s{2,}'
    and normalized_alias ~ '^[a-z0-9 ]+$'
  );

-- ---------------------------------------------------------------------------
-- 4. Garde-fous éditoriaux sur `admin_editorial_decisions`
--    - Interdit l'auto-validation sur la seule base des calculs de classement
--    - Empêche `set_validated = true` avec `keep_pending` ou `reject_proposal`
-- ---------------------------------------------------------------------------
alter table public.admin_editorial_decisions
  drop constraint if exists chk_editorial_no_standings_auto_validate,
  add constraint chk_editorial_no_standings_auto_validate check (
    not (
      set_validated = true
      and coalesce((provenance_notes->>'derived_from_standings_only')::boolean, false) = true
    )
  );

alter table public.admin_editorial_decisions
  drop constraint if exists chk_editorial_action_validation_consistency,
  add constraint chk_editorial_action_validation_consistency check (
    action_type not in ('keep_pending', 'reject_proposal')
    or set_validated = false
  );

-- ---------------------------------------------------------------------------
-- 5. Index complémentaire de recherche d'alias par statut et date
-- ---------------------------------------------------------------------------
create index if not exists idx_admin_club_aliases_status_updated
  on public.admin_club_aliases (validation_status, updated_at desc);

create index if not exists idx_admin_editorial_decisions_active_time
  on public.admin_editorial_decisions (is_active, decided_at desc);

-- ---------------------------------------------------------------------------
-- 6. RPC lecture seule de synthèse pour le back-office (service_role uniquement)
--    Ne duplique pas `ingest_staging_*` ; agrège uniquement les compteurs de gouvernance.
-- ---------------------------------------------------------------------------
create or replace function public.get_admin_governance_counts()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'canonical_clubs_count', (select count(*) from public.admin_club_identities where is_active = true),
    'approved_aliases_count', (select count(*) from public.admin_club_aliases where validation_status = 'approved'),
    'proposed_aliases_count', (select count(*) from public.admin_club_aliases where validation_status = 'proposed'),
    'open_anomalies_count', (select count(*) from public.admin_anomaly_proposals where proposal_status = 'pending_review'),
    'active_editorial_decisions_count', (select count(*) from public.admin_editorial_decisions where is_active = true),
    'audit_entries_count', (select count(*) from public.admin_audit_logs)
  );
$$;

revoke all on function public.get_admin_governance_counts() from public, anon, authenticated;
grant execute on function public.get_admin_governance_counts() to service_role;

-- ---------------------------------------------------------------------------
-- 7. Réaffirmation idempotente des droits RLS (aucun accès `public` / `anon`)
-- ---------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'admin_club_identities',
    'admin_club_aliases',
    'admin_club_alias_history',
    'admin_anomaly_proposals',
    'admin_editorial_decisions',
    'admin_audit_logs'
  ]
  loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
    execute format('grant select on table public.%I to authenticated', tbl);
    execute format('grant all on table public.%I to service_role', tbl);
  end loop;
end $$;

commit;
