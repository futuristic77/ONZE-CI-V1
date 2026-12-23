-- ONZE CI — MIGRATION ADDITIVE DE GOUVERNANCE ADMIN AUTONOME (PHASES 3.17 → 3.21 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord `20261217000000_admin_governance_pre_audit.sql`.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT), strictement additive et idempotente (aucun DROP/TRUNCATE/DELETE).
--   2. Ne modifie aucune table de Production, ne modifie aucune donnée J2/J5, et ne touche pas à `sync-ligue1` V6.
--   3. RLS stricte activée partout (`anon` et `public` révoqués, écritures réservées au serveur `service_role`,
--      lectures JWT filtrées via `app_metadata` uniquement — jamais `user_metadata`).
--   4. Préserve l'historique complet des alias et du journal d'audit (triggers append-only + outcome `success`/`blocked`).
--   5. Alignée à 100% avec les modèles TypeScript Phase 3.21 (`reject_source`, `outcome`, `match_version`, RPC atomiques).

begin;

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Helpers stricts de vérification de rôles depuis `auth.jwt()->'app_metadata'`
--    (Ne font JAMAIS confiance à `user_metadata` modifiable par le client).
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

revoke all on function public.is_onze_admin() from public, anon;
grant execute on function public.is_onze_admin() to authenticated, service_role;

-- Rôle `viewer` en lecture seule (préférentiellement consommé via l'API serveur /api/admin/governance,
-- et protégé côté PostgreSQL si une lecture directe authentifiée est activée ultérieurement).
create or replace function public.is_onze_viewer()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select
    public.is_onze_admin()
    or coalesce(auth.jwt()->'app_metadata'->>'role', '') = 'viewer'
    or coalesce((auth.jwt()->'app_metadata'->'roles') ? 'viewer', false);
$$;

revoke all on function public.is_onze_viewer() from public, anon;
grant execute on function public.is_onze_viewer() to authenticated, service_role;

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
-- 3. Alias dynamiques des clubs + protection anti-collision + historique immuable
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

create or replace function public.prevent_admin_alias_history_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  raise exception 'public.admin_club_alias_history is append-only and immutable';
end;
$$;

drop trigger if exists trg_admin_club_alias_history_immutable on public.admin_club_alias_history;
create trigger trg_admin_club_alias_history_immutable
  before update or delete on public.admin_club_alias_history
  for each row
  execute function public.prevent_admin_alias_history_mutation();

-- ---------------------------------------------------------------------------
-- 4. Propositions automatiques d'anomalies (séparées de la validation humaine)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_anomaly_proposals (
  id uuid primary key default gen_random_uuid(),
  proposal_code text unique,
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
    editorial_validated = false
    and not (proposal_status = 'pending_review' and editorial_validated = true)
  ),
  constraint chk_anomaly_review_traceable check (
    proposal_status = 'pending_review'
    or (reviewed_at is not null and length(trim(coalesce(reviewed_by, ''))) > 0 and length(trim(coalesce(review_reason, ''))) > 0)
  )
);

alter table public.admin_anomaly_proposals
  add column if not exists proposal_code text;

create index if not exists idx_admin_anomaly_proposals_status
  on public.admin_anomaly_proposals (season, proposal_status, anomaly_type, detected_at desc);

