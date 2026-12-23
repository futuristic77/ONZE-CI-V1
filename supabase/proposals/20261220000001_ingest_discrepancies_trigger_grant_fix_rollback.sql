-- ONZE CI — ROLLBACK GRANT TRIGGER ingest_discrepancies_ensure_key (PHASE 3.23)
begin;
grant execute on function public.ingest_discrepancies_ensure_key() to public, anon, authenticated, service_role;
commit;
