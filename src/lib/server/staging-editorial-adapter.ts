import fs from 'node:fs'
import path from 'node:path'

import type {
  AdminMediaAssetItem,
  AdminSettingsConfig,
  PublicationBatchItem,
  SourceRegistryItem,
} from '../admin-types.ts'
import {
  EXPECTED_STAGING_PROJECT_REF,
  FORBIDDEN_PRODUCTION_PROJECT_REF,
  resolveStrictStagingAuthConfig,
  type AdminActor,
  type StrictStagingAuthConfig,
} from './admin-auth.ts'
import {
  buildSourceRegistry,
  createEmptyEditorialOverlay,
  loadEditorialOverlay,
  resolveLocalMediaRootDir,
  saveEditorialOverlay,
  type EditorialOverlayStore,
} from './editorial-store.ts'
import { GovernanceError, type GovernanceStore } from './governance/repository.ts'
import { resolveAdminStorageMode } from './governance/governance-service.ts'
import { resolveSafeLocalMediaPath } from './media-security.ts'
import {
  buildPublishedPublicSnapshot,
  type PublishedPublicSnapshot,
} from './publication-engine.ts'
import { redactSecrets } from './python-scraper-bridge.ts'

export type StagingFetchLike = (input: string, init?: RequestInit) => Promise<Response>

function encodeStorageObjectPath(objectPath: string): string {
  return objectPath
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

export function isStagingEditorialMode(sourceEnv: NodeJS.ProcessEnv = process.env): boolean {
  if (resolveAdminStorageMode(sourceEnv) !== 'staging') {
    return false
  }
  const cfg = resolveStrictStagingAuthConfig(sourceEnv)
  return cfg.ok && cfg.projectRef === EXPECTED_STAGING_PROJECT_REF
}

function assertVerifiedStagingConfig(sourceEnv: NodeJS.ProcessEnv): StrictStagingAuthConfig {
  const cfg = resolveStrictStagingAuthConfig(sourceEnv)
  if (!cfg.ok || !cfg.supabaseUrl || !cfg.serviceRoleKey || !cfg.publishableKey) {
    throw new GovernanceError(
      cfg.status === 403 ? 403 : 503,
      cfg.errors[0] ?? 'Configuration Supabase STAGING requise pour l’écriture distante.',
    )
  }
  if (
    cfg.projectRef !== EXPECTED_STAGING_PROJECT_REF ||
    cfg.supabaseUrl.includes(FORBIDDEN_PRODUCTION_PROJECT_REF)
  ) {
    throw new GovernanceError(403, 'Refus absolu : cible hors STAGING autorisé (rolpapzbszmfdhrfqkfy).')
  }
  return cfg
}

function serviceHeaders(cfg: StrictStagingAuthConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: cfg.serviceRoleKey!,
    Authorization: `Bearer ${cfg.serviceRoleKey!}`,
    ...extra,
  }
}

export async function uploadMediaObjectToStagingStorage(
  params: {
    bucketName: string
    storagePath: string
    bytes: Buffer
    mimeType: string
  },
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<void> {
  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const url = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(params.bucketName)}/${encodeStorageObjectPath(params.storagePath)}`
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: serviceHeaders(cfg, {
      'content-type': params.mimeType,
      'x-upsert': 'true',
      'cache-control': '3600',
    }),
    body: new Uint8Array(params.bytes),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '')
    throw new GovernanceError(
      502,
      redactSecrets(`Échec upload Storage STAGING (HTTP ${res.status}): ${bodyText.slice(0, 180)}`, sourceEnv),
    )
  }
}

export async function copyMediaObjectInStagingStorage(
  params: {
    bucketName: string
    sourcePath: string
    targetPath: string
  },
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<void> {
  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const copyUrl = `${cfg.supabaseUrl}/storage/v1/object/copy`
  const res = await fetchImpl(copyUrl, {
    method: 'POST',
    headers: serviceHeaders(cfg, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      bucketId: params.bucketName,
      sourceKey: params.sourcePath,
      destinationKey: params.targetPath,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (res.ok) return

  // Fallback: download and re-upload if object/copy returns conflict or unsupported
  const dl = await downloadMediaObjectFromStagingStorage(
    { bucketName: params.bucketName, storagePath: params.sourcePath },
    sourceEnv,
    fetchImpl,
  )
  await uploadMediaObjectToStagingStorage(
    {
      bucketName: params.bucketName,
      storagePath: params.targetPath,
      bytes: dl.bytes,
      mimeType: dl.contentType || 'application/octet-stream',
    },
    sourceEnv,
    fetchImpl,
  )
}

export async function downloadMediaObjectFromStagingStorage(
  params: { bucketName: string; storagePath: string },
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<{ bytes: Buffer; contentType: string | null }> {
  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const url = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(params.bucketName)}/${encodeStorageObjectPath(params.storagePath)}`
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: serviceHeaders(cfg),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) {
    throw new GovernanceError(
      res.status === 404 ? 404 : 502,
      `Impossible de lire l’objet média STAGING (HTTP ${res.status}).`,
    )
  }
  const ab = await res.arrayBuffer()
  return {
    bytes: Buffer.from(ab),
    contentType: res.headers.get('content-type'),
  }
}

