-- ONZE CI — PROCÉDURE DE ROLLBACK GOUVERNANCE ADMIN AUTONOME (PHASE 3.18 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- CIBLE : Projet Supabase STAGING uniquement (`rolpapzbszmfdhrfqkfy`), JAMAIS Production.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT).
--   2. Supprime UNIQUEMENT les objets `admin_*` introduits en Phases 3.17 / 3.18.
--   3. Ne modifie ni ne supprime AUCUNE table `ingest_*`, aucune donnée J2/J5,
--      aucune table de Production et ne touche pas à `sync-ligue1` V6.
--
-- PROCÉDURE OPÉRATIONNELLE AVANT ROLLBACK :
--   1. Exporter un snapshot JSON/CSV des 6 tables `admin_*` si des décisions y ont été enregistrées.
--   2. Exécuter ce script sur STAGING uniquement.
--   3. Vérifier l'état résiduel via `20261217000000_admin_governance_pre_audit.sql` (section 2 vide).

begin;

-- 1. Suppression des RPC et triggers de gouvernance
drop function if exists public.get_admin_governance_counts();
drop function if exists public.get_approved_club_aliases();

drop trigger if exists trg_admin_club_alias_history_immutable on public.admin_club_alias_history;
drop trigger if exists trg_admin_audit_logs_immutable on public.admin_audit_logs;

-- 2. Suppression des tables `admin_*` dans l'ordre inverse des clés étrangères
drop table if exists public.admin_audit_logs;
drop table if exists public.admin_editorial_decisions;
drop table if exists public.admin_anomaly_proposals;
drop table if exists public.admin_club_alias_history;
drop table if exists public.admin_club_aliases;
drop table if exists public.admin_club_identities;

-- 3. Suppression des fonctions utilitaires restantes
drop function if exists public.prevent_admin_audit_mutation();
drop function if exists public.is_onze_admin();

commit;
