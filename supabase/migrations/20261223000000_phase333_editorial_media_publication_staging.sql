-- ============================================================================
-- ONZE CI — Phase 3.33 Additive Migration on STAGING ONLY
-- Authorized STAGING project ref : rolpapzbszmfdhrfqkfy
-- Forbidden Production ref       : nbstkcvovldxjqddvrvn (NEVER apply there)
-- ============================================================================
-- Guarantees:
--   1. Strictly additive, idempotent, transactional (BEGIN ... COMMIT).
--   2. Zero drops/truncates/modifications to existing 6 admin_* tables, 8 ingest_*
--      tables, 5 admin_rpc_* functions, J2/J5 invariants, or auth.users.
--   3. Strict RLS on every table (`anon` revoked on drafts/settings/batches/state;
--      admin checks via `public.is_onze_admin()` reading `app_metadata` only).
--   4. Dedicated `public_published_snapshot` stores ONLY explicitly published items.
--   5. Private `onze-ci-media` Supabase Storage bucket with strict MIME/size caps
--      and draft/ vs public/ path separation.
-- ============================================================================

begin;

-- 1. Media assets metadata (logos, portraits, covers, stadia, competition, editorial)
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
  bucket_name text not null default 'onze-ci-media',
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
revoke all on table public.admin_media_assets from public, anon, authenticated;
grant select on table public.admin_media_assets to anon, authenticated;
grant all on table public.admin_media_assets to service_role;

drop policy if exists service_role_all on public.admin_media_assets;
create policy service_role_all
  on public.admin_media_assets
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists admin_media_public_read_published on public.admin_media_assets;
create policy admin_media_public_read_published
  on public.admin_media_assets
  for select
  to anon, authenticated
  using (visibility = 'public' and publication_status = 'published' and archived = false);

drop policy if exists admin_media_admin_all on public.admin_media_assets;
create policy admin_media_admin_all
  on public.admin_media_assets
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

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
revoke all on table public.admin_publication_batches from public, anon, authenticated;
grant select on table public.admin_publication_batches to authenticated;
grant all on table public.admin_publication_batches to service_role;

drop policy if exists service_role_all on public.admin_publication_batches;
create policy service_role_all
  on public.admin_publication_batches
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists admin_publication_batches_admin_all on public.admin_publication_batches;
create policy admin_publication_batches_admin_all
  on public.admin_publication_batches
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