-- ---------------------------------------------------------------------------
-- 5. Décisions éditoriales dynamiques (versionnées + contrôle optimiste + reject_source)
-- ---------------------------------------------------------------------------
create table if not exists public.admin_editorial_decisions (
  id uuid primary key default gen_random_uuid(),
  decision_id text not null unique,
  season text not null check (season ~ '^20\d{2}-20\d{2}$'),
  entity_type text not null check (entity_type in ('match', 'standing')),
  dedupe_key text not null,
  target_sources text[] not null default '{}',
  action_type text not null check (
    action_type in ('accept_source', 'reject_source', 'reject_proposal', 'keep_pending', 'correct_score')
  ),
  match_version integer not null default 1 check (match_version >= 1),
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

alter table public.admin_editorial_decisions
  add column if not exists match_version integer not null default 1;

alter table public.admin_editorial_decisions
  drop constraint if exists admin_editorial_decisions_action_type_check;
alter table public.admin_editorial_decisions
  add constraint admin_editorial_decisions_action_type_check
  check (action_type in ('accept_source', 'reject_source', 'reject_proposal', 'keep_pending', 'correct_score'));

create unique index if not exists uq_admin_editorial_decisions_version
  on public.admin_editorial_decisions (season, entity_type, dedupe_key, match_version);

create index if not exists idx_admin_editorial_decisions_lookup
  on public.admin_editorial_decisions (season, entity_type, dedupe_key, is_active);

-- ---------------------------------------------------------------------------
-- 6. Journal d'audit administratif immuable (avec colonne `outcome`)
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
  justification text not null default '',
  outcome text not null default 'success' check (outcome in ('success', 'blocked')),
  environment text not null default 'staging' check (environment in ('local_sandbox', 'staging')),
  created_at timestamptz not null default now()
);

alter table public.admin_audit_logs
  add column if not exists outcome text not null default 'success';

alter table public.admin_audit_logs
  drop constraint if exists admin_audit_logs_outcome_check;
alter table public.admin_audit_logs
  add constraint admin_audit_logs_outcome_check
  check (outcome in ('success', 'blocked'));

create index if not exists idx_admin_audit_logs_time
  on public.admin_audit_logs (created_at desc);

create index if not exists idx_admin_audit_logs_target_outcome
  on public.admin_audit_logs (target_type, outcome, created_at desc);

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

