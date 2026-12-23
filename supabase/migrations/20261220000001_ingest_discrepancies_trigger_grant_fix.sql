-- ONZE CI — DURCISSEMENT CIBLÉ GRANT TRIGGER ingest_discrepancies_ensure_key (PHASE 3.23)
-- CIBLE AUTORISÉE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.
-- PREUVE DE NON-RÉGRESSION (ROLLBACK-TESTÉE PG 17.12) :
--   anon_exec=false, auth_exec=false, svc_exec=true, trigger INSERT sous service_role OK (SHA-256 64 hex).

begin;

revoke all on function public.ingest_discrepancies_ensure_key() from public, anon, authenticated;
grant execute on function public.ingest_discrepancies_ensure_key() to service_role;

commit;
