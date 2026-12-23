-- ============================================================================
-- ONZE CI — Phase 3.32 Proposed Rollback Migration
-- Use ONLY if reverting 20261223000000_phase332_media_and_publication_proposed.sql
-- ============================================================================

begin;

drop policy if exists "onze_ci_media_admin_delete" on storage.objects;
drop policy if exists "onze_ci_media_admin_update" on storage.objects;
drop policy if exists "onze_ci_media_admin_insert" on storage.objects;
drop policy if exists "onze_ci_media_admin_read_all" on storage.objects;
drop policy if exists "onze_ci_media_public_read" on storage.objects;

-- Note: do NOT delete non-empty buckets automatically in rollback to preserve media history.
-- Review objects in `onze-ci-media` manually before removing the bucket.

drop table if exists public.admin_editorial_settings;
drop table if exists public.admin_source_registry;
drop table if exists public.admin_publication_batches;
drop table if exists public.admin_media_assets;

commit;