export async function promotePublishedMediaStoragePaths(
  overlay: EditorialOverlayStore,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<void> {
  const staging = isStagingEditorialMode(sourceEnv)
  const mediaRoot = staging ? null : resolveLocalMediaRootDir(sourceEnv)

  for (const asset of overlay.mediaAssets) {
    if (
      !asset.archived &&
      asset.visibility === 'public' &&
      asset.publicationStatus === 'published' &&
      asset.storagePath.startsWith('draft/')
    ) {
      const targetPath = asset.storagePath.replace(/^draft\//, 'public/')
      if (staging) {
        await copyMediaObjectInStagingStorage(
          {
            bucketName: asset.bucketName || 'onze-ci-media',
            sourcePath: asset.storagePath,
            targetPath,
          },
          sourceEnv,
          fetchImpl,
        )
      } else if (mediaRoot) {
        const srcDisk = resolveSafeLocalMediaPath(mediaRoot, asset.storagePath)
        const dstDisk = resolveSafeLocalMediaPath(mediaRoot, targetPath)
        if (fs.existsSync(srcDisk)) {
          fs.mkdirSync(path.dirname(dstDisk), { recursive: true })
          fs.copyFileSync(srcDisk, dstDisk)
        }
      }
      asset.storagePath = targetPath
    }
  }
}

export async function deleteMediaObjectInStagingStorage(
  params: { bucketName: string; storagePath: string },
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<void> {
  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const url = `${cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(params.bucketName)}/${encodeStorageObjectPath(params.storagePath)}`
  await fetchImpl(url, {
    method: 'DELETE',
    headers: serviceHeaders(cfg),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
}

export async function demoteNonPublicMediaStoragePaths(
  overlay: EditorialOverlayStore,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<void> {
  const staging = isStagingEditorialMode(sourceEnv)
  const mediaRoot = staging ? null : resolveLocalMediaRootDir(sourceEnv)

  for (const asset of overlay.mediaAssets) {
    const shouldBePublic = !asset.archived && asset.visibility === 'public' && asset.publicationStatus === 'published'
    if (!shouldBePublic && asset.storagePath.startsWith('public/')) {
      const targetPath = asset.storagePath.replace(/^public\//, 'draft/')
      if (staging) {
        await copyMediaObjectInStagingStorage(
          {
            bucketName: asset.bucketName || 'onze-ci-media',
            sourcePath: asset.storagePath,
            targetPath,
          },
          sourceEnv,
          fetchImpl,
        ).catch(() => undefined)
        await deleteMediaObjectInStagingStorage(
          {
            bucketName: asset.bucketName || 'onze-ci-media',
            storagePath: asset.storagePath,
          },
          sourceEnv,
          fetchImpl,
        )
      } else if (mediaRoot) {
        const srcDisk = resolveSafeLocalMediaPath(mediaRoot, asset.storagePath)
        const dstDisk = resolveSafeLocalMediaPath(mediaRoot, targetPath)
        if (fs.existsSync(srcDisk)) {
          fs.mkdirSync(path.dirname(dstDisk), { recursive: true })
          fs.copyFileSync(srcDisk, dstDisk)
          fs.rmSync(srcDisk, { force: true })
        }
      }
      asset.storagePath = targetPath
    }
  }
}

function mapMediaRowToItem(row: Record<string, unknown>): AdminMediaAssetItem {
  return {
    id: String(row.id),
    entityType: String(row.entity_type) as AdminMediaAssetItem['entityType'],
    entityId: String(row.entity_id),
    entityLabel: String(row.entity_label ?? row.entity_id),
    assetType: String(row.asset_type) as AdminMediaAssetItem['assetType'],
    filename: String(row.filename ?? ''),
    mimeType: String(row.mime_type ?? 'image/png'),
    sizeBytes: Number(row.size_bytes ?? 0),
    storagePath: String(row.storage_path ?? ''),
    bucketName: String(row.bucket_name ?? 'onze-ci-media'),
    url: `/api/media/${String(row.id)}?v=${Number(row.version ?? 1)}`,
    version: Number(row.version ?? 1),
    visibility: row.visibility === 'public' ? 'public' : 'draft',
    publicationStatus: String(row.publication_status ?? 'to_verify') as AdminMediaAssetItem['publicationStatus'],
    cropHint:
      row.crop_hint && typeof row.crop_hint === 'object'
        ? (row.crop_hint as AdminMediaAssetItem['cropHint'])
        : null,
    altText: String(row.alt_text ?? ''),
    credit: String(row.credit ?? ''),
    sha256: String(row.sha256 ?? ''),
    uploadedBy: String(row.uploaded_by ?? 'admin'),
    uploadedAt: String(row.uploaded_at ?? new Date().toISOString()),
    replacesAssetId: row.replaces_asset_id ? String(row.replaces_asset_id) : null,
    archived: Boolean(row.archived),
  }
}

function mapItemToMediaRow(asset: AdminMediaAssetItem): Record<string, unknown> {
  return {
    id: asset.id,
    asset_type: asset.assetType,
    entity_type: asset.entityType,
    entity_id: asset.entityId,
    entity_label: asset.entityLabel,
    filename: asset.filename,
    storage_path: asset.storagePath,
    bucket_name: asset.bucketName || 'onze-ci-media',
    mime_type: asset.mimeType,
    size_bytes: asset.sizeBytes,
    sha256: asset.sha256,
    alt_text: asset.altText,
    credit: asset.credit,
    visibility: asset.visibility,
    publication_status: asset.publicationStatus,
    crop_hint: asset.cropHint,
    version: asset.version,
    replaces_asset_id: asset.replacesAssetId,
    archived: asset.archived,
    uploaded_by: asset.uploadedBy,
    uploaded_at: asset.uploadedAt,
  }
}

function mapBatchRowToItem(row: Record<string, unknown>): PublicationBatchItem {
  return {
    id: String(row.id),
    version: Number(row.cache_version ?? 1),
    publishedAt: String(row.published_at ?? new Date().toISOString()),
    actorId: String(row.actor_id ?? ''),
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    targetEnvironment: String(row.target_environment ?? 'staging') as PublicationBatchItem['targetEnvironment'],
    status: String(row.status ?? 'published') as PublicationBatchItem['status'],
    entityCounts:
      row.entity_counts && typeof row.entity_counts === 'object'
        ? (row.entity_counts as Record<string, number>)
        : {},
    publishedIds: Array.isArray(row.published_ids) ? (row.published_ids as string[]) : [],
    pendingIds: Array.isArray(row.pending_ids) ? (row.pending_ids as string[]) : [],
    failedItems: Array.isArray(row.failed_items)
      ? (row.failed_items as Array<{ id: string; reason: string }>)
      : [],
    cacheTagsInvalidated: Array.isArray(row.cache_tags_invalidated)
      ? (row.cache_tags_invalidated as string[])
      : [],
    summary: String(row.summary ?? ''),
    rollbackRefId: row.rollback_ref_id ? String(row.rollback_ref_id) : null,
  }
}

async function fetchRestJson<T>(
  url: string,
  headers: Record<string, string>,
  fetchImpl: StagingFetchLike,
  sourceEnv: NodeJS.ProcessEnv,
): Promise<T> {
  const res = await fetchImpl(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new GovernanceError(
      502,
      redactSecrets(`Erreur lecture STAGING PostgREST (HTTP ${res.status}): ${txt.slice(0, 160)}`, sourceEnv),
    )
  }
  return (await res.json()) as T
}

export async function loadEditorialOverlayAsync(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<EditorialOverlayStore> {
  if (!isStagingEditorialMode(sourceEnv)) {
    return loadEditorialOverlay(sourceEnv)
  }
  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const headers = serviceHeaders(cfg, { accept: 'application/json' })

  const [stateRows, mediaRows, batchRows, settingsRows] = await Promise.all([
    fetchRestJson<Array<Record<string, unknown>>>(
      `${cfg.supabaseUrl}/rest/v1/admin_editorial_state?id=eq.default&select=*`,
      headers,
      fetchImpl,
      sourceEnv,
    ),
    fetchRestJson<Array<Record<string, unknown>>>(
      `${cfg.supabaseUrl}/rest/v1/admin_media_assets?select=*&order=uploaded_at.desc&limit=500`,
      headers,
      fetchImpl,
      sourceEnv,
    ),
    fetchRestJson<Array<Record<string, unknown>>>(
      `${cfg.supabaseUrl}/rest/v1/admin_publication_batches?select=*&order=published_at.desc&limit=80`,
      headers,
      fetchImpl,
      sourceEnv,
    ),
    fetchRestJson<Array<Record<string, unknown>>>(
      `${cfg.supabaseUrl}/rest/v1/admin_editorial_settings?id=eq.default&select=*`,
      headers,
      fetchImpl,
      sourceEnv,
    ),
  ])

  const stateRow = stateRows[0] ?? {}
  const settingsRow = settingsRows[0] ?? {}
  const base = createEmptyEditorialOverlay(
    typeof settingsRow.season === 'string' ? settingsRow.season : '2026-2027',
  )

  const settings: AdminSettingsConfig = {
    season: typeof settingsRow.season === 'string' ? settingsRow.season : base.settings.season,
    liveMatchEnabled: false,
    autoPublishEnabled: false,
    gsaCollectorEnabled:
      typeof settingsRow.gsa_collector_enabled === 'boolean'
        ? settingsRow.gsa_collector_enabled
        : base.settings.gsaCollectorEnabled,
    sofascoreAutoCollectEnabled: false,
    sofascoreAuthorizationRef:
      typeof settingsRow.sofascore_authorization_ref === 'string' && settingsRow.sofascore_authorization_ref
        ? settingsRow.sofascore_authorization_ref
        : null,
    defaultCacheTtlSeconds:
      typeof settingsRow.default_cache_ttl_seconds === 'number'
        ? settingsRow.default_cache_ttl_seconds
        : base.settings.defaultCacheTtlSeconds,
    maxUploadBytes:
      typeof settingsRow.max_upload_bytes === 'number'
        ? settingsRow.max_upload_bytes
        : base.settings.maxUploadBytes,
    svgSanitizationStrict: true,
    defaultBucketName:
      typeof settingsRow.default_bucket_name === 'string'
        ? settingsRow.default_bucket_name
        : 'onze-ci-media',
  }

  return {
    version: typeof stateRow.version === 'number' ? stateRow.version : 1,
    cacheVersion: typeof stateRow.cache_version === 'number' ? stateRow.cache_version : 1,
    cacheTags:
      stateRow.cache_tags && typeof stateRow.cache_tags === 'object'
        ? { ...base.cacheTags, ...(stateRow.cache_tags as Record<string, number>) }
        : base.cacheTags,
    clubs: Array.isArray(stateRow.clubs) ? (stateRow.clubs as EditorialOverlayStore['clubs']) : [],
    players: Array.isArray(stateRow.players) ? (stateRow.players as EditorialOverlayStore['players']) : [],
    matches: Array.isArray(stateRow.matches) ? (stateRow.matches as EditorialOverlayStore['matches']) : [],
    standings: Array.isArray(stateRow.standings)
      ? (stateRow.standings as EditorialOverlayStore['standings'])
      : [],
    statsEntries: Array.isArray(stateRow.stats_entries)
      ? (stateRow.stats_entries as EditorialOverlayStore['statsEntries'])
      : [],
    auditTrail: Array.isArray(stateRow.audit_trail)
      ? (stateRow.audit_trail as EditorialOverlayStore['auditTrail'])
      : [],
    mediaAssets: mediaRows.map(mapMediaRowToItem),
    publications: batchRows.map(mapBatchRowToItem),
    settings,
  }
}

async function upsertRest(
  url: string,
  headers: Record<string, string>,
  payload: unknown,
  fetchImpl: StagingFetchLike,
  sourceEnv: NodeJS.ProcessEnv,
): Promise<void> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000),
  })
  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    throw new GovernanceError(
      502,
      redactSecrets(`Erreur écriture STAGING PostgREST (HTTP ${res.status}): ${txt.slice(0, 180)}`, sourceEnv),
    )
  }
}

export async function saveEditorialOverlayAsync(
  overlay: EditorialOverlayStore,
  options: {
    actor?: AdminActor | null
    store?: GovernanceStore | null
    sourceEnv?: NodeJS.ProcessEnv
    fetchImpl?: StagingFetchLike
  } = {},
): Promise<void> {
  const sourceEnv = options.sourceEnv ?? process.env
  const fetchImpl = options.fetchImpl ?? ((u, i) => fetch(u, i))

  await promotePublishedMediaStoragePaths(overlay, sourceEnv, fetchImpl)
  await demoteNonPublicMediaStoragePaths(overlay, sourceEnv, fetchImpl)

  if (!isStagingEditorialMode(sourceEnv)) {
    saveEditorialOverlay(overlay, sourceEnv)
    return
  }

  const cfg = assertVerifiedStagingConfig(sourceEnv)
  const headers = serviceHeaders(cfg)
  const now = new Date().toISOString()
  const updatedBy = options.actor?.email ?? options.actor?.id ?? 'system:admin'

  // Upsert editorial working state (drafts & overrides, admin-only RLS)
  await upsertRest(
    `${cfg.supabaseUrl}/rest/v1/admin_editorial_state?on_conflict=id`,
    headers,
    {
      id: 'default',
      version: overlay.version,
      cache_version: overlay.cacheVersion,
      cache_tags: overlay.cacheTags,
      clubs: overlay.clubs,
      players: overlay.players,
      matches: overlay.matches,
      standings: overlay.standings,
      stats_entries: overlay.statsEntries,
      audit_trail: overlay.auditTrail.slice(0, 200),
      updated_by: updatedBy,
      updated_at: now,
    },
    fetchImpl,
    sourceEnv,
  )

  // Upsert editorial settings (hard-enforcing safety locks)
  await upsertRest(
    `${cfg.supabaseUrl}/rest/v1/admin_editorial_settings?on_conflict=id`,
    headers,
    {
      id: 'default',
      season: overlay.settings.season,
      live_match_enabled: false,
      auto_publish_enabled: false,
      sofascore_auto_collect_enabled: false,
      sofascore_authorization_ref: overlay.settings.sofascoreAuthorizationRef ?? '',
      gsa_collector_enabled: overlay.settings.gsaCollectorEnabled,
      default_cache_ttl_seconds: overlay.settings.defaultCacheTtlSeconds,
      max_upload_bytes: overlay.settings.maxUploadBytes,
      svg_sanitization_strict: true,
      default_bucket_name: overlay.settings.defaultBucketName || 'onze-ci-media',
      updated_at: now,
    },
    fetchImpl,
    sourceEnv,
  )

  // Upsert media assets metadata
  if (overlay.mediaAssets.length > 0) {
    await upsertRest(
      `${cfg.supabaseUrl}/rest/v1/admin_media_assets?on_conflict=id`,
      headers,
      overlay.mediaAssets.map(mapItemToMediaRow),
      fetchImpl,
      sourceEnv,
    )
  }

  // Upsert publication batches
  if (overlay.publications.length > 0) {
    await upsertRest(
      `${cfg.supabaseUrl}/rest/v1/admin_publication_batches?on_conflict=id`,
      headers,
      overlay.publications.map((b) => ({
        id: b.id,
        cache_version: b.version,
        published_at: b.publishedAt,
        actor_id: b.actorId,
        actor_email: b.actorEmail,
        target_environment: b.targetEnvironment === 'production_dry_run' ? 'staging' : b.targetEnvironment,
        status: b.status,
        entity_counts: b.entityCounts,
        published_ids: b.publishedIds,
        pending_ids: b.pendingIds,
        failed_items: b.failedItems,
        cache_tags_invalidated: b.cacheTagsInvalidated,
        summary: b.summary,
        rollback_ref_id: b.rollbackRefId,
      })),
      fetchImpl,
      sourceEnv,
    )
  }

  // Sync multi-source registry metadata when store is supplied
  if (options.store) {
    const registry: SourceRegistryItem[] = buildSourceRegistry(options.store, overlay)
    await upsertRest(
      `${cfg.supabaseUrl}/rest/v1/admin_source_registry?on_conflict=id`,
      headers,
      registry.map((s) => ({
        id: s.id,
        name: s.name,
        reference_url: s.referenceUrl,
        collection_type: s.collectionType,
        authorization_status: s.authorizationStatus,
        auto_collect_enabled: s.autoCollectEnabled,
        robots_allowed: s.robotsAllowed,
        accessible_categories: s.accessibleCategories,
        authority_weight: s.authorityWeight,
        freshness_status: s.freshnessStatus,
        last_collected_at: s.lastCollectedAt,
        last_success_at: s.lastSuccessAt,
        last_http_status: s.lastHttpStatus,
        records_count: s.recordsCount,
        errors_count: s.errorsCount,
        note: s.note,
        updated_at: now,
      })),
      fetchImpl,
      sourceEnv,
    )
  }

  // Update public snapshot projection ONLY containing published items (never drafts!)
  const publicSnapshot = buildPublishedPublicSnapshot(overlay, options.store ?? null)
  await upsertRest(
    `${cfg.supabaseUrl}/rest/v1/public_published_snapshot?on_conflict=id`,
    headers,
    {
      id: 'default',
      cache_version: publicSnapshot.cacheVersion,
      cache_tags: publicSnapshot.cacheTags,
      snapshot: publicSnapshot,
      updated_at: now,
    },
    fetchImpl,
    sourceEnv,
  )
}

export async function loadPublishedPublicSnapshotAsync(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  fetchImpl: StagingFetchLike = (u, i) => fetch(u, i),
): Promise<PublishedPublicSnapshot> {
  if (!isStagingEditorialMode(sourceEnv)) {
    const overlay = loadEditorialOverlay(sourceEnv)
    return buildPublishedPublicSnapshot(overlay)
  }

  const cfg = assertVerifiedStagingConfig(sourceEnv)
  // Read strictly from `public_published_snapshot` using publishable key (never drafts!).
  const rows = await fetchRestJson<Array<Record<string, unknown>>>(
    `${cfg.supabaseUrl}/rest/v1/public_published_snapshot?id=eq.default&select=cache_version,cache_tags,snapshot,updated_at`,
    {
      apikey: cfg.publishableKey!,
      Authorization: `Bearer ${cfg.publishableKey!}`,
      accept: 'application/json',
    },
    fetchImpl,
    sourceEnv,
  )
  const row = rows[0]
  if (row && row.snapshot && typeof row.snapshot === 'object') {
    const snap = row.snapshot as PublishedPublicSnapshot
    return {
      ...snap,
      ok: true,
      cacheVersion: typeof row.cache_version === 'number' ? row.cache_version : snap.cacheVersion ?? 1,
      cacheTags:
        row.cache_tags && typeof row.cache_tags === 'object'
          ? (row.cache_tags as PublishedPublicSnapshot['cacheTags'])
          : snap.cacheTags,
      updatedAt: typeof row.updated_at === 'string' ? row.updated_at : snap.updatedAt,
    }
  }
  return buildPublishedPublicSnapshot(createEmptyEditorialOverlay())
}
