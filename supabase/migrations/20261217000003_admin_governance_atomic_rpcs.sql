-- ONZE CI — MIGRATION STAGING VERSIONNÉE (PHASE 3.23)
-- SOURCE : supabase/proposals/20261217000003_admin_governance_atomic_rpcs_proposed.sql (proposition originale conservée intacte)
-- CIBLE AUTORISÉE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.

-- ONZE CI — RPC TRANSACTIONNELLES ATOMIQUES DE GOUVERNANCE ADMIN (PHASE 3.20 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord :
--   1. `20261217000000_admin_governance_pre_audit.sql`
--   2. `20261217000000_admin_governance_autonome_proposed.sql`
--   3. `20261217000001_admin_governance_v2_hardening_proposed.sql`
--   4. `20261217000002_admin_governance_seed_clubs_proposed.sql`
-- GARANTIES :
--   1. Transactionnelle (`begin ... commit`), additive et idempotente (`create or replace function`).
--   2. Regroupe chaque opération métier + historique + journal d'audit dans UNE seule transaction PostgreSQL.
--   3. `security invoker` + `set search_path = public` partout (aucun `security definer`).
--   4. Accès révoqué à `public`, `anon` et `authenticated` ; exécution réservée à `service_role`.
--   5. Protège explicitement les matchs J2 et J5 au niveau SQL.
--   6. Ne modifie ni les tables `ingest_*`, ni la Production.

begin;

-- ---------------------------------------------------------------------------
-- 1. Création ou mise à jour atomique d'un alias + historique + audit
--    (+ acceptation optionnelle des anomalies probable_alias liées)
-- ---------------------------------------------------------------------------
create or replace function public.admin_rpc_upsert_club_alias(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_mode text := coalesce(p_payload->>'mode', 'insert');
  v_alias_id uuid := nullif(p_payload->>'alias_id', '')::uuid;
  v_canonical_slug text := trim(coalesce(p_payload->>'canonical_slug', ''));
  v_raw_alias text := trim(coalesce(p_payload->>'raw_alias', ''));
  v_normalized_alias text := lower(trim(coalesce(p_payload->>'normalized_alias', '')));
  v_provenance text := coalesce(nullif(trim(p_payload->>'provenance'), ''), 'manual_admin');
  v_source_sample text := nullif(trim(coalesce(p_payload->>'source_sample', '')), '');
  v_status text := coalesce(p_payload->>'validation_status', 'proposed');
  v_confidence numeric := nullif(p_payload->>'confidence', '')::numeric;
  v_decided_by text := nullif(trim(coalesce(p_payload->>'decided_by', '')), '');
  v_decided_at timestamptz := nullif(p_payload->>'decided_at', '')::timestamptz;
  v_deactivated_at timestamptz := nullif(p_payload->>'deactivated_at', '')::timestamptz;
  v_deactivation_reason text := nullif(trim(coalesce(p_payload->>'deactivation_reason', '')), '');
  v_history_action text := coalesce(p_payload->>'history_action', 'proposed');
  v_actor_id text := trim(coalesce(p_payload->>'actor_id', ''));
  v_actor_email text := nullif(trim(coalesce(p_payload->>'actor_email', '')), '');
  v_actor_role text := coalesce(nullif(trim(p_payload->>'actor_role'), ''), 'admin');
  v_reason text := trim(coalesce(p_payload->>'reason', ''));
  v_audit_action text := trim(coalesce(p_payload->>'audit_action', 'alias_upsert'));
  v_audit_target_type text := coalesce(nullif(trim(p_payload->>'audit_target_type'), ''), 'club_alias');
  v_audit_before jsonb := p_payload->'audit_before';
  v_audit_after jsonb := p_payload->'audit_after';
  v_audit_justification text := trim(coalesce(p_payload->>'audit_justification', v_reason));
  v_saved_row public.admin_club_aliases%rowtype;
  v_audit_id uuid;
  v_anom_item jsonb;
begin
  if length(v_actor_id) = 0 then
    raise exception 'ACTOR_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_raw_alias) = 0 or length(v_normalized_alias) = 0 then
    raise exception 'ALIAS_LABEL_REQUIRED' using errcode = '22023';
  end if;
  if length(v_reason) < 4 then
    raise exception 'JUSTIFICATION_TOO_SHORT' using errcode = '22023';
  end if;
  if v_status not in ('proposed', 'approved', 'rejected', 'deactivated') then
    raise exception 'INVALID_ALIAS_STATUS: %', v_status using errcode = '22023';
  end if;

  if v_mode = 'insert' then
    if length(v_canonical_slug) = 0 then
      raise exception 'CANONICAL_SLUG_REQUIRED' using errcode = '22023';
    end if;
    insert into public.admin_club_aliases (
      canonical_slug,
      raw_alias,
      normalized_alias,
      provenance,
      source_sample,
      validation_status,
      confidence,
      decided_by,
      decided_at,
      deactivated_at,
      deactivation_reason
    )
    values (
      v_canonical_slug,
      v_raw_alias,
      v_normalized_alias,
      v_provenance,
      v_source_sample,
      v_status,
      v_confidence,
      v_decided_by,
      v_decided_at,
      v_deactivated_at,
      v_deactivation_reason
    )
    returning * into v_saved_row;
  elsif v_mode = 'update' then
    if v_alias_id is null then
      raise exception 'ALIAS_ID_REQUIRED' using errcode = '22023';
    end if;
    update public.admin_club_aliases
    set
      raw_alias = v_raw_alias,
      normalized_alias = v_normalized_alias,
      provenance = v_provenance,
      validation_status = v_status,
      confidence = v_confidence,
      decided_by = v_decided_by,
      decided_at = v_decided_at,
      deactivated_at = v_deactivated_at,
      deactivation_reason = v_deactivation_reason,
      updated_at = now()
    where id = v_alias_id
    returning * into v_saved_row;

    if not found then
      raise exception 'ALIAS_NOT_FOUND' using errcode = 'P0002';
    end if;
  else
    raise exception 'INVALID_UPSERT_MODE: %', v_mode using errcode = '22023';
  end if;

  -- Acceptation optionnelle des anomalies probable_alias liées (dans la même transaction).
  if jsonb_typeof(p_payload->'related_anomalies') = 'array' then
    for v_anom_item in select * from jsonb_array_elements(p_payload->'related_anomalies')
    loop
      update public.admin_anomaly_proposals
      set
        proposal_status = coalesce(v_anom_item->>'proposal_status', 'accepted'),
        reviewed_by = coalesce(nullif(v_anom_item->>'reviewed_by', ''), v_actor_email, v_actor_id),
        reviewed_at = coalesce(nullif(v_anom_item->>'reviewed_at', '')::timestamptz, now()),
        review_reason = coalesce(nullif(trim(v_anom_item->>'review_reason'), ''), v_reason)
      where id = (v_anom_item->>'id')::uuid
        and proposal_status = 'pending_review';
    end loop;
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
    v_saved_row.id,
    v_history_action,
    v_saved_row.canonical_slug,
    v_saved_row.normalized_alias,
    v_audit_before,
    to_jsonb(v_saved_row),
    v_actor_id,
    v_actor_email,
    v_reason
  );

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
    v_audit_action,
    v_audit_target_type,
    v_saved_row.id::text,
    v_audit_before,
    coalesce(v_audit_after, to_jsonb(v_saved_row)),
    v_audit_justification,
    'staging'
  )
  returning id into v_audit_id;

  return jsonb_build_object(
    'ok', true,
    'alias', to_jsonb(v_saved_row),
    'audit_id', v_audit_id
  );
