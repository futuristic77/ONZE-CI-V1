-- ONZE CI — ROLLBACK CORRECTIF IMMUABILITÉ HISTORIQUE ALIAS (PHASE 3.23)
-- CIBLE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.
-- NOTE : Restaure uniquement la contrainte FK initiale si aucune ligne orpheline n'existe.

begin;

alter table public.admin_club_alias_history
  drop constraint if exists admin_club_alias_history_alias_id_fkey;

alter table public.admin_club_alias_history
  add constraint admin_club_alias_history_alias_id_fkey
  foreign key (alias_id) references public.admin_club_aliases (id) on delete set null
  not valid;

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

commit;
