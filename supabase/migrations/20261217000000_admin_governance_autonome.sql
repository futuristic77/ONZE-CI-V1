-- ONZE CI — MIGRATION STAGING VERSIONNÉE (PHASE 3.23)
-- SOURCE : supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql (proposition originale conservée intacte)
-- CIBLE AUTORISÉE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.

-- ONZE CI — MIGRATION ADDITIVE DE GOUVERNANCE ADMIN AUTONOME (PHASE 3.17 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord `20261217000000_admin_governance_pre_audit.sql`.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT), additive et idempotente.
--   2. Ne modifie aucune table de Production, ne modifie aucune donnée J2/J5, et ne touche pas à `sync-ligue1` V6.
--   3. RLS stricte activée partout (`anon` révoqué, accès `service_role` + admin `app_metadata.role = 'admin'`).
--   4. Préserve l'historique complet des alias (désactivation traçable) et empêche les collisions actives.

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Helper strict de vérification admin depuis `auth.jwt()->'app_metadata'`
--    (Ne fait JAMAIS confiance à `user_metadata` modifiable par le client).
-- ---------------------------------------------------------------------------
create or replace function public.is_onze_admin()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'admin'
    or coalesce((auth.jwt()->'app_metadata'->'roles') ? 'admin', false);
$$;