end;
$$;

revoke all on function public.admin_rpc_upsert_club_alias(jsonb) from public, anon, authenticated;
grant execute on function public.admin_rpc_upsert_club_alias(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 2. Suppression atomique d'un brouillon d'alias (interdit si approved/baseline)
-- ---------------------------------------------------------------------------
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
    null,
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

-- ---------------------------------------------------------------------------
-- 3. Revue atomique d'une anomalie (+ approbation alias lié optionnelle)
-- ---------------------------------------------------------------------------
create or replace function public.admin_rpc_review_anomaly(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_proposal_id uuid := nullif(p_payload->>'proposal_id', '')::uuid;
  v_status text := trim(coalesce(p_payload->>'proposal_status', ''));
  v_actor_id text := trim(coalesce(p_payload->>'actor_id', ''));
  v_actor_email text := nullif(trim(coalesce(p_payload->>'actor_email', '')), '');
  v_actor_role text := coalesce(nullif(trim(p_payload->>'actor_role'), ''), 'admin');
  v_reason text := trim(coalesce(p_payload->>'review_reason', ''));
  v_reviewed_by text := coalesce(nullif(trim(p_payload->>'reviewed_by'), ''), v_actor_email, v_actor_id);
  v_reviewed_at timestamptz := coalesce(nullif(p_payload->>'reviewed_at', '')::timestamptz, now());
  v_existing public.admin_anomaly_proposals%rowtype;
  v_updated public.admin_anomaly_proposals%rowtype;
  v_approve_alias jsonb := p_payload->'approve_alias';
  v_alias_row public.admin_club_aliases%rowtype;
  v_alias_before jsonb;
  v_audit_id uuid;
begin
  if v_proposal_id is null then
    raise exception 'PROPOSAL_ID_REQUIRED' using errcode = '22023';
  end if;
  if v_status not in ('accepted', 'rejected', 'dismissed') then
    raise exception 'INVALID_PROPOSAL_STATUS: %', v_status using errcode = '22023';
  end if;
  if length(v_actor_id) = 0 then
    raise exception 'ACTOR_ID_REQUIRED' using errcode = '22023';
  end if;
  if length(v_reason) < 4 then
    raise exception 'JUSTIFICATION_TOO_SHORT' using errcode = '22023';
  end if;

  select * into v_existing
  from public.admin_anomaly_proposals
  where id = v_proposal_id
  for update;

  if not found then
    raise exception 'PROPOSAL_NOT_FOUND' using errcode = 'P0002';
  end if;

  update public.admin_anomaly_proposals
  set
    proposal_status = v_status,
    reviewed_by = v_reviewed_by,
    reviewed_at = v_reviewed_at,
    review_reason = v_reason
  where id = v_proposal_id
  returning * into v_updated;

  if jsonb_typeof(v_approve_alias) = 'object' then
    select * into v_alias_row
    from public.admin_club_aliases
    where id = (v_approve_alias->>'alias_id')::uuid
    for update;

    if found and v_alias_row.validation_status = 'proposed' then
      v_alias_before := to_jsonb(v_alias_row);
      update public.admin_club_aliases
      set
        validation_status = 'approved',
        confidence = 1.0,
        decided_by = v_reviewed_by,
        decided_at = v_reviewed_at,
        updated_at = now()
      where id = v_alias_row.id
      returning * into v_alias_row;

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
        v_alias_row.id,
        'approved',
        v_alias_row.canonical_slug,
        v_alias_row.normalized_alias,
        v_alias_before,
        to_jsonb(v_alias_row),
        v_actor_id,
        v_actor_email,
        v_reason
      );
    end if;
  end if;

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
    coalesce(nullif(trim(p_payload->>'audit_action'), ''), 'anomaly_' || v_status),
    'anomaly_proposal',
    v_proposal_id::text,
    jsonb_build_object('proposalStatus', v_existing.proposal_status),
    jsonb_build_object('proposalStatus', v_updated.proposal_status, 'reviewedBy', v_updated.reviewed_by),
    v_reason,
    'staging'
  )
  returning id into v_audit_id;

  return jsonb_build_object(
    'ok', true,
    'proposal', to_jsonb(v_updated),
    'audit_id', v_audit_id
  );
