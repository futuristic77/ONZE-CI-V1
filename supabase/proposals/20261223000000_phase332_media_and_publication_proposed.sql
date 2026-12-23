-- ============================================================================
-- ONZE CI — Phase 3.32 Proposed Additive Migration (NON APPLIQUÉE EN PRODUCTION)
-- Target STAGING ref: rolpapzbszmfdhrfqkfy
-- Target PROD ref:    nbstkcvovldxjqddvrvn (INTERDITE sans autorisation explicite)
-- ============================================================================
-- Objectives:
--   1. Metadata table for managed media assets (logos, player photos, covers, stadia)
--      linked canonically to entity_id (never fuzzy name matching).
--   2. Publication batches table with cache invalidation tags and rollback refs.
--   3. Multi-source registry table (AFAD, 10NAMIC, ASEC, GSA, SofaScore manual_reference).
--   4. Operational editorial settings table (live_match, auto_publish, sofascore locked false).
--   5. Proposed Supabase Storage bucket `onze-ci-media` with strict MIME allowlist,
--      size cap (5 MB), and draft/ vs public/ path separation via RLS policies.
-- ============================================================================

begin;

-- 1. Media assets metadata
create table if not exists public.admin_media_assets (
  id text primary key,
  asset_type text not null check (
    asset_type in (
      'club_logo',
      'player_photo',
      'club_cover',
      'stadium_photo',
      'competition_visual',
      'editorial_image'
    )
  ),
  entity_type text not null check (
    entity_type in ('club', 'player', 'stadium', 'competition', 'editorial')
  ),
  entity_id text not null,
  entity_label text not null,
  filename text not null,
  storage_path text not null unique,
  mime_type text not null check (
    mime_type in ('image/png', 'image/jpeg', 'image/webp', 'image/svg+xml')
  ),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  sha256 text not null,
  alt_text text not null default '',
  credit text not null default '',
  visibility text not null default 'draft' check (visibility in ('draft', 'public')),
  publication_status text not null default 'to_verify' check (
    publication_status in (
      'to_verify',
      'pending',
      'validated',
      'ready_to_publish',
      'published',
      'rejected',
      'needs_correction'
    )
  ),
  crop_hint jsonb,
  version integer not null default 1 check (version >= 1),
  replaces_asset_id text references public.admin_media_assets (id) on delete set null,
  archived boolean not null default false,
  uploaded_by text not null,
  uploaded_at timestamptz not null default now()
);

create index if not exists idx_admin_media_assets_entity
  on public.admin_media_assets (asset_type, entity_id, archived, visibility);

alter table public.admin_media_assets enable row level security;

drop policy if exists "admin_media_public_read_published" on public.admin_media_assets;
create policy "admin_media_public_read_published"
  on public.admin_media_assets
  for select
  using (visibility = 'public' and publication_status = 'published' and archived = false);

drop policy if exists "admin_media_admin_all" on public.admin_media_assets;
create policy "admin_media_admin_all"
  on public.admin_media_assets
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- 2. Publication batches & rollback audit
create table if not exists public.admin_publication_batches (
  id text primary key,
  cache_version integer not null,
  published_at timestamptz not null default now(),
  actor_id text not null,
  actor_email text,
  target_environment text not null check (target_environment in ('local_sandbox', 'staging', 'production')),
  status text not null check (status in ('published', 'partial', 'blocked', 'rolled_back')),
  entity_counts jsonb not null default '{}'::jsonb,
  published_ids jsonb not null default '[]'::jsonb,
  pending_ids jsonb not null default '[]'::jsonb,
  failed_items jsonb not null default '[]'::jsonb,
  cache_tags_invalidated jsonb not null default '[]'::jsonb,
  summary text not null default '',
  rollback_ref_id text references public.admin_publication_batches (id) on delete set null
);

alter table public.admin_publication_batches enable row level security;

drop policy if exists "admin_publication_batches_admin_all" on public.admin_publication_batches;
create policy "admin_publication_batches_admin_all"
  on public.admin_publication_batches
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- 3. Multi-source registry
create table if not exists public.admin_source_registry (
  id text primary key,
  name text not null,
  reference_url text not null,
  collection_type text not null check (collection_type in ('html_public', 'manual_reference', 'excluded')),
  authorization_status text not null check (
    authorization_status in ('authorized_robots', 'pending_authorization', 'excluded')
  ),
  auto_collect_enabled boolean not null default false,
  robots_allowed boolean not null default false,
  accessible_categories jsonb not null default '[]'::jsonb,
  authority_weight numeric(4, 2) not null default 0.00 check (authority_weight >= 0 and authority_weight <= 1),
  freshness_status text not null default 'unknown',
  last_collected_at timestamptz,
  last_success_at timestamptz,
  last_http_status integer,
  records_count integer not null default 0,
  errors_count integer not null default 0,
  note text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.admin_source_registry enable row level security;

drop policy if exists "admin_source_registry_admin_all" on public.admin_source_registry;
create policy "admin_source_registry_admin_all"
  on public.admin_source_registry
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- 4. Editorial settings (safety locks enforced by CHECK constraints)
create table if not exists public.admin_editorial_settings (
  id text primary key default 'default' check (id = 'default'),
  live_match_enabled boolean not null default false check (live_match_enabled = false),
  auto_publish_enabled boolean not null default false check (auto_publish_enabled = false),
  sofascore_auto_collect_enabled boolean not null default false check (sofascore_auto_collect_enabled = false),
  sofascore_authorization_ref text not null default '',
  gsa_collector_enabled boolean not null default true,
  default_cache_ttl_seconds integer not null default 300 check (default_cache_ttl_seconds between 30 and 3600),
  svg_sanitization_strict boolean not null default true check (svg_sanitization_strict = true),
  updated_at timestamptz not null default now()
);

alter table public.admin_editorial_settings enable row level security;

drop policy if exists "admin_editorial_settings_admin_all" on public.admin_editorial_settings;
create policy "admin_editorial_settings_admin_all"
  on public.admin_editorial_settings
  for all
  to authenticated
  using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

-- 5. Proposed Supabase Storage bucket (apply ONLY after verifying existing buckets in target env)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'onze-ci-media',
  'onze-ci-media',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do nothing;

-- Only public/ prefix is readable publicly; draft/ prefix stays strictly admin-only.
drop policy if exists "onze_ci_media_public_read" on storage.objects;
create policy "onze_ci_media_public_read"
  on storage.objects
  for select
  using (bucket_id = 'onze-ci-media' and (storage.foldername(name))[1] = 'public');

drop policy if exists "onze_ci_media_admin_read_all" on storage.objects;
create policy "onze_ci_media_admin_read_all"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

drop policy if exists "onze_ci_media_admin_insert" on storage.objects;
create policy "onze_ci_media_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'onze-ci-media'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

drop policy if exists "onze_ci_media_admin_update" on storage.objects;
create policy "onze_ci_media_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  )
  with check (
    bucket_id = 'onze-ci-media'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

drop policy if exists "onze_ci_media_admin_delete" on storage.objects;
create policy "onze_ci_media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

commit;