revoke all on function public.is_onze_admin() from public;
grant execute on function public.is_onze_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Référentiel des clubs canoniques
-- ---------------------------------------------------------------------------
create table if not exists public.admin_club_identities (
  canonical_slug text primary key check (canonical_slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  official_name text not null check (length(trim(official_name)) > 0),
  short_name text not null check (length(trim(short_name)) > 0),
  city text,
  stadium text,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text not null default 'system:seed'
);

-- ---------------------------------------------------------------------------
-- 3. Alias dynamiques des clubs + protection anti-collision + historique
-- ---------------------------------------------------------------------------
create table if not exists public.admin_club_aliases (
  id uuid primary key default gen_random_uuid(),
  canonical_slug text not null references public.admin_club_identities (canonical_slug) on update cascade on delete restrict,
  raw_alias text not null check (length(trim(raw_alias)) > 0),
  normalized_alias text not null check (length(trim(normalized_alias)) > 0),
  provenance text not null default 'manual_admin',
  source_sample text,
  validation_status text not null default 'proposed'
    check (validation_status in ('proposed', 'approved', 'rejected', 'deactivated')),
  confidence numeric(4, 3) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  decided_by text,
  decided_at timestamptz,
  deactivated_at timestamptz,
  deactivation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_alias_decision_traceable check (
    validation_status = 'proposed'
    or (decided_at is not null and length(trim(coalesce(decided_by, ''))) > 0)
  )
);

-- Empêche toute collision active (un alias normalisé proposé ou approuvé ne peut pointer
-- vers deux clubs différents ni être dupliqué tant qu'il est actif).
create unique index if not exists uq_admin_club_aliases_active_normalized
  on public.admin_club_aliases (normalized_alias)
  where validation_status in ('proposed', 'approved');

create index if not exists idx_admin_club_aliases_club_status
  on public.admin_club_aliases (canonical_slug, validation_status);

-- Journal immuable de l'historique des alias
create table if not exists public.admin_club_alias_history (
  id uuid primary key default gen_random_uuid(),
  alias_id uuid references public.admin_club_aliases (id) on delete set null,
  action text not null check (action in ('proposed', 'approved', 'edited', 'reassigned', 'deactivated', 'rejected', 'deleted')),
  canonical_slug text not null,
  normalized_alias text not null,
  previous_state jsonb,
  new_state jsonb,
  actor_id text not null,
  actor_email text,
  reason text not null check (length(trim(reason)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_club_alias_history_alias_time
  on public.admin_club_alias_history (alias_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 4. Propositions automatiques d'anomalies (séparées de la validation humaine)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_anomaly_proposals (
  id uuid primary key default gen_random_uuid(),
  season text not null check (season ~ '^20\d{2}-20\d{2}$'),
  entity_type text not null check (entity_type in ('club', 'player', 'match', 'standing', 'source')),
  anomaly_type text not null check (
    anomaly_type in (
      'unknown_club',
      'unknown_player',
      'probable_alias',
      'potential_duplicate',
      'divergent_score',
      'inconsistent_standing',
      'unreliable_match_status',
      'stale_season_data',
      'source_inaccessible'
    )
  ),
  dedupe_key text,
  source text not null,
  title text not null,
  description text not null,
  confidence numeric(4, 3) not null check (confidence >= 0 and confidence <= 1),
  evidence jsonb not null default '[]'::jsonb,
  suggested_action jsonb not null default '{}'::jsonb,
  proposal_status text not null default 'pending_review'
    check (proposal_status in ('pending_review', 'accepted', 'rejected', 'dismissed')),
  editorial_validated boolean not null default false,
  reviewed_by text,
  reviewed_at timestamptz,
  review_reason text,
  detected_at timestamptz not null default now(),
  constraint chk_anomaly_editorial_separation check (
    not (proposal_status = 'pending_review' and editorial_validated = true)
  ),
  constraint chk_anomaly_review_traceable check (
    proposal_status = 'pending_review'
    or (reviewed_at is not null and length(trim(coalesce(reviewed_by, ''))) > 0 and length(trim(coalesce(review_reason, ''))) > 0)
  )
);

create index if not exists idx_admin_anomaly_proposals_status
  on public.admin_anomaly_proposals (season, proposal_status, anomaly_type, detected_at desc);

-- ---------------------------------------------------------------------------
-- 5. Décisions éditoriales dynamiques (versionnées, jamais écrasées sans trace)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_editorial_decisions (
  id uuid primary key default gen_random_uuid(),
  decision_id text not null unique,
  season text not null check (season ~ '^20\d{2}-20\d{2}$'),
  entity_type text not null check (entity_type in ('match', 'standing')),
  dedupe_key text not null,
  target_sources text[] not null default '{}',
  action_type text not null check (action_type in ('accept_source', 'reject_proposal', 'keep_pending', 'correct_score')),
  expected_raw_values jsonb not null default '{}'::jsonb,
  retained_values jsonb not null default '{}'::jsonb,
  set_validated boolean not null default false,
  justification text not null check (length(trim(justification)) >= 8),
  evidence_urls text[] not null default '{}',
  provenance_notes jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  supersedes_decision_id text references public.admin_editorial_decisions (decision_id) on delete set null,
  decided_by text not null check (length(trim(decided_by)) > 0),
  decided_at timestamptz not null default now()
);

create index if not exists idx_admin_editorial_decisions_lookup
  on public.admin_editorial_decisions (season, entity_type, dedupe_key, is_active);

-- ---------------------------------------------------------------------------
-- 6. Journal d'audit administratif immuable
-- ---------------------------------------------------------------------------
create table if not exists public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null,
  actor_email text,
  actor_role text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  before_state jsonb,
  after_state jsonb,
  justification text,
  environment text not null default 'staging' check (environment in ('local_sandbox', 'staging')),
  created_at timestamptz not null default now()
);

create index if not exists idx_admin_audit_logs_time
  on public.admin_audit_logs (created_at desc);

create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  raise exception 'public.admin_audit_logs is append-only and immutable';
end;
$$;

revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;

drop trigger if exists trg_admin_audit_logs_immutable on public.admin_audit_logs;
create trigger trg_admin_audit_logs_immutable
  before update or delete on public.admin_audit_logs
  for each row
  execute function public.prevent_admin_audit_mutation();

-- ---------------------------------------------------------------------------
-- 7. Interface serveur sécurisée pour le collecteur Python (alias approuvés)
-- ---------------------------------------------------------------------------
create or replace function public.get_approved_club_aliases()
returns table (
  normalized_alias text,
  raw_alias text,
  canonical_slug text,
  official_name text,
  short_name text,
  provenance text,
  decided_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    a.normalized_alias,
    a.raw_alias,
    a.canonical_slug,
    c.official_name,
    c.short_name,
    a.provenance,
    a.decided_at
  from public.admin_club_aliases a
  join public.admin_club_identities c on c.canonical_slug = a.canonical_slug
  where a.validation_status = 'approved'
    and c.is_active = true
  order by a.canonical_slug, a.normalized_alias;
$$;

revoke all on function public.get_approved_club_aliases() from public, anon, authenticated;
grant execute on function public.get_approved_club_aliases() to service_role;

-- ---------------------------------------------------------------------------
-- 8. Row Level Security stricte (aucun accès anon, écriture admin / service_role)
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
    execute format('drop policy if exists service_role_all on public.%I', tbl);
    execute format(
      'create policy service_role_all on public.%I for all to service_role using (true) with check (true)',
      tbl
    );
    execute format('drop policy if exists admin_jwt_select on public.%I', tbl);
    execute format(
      'create policy admin_jwt_select on public.%I for select to authenticated using (public.is_onze_admin())',
      tbl
    );
  end loop;
end $$;

commit;