-- 3. Multi-source registry
create table if not exists public.admin_source_registry (
  id text primary key,
  name text not null,
  reference_url text not null,
  collection_type text not null check (
    collection_type in ('html_scraper', 'html_public', 'manual_reference', 'api_control', 'club_site', 'excluded')
  ),
  authorization_status text not null check (
    authorization_status in ('authorized_robots', 'pending_authorization', 'blocked_fail_closed', 'excluded')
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
revoke all on table public.admin_source_registry from public, anon, authenticated;
grant select on table public.admin_source_registry to authenticated;
grant all on table public.admin_source_registry to service_role;

drop policy if exists service_role_all on public.admin_source_registry;
create policy service_role_all
  on public.admin_source_registry
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists admin_source_registry_admin_all on public.admin_source_registry;
create policy admin_source_registry_admin_all
  on public.admin_source_registry
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

-- 4. Editorial settings (hard safety locks via CHECK constraints)
create table if not exists public.admin_editorial_settings (
  id text primary key default 'default' check (id = 'default'),
  season text not null default '2026-2027',
  live_match_enabled boolean not null default false check (live_match_enabled = false),
  auto_publish_enabled boolean not null default false check (auto_publish_enabled = false),
  sofascore_auto_collect_enabled boolean not null default false check (sofascore_auto_collect_enabled = false),
  sofascore_authorization_ref text not null default '',
  gsa_collector_enabled boolean not null default true,
  default_cache_ttl_seconds integer not null default 300 check (default_cache_ttl_seconds between 30 and 3600),
  max_upload_bytes integer not null default 5242880 check (max_upload_bytes > 0 and max_upload_bytes <= 5242880),
  svg_sanitization_strict boolean not null default true check (svg_sanitization_strict = true),
  default_bucket_name text not null default 'onze-ci-media',
  updated_at timestamptz not null default now()
);

alter table public.admin_editorial_settings enable row level security;
revoke all on table public.admin_editorial_settings from public, anon, authenticated;
grant select on table public.admin_editorial_settings to authenticated;
grant all on table public.admin_editorial_settings to service_role;

drop policy if exists service_role_all on public.admin_editorial_settings;
create policy service_role_all
  on public.admin_editorial_settings
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists admin_editorial_settings_admin_all on public.admin_editorial_settings;
create policy admin_editorial_settings_admin_all
  on public.admin_editorial_settings
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

-- 5. Working editorial state (drafts & validated overrides; strictly admin/service_role only)
create table if not exists public.admin_editorial_state (
  id text primary key default 'default' check (id = 'default'),
  version integer not null default 1,
  cache_version integer not null default 1,
  cache_tags jsonb not null default '{"home":1,"matches":1,"clubs":1,"players":1,"standings":1,"stats":1,"media":1,"search":1}'::jsonb,
  clubs jsonb not null default '[]'::jsonb,
  players jsonb not null default '[]'::jsonb,
  matches jsonb not null default '[]'::jsonb,
  standings jsonb not null default '[]'::jsonb,
  stats_entries jsonb not null default '[]'::jsonb,
  audit_trail jsonb not null default '[]'::jsonb,
  updated_by text not null default 'system:init',
  updated_at timestamptz not null default now()
);

alter table public.admin_editorial_state enable row level security;
revoke all on table public.admin_editorial_state from public, anon, authenticated;
grant select on table public.admin_editorial_state to authenticated;
grant all on table public.admin_editorial_state to service_role;

drop policy if exists service_role_all on public.admin_editorial_state;
create policy service_role_all
  on public.admin_editorial_state
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists admin_editorial_state_admin_all on public.admin_editorial_state;
create policy admin_editorial_state_admin_all
  on public.admin_editorial_state
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

-- 6. Publicly published snapshot projection (explicitly published items ONLY; never drafts)
create table if not exists public.public_published_snapshot (
  id text primary key default 'default' check (id = 'default'),
  cache_version integer not null default 1,
  cache_tags jsonb not null default '{"home":1,"matches":1,"clubs":1,"players":1,"standings":1,"stats":1,"media":1,"search":1}'::jsonb,
  snapshot jsonb not null default '{"ok":true,"cacheVersion":1,"clubs":[],"players":[],"matches":[],"standings":[],"statsEntries":[],"mediaByEntity":{}}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.public_published_snapshot enable row level security;
revoke all on table public.public_published_snapshot from public, anon, authenticated;
grant select on table public.public_published_snapshot to anon, authenticated;
grant all on table public.public_published_snapshot to service_role;

drop policy if exists service_role_all on public.public_published_snapshot;
create policy service_role_all
  on public.public_published_snapshot
  for all
  to service_role
  using (true)
  with check (true);

drop policy if exists public_published_snapshot_read on public.public_published_snapshot;
create policy public_published_snapshot_read
  on public.public_published_snapshot
  for select
  to anon, authenticated
  using (true);

drop policy if exists public_published_snapshot_admin_write on public.public_published_snapshot;
create policy public_published_snapshot_admin_write
  on public.public_published_snapshot
  for all
  to authenticated
  using (public.is_onze_admin())
  with check (public.is_onze_admin());

-- Initialize baseline rows idempotently (no overwrite of existing data)
insert into public.admin_editorial_settings (id) values ('default') on conflict (id) do nothing;
insert into public.admin_editorial_state (id) values ('default') on conflict (id) do nothing;
insert into public.public_published_snapshot (id) values ('default') on conflict (id) do nothing;

-- 7. Private Supabase Storage bucket `onze-ci-media` with strict draft vs public separation
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'onze-ci-media',
  'onze-ci-media',
  false,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

drop policy if exists "onze_ci_media_public_read" on storage.objects;
create policy "onze_ci_media_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (
    bucket_id = 'onze-ci-media'
    and (storage.foldername(name))[1] = 'public'
    and exists (
      select 1
      from public.admin_media_assets a
      where a.storage_path = name
        and a.visibility = 'public'
        and a.publication_status = 'published'
        and a.archived = false
    )
  );

drop policy if exists "onze_ci_media_admin_read_all" on storage.objects;
create policy "onze_ci_media_admin_read_all"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and public.is_onze_admin()
  );

drop policy if exists "onze_ci_media_admin_insert" on storage.objects;
create policy "onze_ci_media_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'onze-ci-media'
    and public.is_onze_admin()
  );

drop policy if exists "onze_ci_media_admin_update" on storage.objects;
create policy "onze_ci_media_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and public.is_onze_admin()
  )
  with check (
    bucket_id = 'onze-ci-media'
    and public.is_onze_admin()
  );

drop policy if exists "onze_ci_media_admin_delete" on storage.objects;
create policy "onze_ci_media_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'onze-ci-media'
    and public.is_onze_admin()
  );

commit;