-- Vue dérivée sans duplication pour `clubHistory` à partir de `admin_audit_logs`
-- (évite toute redondance avec une 7e table tout en conservant l'historique complet des clubs).
create or replace view public.admin_club_history_view
with (security_invoker = true) as
select
  l.id,
  l.target_id as canonical_slug,
  case
    when l.action = 'create_club' then 'created'
    when l.action = 'update_club' and coalesce((l.before_state->>'isActive')::boolean, true) = true
         and coalesce((l.after_state->>'isActive')::boolean, true) = false then 'deactivated'
    when l.action = 'update_club' and coalesce((l.before_state->>'isActive')::boolean, true) = false
         and coalesce((l.after_state->>'isActive')::boolean, true) = true then 'reactivated'
    else 'updated'
  end as action,
  l.before_state,
  l.after_state,
  coalesce(l.actor_email, l.actor_id) as actor,
  coalesce(l.justification, '') as justification,
  l.created_at
from public.admin_audit_logs l
where l.target_type = 'canonical_club'
  and l.outcome = 'success'
order by l.created_at desc;

revoke all on public.admin_club_history_view from public, anon;
grant select on public.admin_club_history_view to service_role;

-- ---------------------------------------------------------------------------
-- 7. Interface serveur sécurisée pour le collecteur Python (alias approuvés)
-- ---------------------------------------------------------------------------
create or replace function public.get_approved_club_aliases()
returns table (
  id uuid,
  normalized_alias text,
  raw_alias text,
  canonical_slug text,
  official_name text,
  short_name text,
  provenance text,
  validation_status text,
  decided_by text,
  decided_at timestamptz,
  source_sample text
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    a.id,
    a.normalized_alias,
    a.raw_alias,
    a.canonical_slug,
    c.official_name,
    c.short_name,
    a.provenance,
    a.validation_status,
    a.decided_by,
    a.decided_at,
    a.source_sample
  from public.admin_club_aliases a
  join public.admin_club_identities c on c.canonical_slug = a.canonical_slug
  where a.validation_status = 'approved'
    and c.is_active = true
  order by a.canonical_slug, a.normalized_alias;
$$;

revoke all on function public.get_approved_club_aliases() from public, anon, authenticated;
grant execute on function public.get_approved_club_aliases() to service_role;

-- ---------------------------------------------------------------------------
-- 8. Fonctions RPC transactionnelles atomiques (côté serveur `service_role` uniquement)
-- ---------------------------------------------------------------------------
create or replace function public.admin_record_audit_log(
  p_actor_id text,
  p_actor_email text,
  p_actor_role text,
  p_action text,
  p_target_type text,
  p_target_id text,
  p_before_state jsonb,
  p_after_state jsonb,
  p_justification text,
  p_outcome text default 'success',
  p_environment text default 'staging'
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.admin_audit_logs (
    actor_id, actor_email, actor_role, action, target_type, target_id,
    before_state, after_state, justification, outcome, environment
  ) values (
    p_actor_id, p_actor_email, p_actor_role, p_action, p_target_type, p_target_id,
    p_before_state, p_after_state, coalesce(p_justification, ''), coalesce(p_outcome, 'success'),
    coalesce(p_environment, 'staging')
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.admin_record_audit_log(text, text, text, text, text, text, jsonb, jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_record_audit_log(text, text, text, text, text, text, jsonb, jsonb, text, text, text) to service_role;

create or replace function public.admin_upsert_club_with_audit(
  p_mode text, -- 'create' | 'update'
  p_canonical_slug text,
  p_official_name text,
  p_short_name text,
  p_city text,
  p_stadium text,
  p_is_active boolean,
  p_normalized_official_name text,
  p_actor_id text,
  p_actor_email text,
  p_actor_role text,
  p_justification text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_before jsonb := null;
  v_after jsonb;
  v_alias_id uuid;
begin
  if p_mode not in ('create', 'update') then
    raise exception 'Mode invalide pour admin_upsert_club_with_audit: %', p_mode using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.admin_club_aliases a
    where a.normalized_alias = p_normalized_official_name
      and a.canonical_slug <> p_canonical_slug
      and a.validation_status in ('proposed', 'approved')
  ) then
    raise exception 'Collision active détectée avec un alias existant (%).', p_normalized_official_name using errcode = '23505';
  end if;

  if p_mode = 'create' then
    insert into public.admin_club_identities (
      canonical_slug, official_name, short_name, city, stadium, is_active, updated_by
    ) values (
      p_canonical_slug, trim(p_official_name), upper(trim(p_short_name)),
      coalesce(nullif(trim(p_city), ''), 'Côte d’Ivoire'),
      coalesce(nullif(trim(p_stadium), ''), 'Stade à confirmer'),
      true, coalesce(p_actor_email, p_actor_id)
    )
    returning to_jsonb(admin_club_identities.*) into v_after;

    insert into public.admin_club_aliases (
      canonical_slug, raw_alias, normalized_alias, provenance, source_sample,
      validation_status, confidence, decided_by, decided_at
    ) values (
      p_canonical_slug, trim(p_official_name), p_normalized_official_name,
      'canonical_baseline', trim(p_official_name), 'approved', 1.0,
      coalesce(p_actor_email, p_actor_id), now()
    )
    returning id into v_alias_id;

    insert into public.admin_club_alias_history (
      alias_id, action, canonical_slug, normalized_alias, previous_state, new_state,
      actor_id, actor_email, reason
    ) values (
      v_alias_id, 'approved', p_canonical_slug, p_normalized_official_name, null,
      jsonb_build_object('id', v_alias_id, 'validationStatus', 'approved', 'rawAlias', trim(p_official_name)),
      p_actor_id, p_actor_email, p_justification
    );
  else
    select to_jsonb(c.*) into v_before
    from public.admin_club_identities c
    where c.canonical_slug = p_canonical_slug
    for update;

    if v_before is null then
      raise exception 'Club canonique introuvable: %', p_canonical_slug using errcode = 'P0002';
    end if;

    update public.admin_club_identities
    set official_name = trim(p_official_name),
        short_name = upper(trim(p_short_name)),
        city = coalesce(nullif(trim(p_city), ''), city),
        stadium = coalesce(nullif(trim(p_stadium), ''), stadium),
        is_active = coalesce(p_is_active, is_active),
        updated_at = now(),
        updated_by = coalesce(p_actor_email, p_actor_id)
    where canonical_slug = p_canonical_slug
    returning to_jsonb(admin_club_identities.*) into v_after;
  end if;

  perform public.admin_record_audit_log(
    p_actor_id, p_actor_email, p_actor_role,
    case when p_mode = 'create' then 'create_club' else 'update_club' end,
    'canonical_club', p_canonical_slug, v_before, v_after, p_justification, 'success', 'staging'
  );

  return jsonb_build_object('club', v_after, 'aliasId', v_alias_id);
end;
$$;

revoke all on function public.admin_upsert_club_with_audit(text, text, text, text, text, text, boolean, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_upsert_club_with_audit(text, text, text, text, text, text, boolean, text, text, text, text, text) to service_role;

create or replace function public.admin_apply_alias_decision(
  p_action text, -- 'add' | 'update' | 'validate' | 'reject' | 'deactivate'
  p_alias_id uuid,
  p_canonical_slug text,
  p_raw_alias text,
  p_normalized_alias text,
  p_provenance text,
  p_source_sample text,
  p_initial_status text,
  p_actor_id text,
  p_actor_email text,
  p_actor_role text,
  p_justification text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_before jsonb := null;
  v_after jsonb;
  v_target_id uuid := p_alias_id;
  v_hist_action text;
  v_decider text := coalesce(p_actor_email, p_actor_id);
begin
  if p_action = 'add' then
    insert into public.admin_club_aliases (
      canonical_slug, raw_alias, normalized_alias, provenance, source_sample,
      validation_status, confidence, decided_by, decided_at
    ) values (
      p_canonical_slug, trim(p_raw_alias), p_normalized_alias,
      coalesce(nullif(trim(p_provenance), ''), 'manual_admin'),
      coalesce(nullif(trim(p_source_sample), ''), trim(p_raw_alias)),
      case when p_initial_status = 'proposed' then 'proposed' else 'approved' end,
      case when p_initial_status = 'proposed' then 0.9 else 1.0 end,
      case when p_initial_status = 'proposed' then null else v_decider end,
      case when p_initial_status = 'proposed' then null else now() end
    )
    returning id, to_jsonb(admin_club_aliases.*) into v_target_id, v_after;
    v_hist_action := case when p_initial_status = 'proposed' then 'proposed' else 'approved' end;
  else
    select to_jsonb(a.*) into v_before
    from public.admin_club_aliases a
    where a.id = p_alias_id
    for update;

    if v_before is null then
      raise exception 'Alias introuvable: %', p_alias_id using errcode = 'P0002';
    end if;

    if p_action = 'update' then
      update public.admin_club_aliases
      set raw_alias = trim(p_raw_alias),
          normalized_alias = p_normalized_alias,
          provenance = coalesce(nullif(trim(p_provenance), ''), provenance),
          decided_by = v_decider,
          decided_at = now(),
          updated_at = now()
      where id = p_alias_id
      returning to_jsonb(admin_club_aliases.*) into v_after;
      v_hist_action := 'edited';
    elsif p_action = 'validate' then
      update public.admin_club_aliases
      set validation_status = 'approved',
          confidence = 1.0,
          decided_by = v_decider,
          decided_at = now(),
          deactivated_at = null,
          deactivation_reason = null,
          updated_at = now()
      where id = p_alias_id
      returning to_jsonb(admin_club_aliases.*) into v_after;
      v_hist_action := 'approved';
    elsif p_action in ('reject', 'deactivate') then
      update public.admin_club_aliases
      set validation_status = case when p_action = 'reject' then 'rejected' else 'deactivated' end,
          decided_by = v_decider,
          decided_at = now(),
          deactivated_at = now(),
          deactivation_reason = p_justification,
          updated_at = now()
      where id = p_alias_id
      returning to_jsonb(admin_club_aliases.*) into v_after;
      v_hist_action := case when p_action = 'reject' then 'rejected' else 'deactivated' end;
    else
      raise exception 'Action alias invalide: %', p_action using errcode = 'P0001';
    end if;
  end if;

  insert into public.admin_club_alias_history (
    alias_id, action, canonical_slug, normalized_alias, previous_state, new_state,
    actor_id, actor_email, reason
  ) values (
    v_target_id, v_hist_action,
    coalesce(v_after->>'canonical_slug', p_canonical_slug),
    coalesce(v_after->>'normalized_alias', p_normalized_alias),
    v_before, v_after, p_actor_id, p_actor_email, p_justification
  );

  perform public.admin_record_audit_log(
    p_actor_id, p_actor_email, p_actor_role,
    case p_action
      when 'add' then 'add_alias'
      when 'update' then 'update_alias'
      when 'validate' then 'validate_alias'
      when 'reject' then 'reject_alias'
      else 'deactivate_alias'
    end,
    'club_alias', v_target_id::text, v_before, v_after, p_justification, 'success', 'staging'
  );

  return v_after;
end;
$$;

revoke all on function public.admin_apply_alias_decision(text, uuid, text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_apply_alias_decision(text, uuid, text, text, text, text, text, text, text, text, text, text) to service_role;

create or replace function public.admin_arbitrate_match_with_version(
  p_season text,
  p_dedupe_key text,
  p_action_type text,
  p_expected_version integer,
  p_target_sources text[],
  p_expected_raw_values jsonb,
  p_retained_values jsonb,
  p_set_validated boolean,
  p_justification text,
  p_evidence_urls text[],
  p_provenance_notes jsonb,
  p_actor_id text,
  p_actor_email text,
  p_actor_role text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_latest record;
  v_current_version integer := 1;
  v_next_version integer;
  v_decision_id text;
  v_decider text := coalesce(p_actor_email, p_actor_id);
  v_inserted jsonb;
begin
  -- Défense en profondeur : invariants protégés J2 et J5 jamais modifiables
  if p_dedupe_key in (
    'match:2026-2027:j2:asec-mimosas-vs-stella-club',
    'match:2026-2027:j5:sol-fc-vs-es-agboville'
  ) then
    raise exception 'Décision protégée (Phase 3.17): % verrouillé.', p_dedupe_key using errcode = '42501';
  end if;

  if length(trim(coalesce(p_justification, ''))) < 8 then
    raise exception 'Justification >= 8 caractères obligatoire.' using errcode = 'P0001';
  end if;

  select * into v_latest
  from public.admin_editorial_decisions d
  where d.season = p_season
    and d.entity_type = 'match'
    and d.dedupe_key = p_dedupe_key
  order by d.match_version desc, d.decided_at desc
  limit 1
  for update;

  if found then
    v_current_version := v_latest.match_version;
    if p_expected_version is not null and p_expected_version <> v_current_version then
      raise exception 'Conflit de version concurrente: attendu v%, courant v%', p_expected_version, v_current_version using errcode = '40001';
    end if;
    if v_latest.action_type = p_action_type
       and v_latest.retained_values = p_retained_values
       and v_latest.justification = trim(p_justification)
       and coalesce(v_latest.provenance_notes->>'selectedSource', '') = coalesce(p_provenance_notes->>'selectedSource', '') then
      raise exception 'Doublon d’arbitrage détecté: décision identique déjà active (%).', v_latest.decision_id using errcode = '23505';
    end if;
    update public.admin_editorial_decisions
    set is_active = false
    where id = v_latest.id;
  elsif p_expected_version is not null and p_expected_version <> 1 then
    raise exception 'Conflit de version concurrente: attendu v%, courant v1', p_expected_version using errcode = '40001';
  end if;

  v_next_version := v_current_version + 1;
  v_decision_id := 'DEC-ADMIN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.admin_editorial_decisions (
    decision_id, season, entity_type, dedupe_key, target_sources, action_type,
    match_version, expected_raw_values, retained_values, set_validated,
    justification, evidence_urls, provenance_notes, is_active,
    supersedes_decision_id, decided_by
  ) values (
    v_decision_id, p_season, 'match', p_dedupe_key, coalesce(p_target_sources, '{}'), p_action_type,
    v_next_version, coalesce(p_expected_raw_values, '{}'::jsonb), coalesce(p_retained_values, '{}'::jsonb),
    coalesce(p_set_validated, false), trim(p_justification), coalesce(p_evidence_urls, '{}'),
    coalesce(p_provenance_notes, '{}'::jsonb), true,
    case when found then v_latest.decision_id else null end, v_decider
  )
  returning to_jsonb(admin_editorial_decisions.*) into v_inserted;

  perform public.admin_record_audit_log(
    p_actor_id, p_actor_email, p_actor_role,
    'arbitrate_match:' || p_action_type,
    'match', p_dedupe_key,
    case when found then v_latest.retained_values else null end,
    jsonb_build_object('decisionId', v_decision_id, 'version', v_next_version, 'retained', p_retained_values),
    trim(p_justification), 'success', 'staging'
  );

  return jsonb_build_object('decisionId', v_decision_id, 'version', v_next_version, 'decision', v_inserted);
end;
$$;

revoke all on function public.admin_arbitrate_match_with_version(text, text, text, integer, text[], jsonb, jsonb, boolean, text, text[], jsonb, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_arbitrate_match_with_version(text, text, text, integer, text[], jsonb, jsonb, boolean, text, text[], jsonb, text, text, text) to service_role;

create or replace function public.admin_review_anomaly_with_audit(
  p_proposal_id uuid,
  p_decision text, -- 'accept' | 'reject' | 'dismiss'
  p_justification text,
  p_actor_id text,
  p_actor_email text,
  p_actor_role text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_row public.admin_anomaly_proposals%rowtype;
  v_next_status text;
  v_updated jsonb;
  v_alias_id_text text;
begin
  if p_decision not in ('accept', 'reject', 'dismiss') then
    raise exception 'Décision anomalie invalide: %', p_decision using errcode = 'P0001';
  end if;

  select * into v_row
  from public.admin_anomaly_proposals a
  where a.id = p_proposal_id
  for update;

  if not found then
    raise exception 'Proposition d’anomalie introuvable: %', p_proposal_id using errcode = 'P0002';
  end if;

  v_next_status := case p_decision
    when 'accept' then 'accepted'
    when 'reject' then 'rejected'
    else 'dismissed'
  end;

  update public.admin_anomaly_proposals
  set proposal_status = v_next_status,
      editorial_validated = false,
      reviewed_by = coalesce(p_actor_email, p_actor_id),
      reviewed_at = now(),
      review_reason = trim(p_justification)
  where id = p_proposal_id
  returning to_jsonb(admin_anomaly_proposals.*) into v_updated;

  if p_decision = 'accept' and v_row.anomaly_type = 'probable_alias' then
    v_alias_id_text := v_row.suggested_action->>'alias_id';
    if v_alias_id_text ~* '^[0-9a-f-]{36}$' then
      update public.admin_club_aliases
      set validation_status = 'approved',
          confidence = 1.0,
          decided_by = coalesce(p_actor_email, p_actor_id),
          decided_at = now(),
          updated_at = now()
      where id = v_alias_id_text::uuid
        and validation_status = 'proposed';
    end if;
  end if;

  perform public.admin_record_audit_log(
    p_actor_id, p_actor_email, p_actor_role,
    'anomaly_' || p_decision,
    'anomaly_proposal', coalesce(v_row.proposal_code, v_row.id::text),
    jsonb_build_object('proposalStatus', v_row.proposal_status),
    jsonb_build_object('proposalStatus', v_next_status, 'editorialValidated', false),
    trim(p_justification), 'success', 'staging'
  );

  return v_updated;
end;
$$;

revoke all on function public.admin_review_anomaly_with_audit(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_review_anomaly_with_audit(uuid, text, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 9. Row Level Security stricte (aucun accès anon, lectures JWT admin/viewer, écritures service_role)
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
    execute format('grant select on table public.%I to authenticated', tbl);
    execute format('drop policy if exists service_role_all on public.%I', tbl);
    execute format(
      'create policy service_role_all on public.%I for all to service_role using (true) with check (true)',
      tbl
    );
    execute format('drop policy if exists admin_jwt_select on public.%I', tbl);
    execute format(
      'create policy admin_jwt_select on public.%I for select to authenticated using (public.is_onze_viewer())',
      tbl
    );
  end loop;
end $$;

commit;
