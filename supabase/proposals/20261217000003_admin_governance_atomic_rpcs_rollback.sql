-- ONZE CI — ROLLBACK DES RPC TRANSACTIONNELLES ATOMIQUES (PHASE 3.20 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- GARANTIE : Supprime uniquement les 5 fonctions RPC créées par `20261217000003_admin_governance_atomic_rpcs_proposed.sql`.
-- Ne touche ni aux tables `admin_*`, ni aux tables `ingest_*`, ni à J2/J5, ni à la Production.

begin;

drop function if exists public.admin_rpc_upsert_club_alias(jsonb);
drop function if exists public.admin_rpc_delete_draft_alias(jsonb);
drop function if exists public.admin_rpc_review_anomaly(jsonb);
drop function if exists public.admin_rpc_record_match_arbitration(jsonb);
drop function if exists public.admin_rpc_upsert_anomalies(jsonb);

commit;
