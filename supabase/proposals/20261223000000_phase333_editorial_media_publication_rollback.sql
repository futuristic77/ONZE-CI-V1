-- ============================================================================
-- ONZE CI — Phase 3.33 Proposed Rollback Migration (NON DESTRUCTIF PAR DÉFAUT)
-- Revert ONLY Phase 3.33 schema objects if needed; never touch Phase 3.17-3.23 tables.
-- ============================================================================

begin;

drop policy if exists "onze_ci_media_admin_delete" on storage.objects;
drop policy if exists "onze_ci_media_admin_update" on storage.objects;
drop policy if exists "onze_ci_media_admin_insert" on storage.objects;
drop policy if exists "onze_ci_media_admin_read_all" on storage.objects;
drop policy if exists "onze_ci_media_public_read" on storage.objects;

drop table if exists public.public_published_snapshot;
drop table if exists public.admin_editorial_state;
drop table if exists public.admin_editorial_settings;
drop table if exists public.admin_source_registry;
drop table if exists public.admin_publication_batches;
drop table if exists public.admin_media_assets;

commit;
