-- ONZE CI — CORRECTIF ADDITIF IMMUABILITÉ HISTORIQUE ALIAS (PHASE 3.23 — PROPOSITION)
-- STATUT : PROPOSITION ORIGINALE CONSERVÉE INTACTE.
-- CAUSE RÉELLE DÉTECTÉE PAR SMOKE TEST TRANSACTIONNEL PG 17.12 :
--   `admin_club_alias_history.alias_id` avait une FK `ON DELETE SET NULL` vers `admin_club_aliases(id)`,
--   qui déclenchait un `UPDATE` lors de `admin_rpc_delete_draft_alias()`, bloqué par le trigger
--   d'immuabilité `trg_admin_club_alias_history_immutable` (erreur P0001).
-- CORRECTIF :
--   1. Supprime la FK `ON DELETE SET NULL` afin que `admin_club_alias_history` conserve à jamais
--      l'UUID `alias_id` d'origine sans aucune mutation silencieuse.
--   2. Rend le message d'erreur de `prevent_admin_audit_mutation()` fidèle à la table (`tg_table_schema.tg_table_name`).
--   3. Met à jour `admin_rpc_delete_draft_alias` pour enregistrer `v_existing.id` dans l'historique immuable.
--   4. Conserve les révocations `public, anon, authenticated` -> `service_role` uniquement.

begin;

alter table public.admin_club_alias_history
  drop constraint if exists admin_club_alias_history_alias_id_fkey;

create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  raise exception '%.% is append-only and immutable', tg_table_schema, tg_table_name;
end;
$$;

revoke all on function public.prevent_admin_audit_mutation() from public, anon, authenticated;

create or replace function public.admin_rpc_delete_draft_alias(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_alias_id uuid := nullif(p_payload->>'alias_id', '')::uuid;
  v_actor_id text := trim(coalesce(p_payload->>'actor_id', ''));
  v_actor_email text := nullif(trim(coalesce(p_payload->>'actor_email', '')), '');
  v_actor_role text := coalesce(nullif(trim(p_payload->>'actor_role'), ''), 'admin');
  v_reason text := trim(coalesce(p_payload->>'reason', ''));
  v_existing public.admin_club_aliases%rowtype;
  v_audit_id uuid;
begin
  if v_alias_id is null then
    raise exception 'ALIAS_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_actor_id) = 0 then
    raise exception 'ACTOR_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_reason) < 4 then
    raise exception 'JUSTIFICATION_TOO_SHORT' using errcode = '22023';
  end if;

  select * into v_existing
  from public.admin_club_aliases
  where id = v_alias_id
  for update;

  if not found then
    raise exception 'ALIAS_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_existing.validation_status = 'approved' or v_existing.provenance = 'canonical_baseline' then
    raise exception 'APPROVED_ALIAS_DELETE_FORBIDDEN' using errcode = '42501';
  end if;

  insert into public.admin_club_alias_history (
    alias_id,
    action,
    canonical_slug,
    normalized_alias,
    previous_state,
    new_state,
    actor_id,
    actor_email,
    reason
  )
  values (
    v_existing.id,
    'deleted',
    v_existing.canonical_slug,
    v_existing.normalized_alias,
    to_jsonb(v_existing),
    null,
    v_actor_id,
    v_actor_email,
    v_reason
  );

  delete from public.admin_club_aliases where id = v_alias_id;

  insert into public.admin_audit_logs (
    actor_id,
    actor_email,
    actor_role,
    action,
    target_type,
    target_id,
    before_state,
    after_state,
    justification,
    environment
  )
  values (
    v_actor_id,
    v_actor_email,
    v_actor_role,
    'delete_alias',
    'club_alias',
    v_alias_id::text,
    to_jsonb(v_existing),
    null,
    v_reason,
    'staging'
  )
  returning id into v_audit_id;

  return jsonb_build_object(
    'ok', true,
    'deleted_alias_id', v_alias_id,
    'audit_id', v_audit_id
  );
end;
$$;

revoke all on function public.admin_rpc_delete_draft_alias(jsonb) from public, anon, authenticated;
grant execute on function public.admin_rpc_delete_draft_alias(jsonb) to service_role;

commit;