end;
$$;

revoke all on function public.admin_rpc_review_anomaly(jsonb) from public, anon, authenticated;
grant execute on function public.admin_rpc_review_anomaly(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 4. Arbitrage éditorial atomique (garde-fous SQL stricts sur J2 et J5)
-- ---------------------------------------------------------------------------
create or replace function public.admin_rpc_record_match_arbitration(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_decision_id text := trim(coalesce(p_payload->>'decision_id', ''));
  v_season text := trim(coalesce(p_payload->>'season', ''));
  v_entity_type text := coalesce(nullif(trim(p_payload->>'entity_type'), ''), 'match');
  v_dedupe_key text := trim(coalesce(p_payload->>'dedupe_key', ''));
  v_action_type text := trim(coalesce(p_payload->>'action_type', ''));
  v_set_validated boolean := coalesce((p_payload->>'set_validated')::boolean, false);
  v_justification text := trim(coalesce(p_payload->>'justification', ''));
  v_provenance_notes jsonb := coalesce(p_payload->'provenance_notes', '{}'::jsonb);
  v_actor_id text := trim(coalesce(p_payload->>'actor_id', ''));
  v_actor_email text := nullif(trim(coalesce(p_payload->>'actor_email', '')), '');
  v_actor_role text := coalesce(nullif(trim(p_payload->>'actor_role'), ''), 'admin');
  v_decided_by text := coalesce(nullif(trim(p_payload->>'decided_by'), ''), v_actor_email, v_actor_id);
  v_decided_at timestamptz := coalesce(nullif(p_payload->>'decided_at', '')::timestamptz, now());
  v_target_sources text[] := array(
    select jsonb_array_elements_text(coalesce(p_payload->'target_sources', '[]'::jsonb))
  );
  v_evidence_urls text[] := array(
    select jsonb_array_elements_text(coalesce(p_payload->'evidence_urls', '[]'::jsonb))
  );
  v_saved_decision public.admin_editorial_decisions%rowtype;
  v_audit_id uuid;
begin
  if v_dedupe_key in (
    'match:2026-2027:j2:asec-mimosas-vs-stella-club',
    'match:2026-2027:j5:sol-fc-vs-es-agboville'
  ) then
    raise exception 'PROTECTED_PHASE317_MATCH: %', v_dedupe_key using errcode = '42501';
  end if;

  if length(v_decision_id) = 0 or length(v_actor_id) = 0 then
    raise exception 'DECISION_OR_ACTOR_REQUIRED' using errcode = '22023';
  end if;
  if length(v_justification) < 8 then
    raise exception 'JUSTIFICATION_TOO_SHORT' using errcode = '22023';
  end if;
  if v_set_validated = true and coalesce((v_provenance_notes->>'derived_from_standings_only')::boolean, false) = true then
    raise exception 'STANDINGS_AUTO_VALIDATE_FORBIDDEN' using errcode = '22023';
  end if;

  insert into public.admin_editorial_decisions (
    decision_id,
    season,
    entity_type,
    dedupe_key,
    target_sources,
    action_type,
    expected_raw_values,
    retained_values,
    set_validated,
    justification,
    evidence_urls,
    provenance_notes,
    is_active,
    supersedes_decision_id,
    decided_by,
    decided_at
  )
  values (
    v_decision_id,
    v_season,
    v_entity_type,
    v_dedupe_key,
    v_target_sources,
    v_action_type,
    coalesce(p_payload->'expected_raw_values', '{}'::jsonb),
    coalesce(p_payload->'retained_values', '{}'::jsonb),
    v_set_validated,
    v_justification,
    v_evidence_urls,
    v_provenance_notes,
    true,
    nullif(trim(coalesce(p_payload->>'supersedes_decision_id', '')), ''),
    v_decided_by,
    v_decided_at
  )
  returning * into v_saved_decision;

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
    coalesce(nullif(trim(p_payload->>'audit_action'), ''), 'arbitrate_match:' || v_action_type),
    'match',
    v_dedupe_key,
    p_payload->'audit_before',
    coalesce(p_payload->'audit_after', to_jsonb(v_saved_decision)),
    v_justification,
    'staging'
  )
  returning id into v_audit_id;

  return jsonb_build_object(
    'ok', true,
    'decision', to_jsonb(v_saved_decision),
    'audit_id', v_audit_id
  );
end;
$$;

revoke all on function public.admin_rpc_record_match_arbitration(jsonb) from public, anon, authenticated;
grant execute on function public.admin_rpc_record_match_arbitration(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 5. Insertion atomique d'anomalies détectées (toujours non validées) + audit
-- ---------------------------------------------------------------------------
create or replace function public.admin_rpc_upsert_anomalies(p_payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_actor_id text := trim(coalesce(p_payload->>'actor_id', ''));
  v_actor_email text := nullif(trim(coalesce(p_payload->>'actor_email', '')), '');
  v_actor_role text := coalesce(nullif(trim(p_payload->>'actor_role'), ''), 'admin');
  v_target_id text := coalesce(nullif(trim(p_payload->>'audit_target_id'), ''), 'unknown');
  v_justification text := trim(coalesce(p_payload->>'audit_justification', 'Analyse automatique des anomalies'));
  v_item jsonb;
  v_inserted_count integer := 0;
  v_audit_id uuid;
begin
  if length(v_actor_id) = 0 then
    raise exception 'ACTOR_ID_REQUIRED' using errcode = '22023';
  end if;

  if jsonb_typeof(p_payload->'anomalies') = 'array' then
    for v_item in select * from jsonb_array_elements(p_payload->'anomalies')
    loop
      insert into public.admin_anomaly_proposals (
        season,
        entity_type,
        anomaly_type,
        dedupe_key,
        source,
        title,
        description,
        confidence,
        evidence,
        suggested_action,
        proposal_status,
        editorial_validated
      )
      values (
        trim(v_item->>'season'),
        trim(v_item->>'entity_type'),
        trim(v_item->>'anomaly_type'),
        nullif(trim(coalesce(v_item->>'dedupe_key', '')), ''),
        trim(v_item->>'source'),
        trim(v_item->>'title'),
        trim(v_item->>'description'),
        greatest(0, least(1, (v_item->>'confidence')::numeric)),
        coalesce(v_item->'evidence', '[]'::jsonb),
        coalesce(v_item->'suggested_action', '{}'::jsonb),
        'pending_review',
        false
      );
      v_inserted_count := v_inserted_count + 1;
    end loop;
  end if;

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
    'run_anomaly_scan',
    'anomaly_scanner',
    v_target_id,
    null,
    coalesce(p_payload->'audit_after', jsonb_build_object('insertedCount', v_inserted_count)),
    v_justification,
    'staging'
  )
  returning id into v_audit_id;

  return jsonb_build_object(
    'ok', true,
    'inserted_count', v_inserted_count,
    'audit_id', v_audit_id
  );
end;
$$;

revoke all on function public.admin_rpc_upsert_anomalies(jsonb) from public, anon, authenticated;
grant execute on function public.admin_rpc_upsert_anomalies(jsonb) to service_role;

commit;
