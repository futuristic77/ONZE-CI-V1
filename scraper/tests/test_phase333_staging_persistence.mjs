import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildPublishedPublicSnapshot,
} from '../../src/lib/server/publication-engine.ts'
import { createEmptyEditorialOverlay } from '../../src/lib/server/editorial-store.ts'
import {
  isStagingEditorialMode,
  loadEditorialOverlayAsync,
  loadPublishedPublicSnapshotAsync,
  saveEditorialOverlayAsync,
  uploadMediaObjectToStagingStorage,
} from '../../src/lib/server/staging-editorial-adapter.ts'

const STAGING_ENV = {
  ONZE_ADMIN_STORAGE_MODE: 'staging',
  STAGING_PG_DSN:
    'postgresql://postgres.rolpapzbszmfdhrfqkfy:testpass@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=verify-full',
  STAGING_SUPABASE_URL: 'https://rolpapzbszmfdhrfqkfy.supabase.co',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging_test_12345',
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_staging_test_67890',
}

const ADMIN_ACTOR = {
  id: 'admin-uuid-1',
  email: 'admin@onze-ci.ci',
  role: 'admin',
  projectRef: 'rolpapzbszmfdhrfqkfy',
}

test('isStagingEditorialMode enforces STAGING rolpapzbszmfdhrfqkfy and rejects Production nbstkcvovldxjqddvrvn', () => {
  assert.equal(isStagingEditorialMode(STAGING_ENV), true)
  assert.equal(
    isStagingEditorialMode({
      ONZE_ADMIN_STORAGE_MODE: 'staging',
      STAGING_SUPABASE_URL: 'https://nbstkcvovldxjqddvrvn.supabase.co',
      STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_prod',
      STAGING_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_prod',
    }),
    false,
  )
  assert.equal(isStagingEditorialMode({ ...STAGING_ENV, ONZE_ADMIN_STORAGE_MODE: 'sandbox' }), false)
})

test('uploadMediaObjectToStagingStorage rejects Production targets and uploads strictly to STAGING bucket', async () => {
  await assert.rejects(
    uploadMediaObjectToStagingStorage(
      {
        bucketName: 'onze-ci-media',
        storagePath: 'draft/club/asec-mimosas/abc.png',
        bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
        mimeType: 'image/png',
      },
      {
        ...STAGING_ENV,
        STAGING_SUPABASE_URL: 'https://nbstkcvovldxjqddvrvn.supabase.co',
      },
    ),
  )

  const calls = []
  await uploadMediaObjectToStagingStorage(
    {
      bucketName: 'onze-ci-media',
      storagePath: 'draft/club/asec-mimosas/abc.png',
      bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      mimeType: 'image/png',
    },
    STAGING_ENV,
    async (url, init) => {
      calls.push({ url, method: init?.method, headers: init?.headers })
      return new Response('{}', { status: 200 })
    },
  )

  assert.equal(calls.length, 1)
  assert.ok(calls[0].url.startsWith('https://rolpapzbszmfdhrfqkfy.supabase.co/storage/v1/object/onze-ci-media/draft/club/asec-mimosas/abc.png'))
  assert.equal(calls[0].method, 'POST')
})

test('saveEditorialOverlayAsync persists drafts in admin tables, keeps public snapshot clean, promotes published paths, and uses publishableKey for public reads', async () => {
  const db = {
    state: null,
    settings: null,
    media: [],
    batches: [],
    publicSnap: null,
    storageOps: [],
  }

  const fakeFetch = async (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    const headers = new Headers(init?.headers)

    if (url.includes('/storage/v1/object/copy') && method === 'POST') {
      const body = JSON.parse(String(init.body))
      db.storageOps.push({ op: 'copy', ...body })
      return new Response(JSON.stringify({ Key: body.destinationKey }), { status: 200 })
    }
    if (url.includes('/storage/v1/object/onze-ci-media/') && method === 'DELETE') {
      db.storageOps.push({ op: 'delete', url })
      return new Response('{}', { status: 200 })
    }

    if (url.includes('/rest/v1/admin_editorial_state')) {
      if (method === 'GET') return new Response(JSON.stringify(db.state ? [db.state] : []), { status: 200 })
      db.state = JSON.parse(String(init.body))
      return new Response('', { status: 201 })
    }
    if (url.includes('/rest/v1/admin_editorial_settings')) {
      if (method === 'GET') return new Response(JSON.stringify(db.settings ? [db.settings] : []), { status: 200 })
      db.settings = JSON.parse(String(init.body))
      return new Response('', { status: 201 })
    }
    if (url.includes('/rest/v1/admin_media_assets')) {
      if (method === 'GET') return new Response(JSON.stringify(db.media), { status: 200 })
      db.media = JSON.parse(String(init.body))
      return new Response('', { status: 201 })
    }
    if (url.includes('/rest/v1/admin_publication_batches')) {
      if (method === 'GET') return new Response(JSON.stringify(db.batches), { status: 200 })
      db.batches = JSON.parse(String(init.body))
      return new Response('', { status: 201 })
    }
    if (url.includes('/rest/v1/public_published_snapshot')) {
      if (method === 'GET') {
        assert.equal(headers.get('apikey'), STAGING_ENV.STAGING_SUPABASE_PUBLISHABLE_KEY)
        return new Response(JSON.stringify(db.publicSnap ? [db.publicSnap] : []), { status: 200 })
      }
      db.publicSnap = JSON.parse(String(init.body))
      return new Response('', { status: 201 })
    }
    return new Response('[]', { status: 200 })
  }

  // 1. Save a draft media asset and draft club
  const overlay = createEmptyEditorialOverlay('2026-2027')
  overlay.clubs.push({
    canonicalSlug: 'asec-mimosas',
    officialName: 'ASEC Mimosas Test',
    shortName: 'ASEC',
    city: 'Abidjan',
    stadium: 'FHB',
    primaryColor: '#F4C427',
    secondaryColor: '#141715',
    description: '',
    logoUrl: null,
    logoVersion: 1,
    coverUrl: null,
    isActive: true,
    isCustom: false,
    publicationStatus: 'ready_to_publish',
    updatedAt: new Date().toISOString(),
    updatedBy: 'admin@onze-ci.ci',
  })
  overlay.mediaAssets.push({
    id: 'med-t1',
    entityType: 'club',
    entityId: 'asec-mimosas',
    entityLabel: 'ASEC Mimosas',
    assetType: 'club_logo',
    filename: 'logo.png',
    mimeType: 'image/png',
    sizeBytes: 120,
    storagePath: 'draft/club/asec-mimosas/hash1234.png',
    bucketName: 'onze-ci-media',
    url: '/api/media/med-t1?v=1',
    version: 1,
    visibility: 'draft',
    publicationStatus: 'ready_to_publish',
    cropHint: null,
    altText: 'Logo ASEC',
    credit: 'Admin',
    sha256: 'hash1234567890abcdef',
    uploadedBy: 'admin@onze-ci.ci',
    uploadedAt: new Date().toISOString(),
    replacesAssetId: null,
    archived: false,
  })

  await saveEditorialOverlayAsync(overlay, {
    actor: ADMIN_ACTOR,
    sourceEnv: STAGING_ENV,
    fetchImpl: fakeFetch,
  })

  // Draft must stay in admin tables and NOT leak into public_published_snapshot
  const loadedDraft = await loadEditorialOverlayAsync(STAGING_ENV, fakeFetch)
  assert.equal(loadedDraft.clubs.length, 1)
  assert.equal(loadedDraft.mediaAssets.length, 1)
  assert.equal(loadedDraft.mediaAssets[0].storagePath, 'draft/club/asec-mimosas/hash1234.png')

  const publicBeforePublish = await loadPublishedPublicSnapshotAsync(STAGING_ENV, fakeFetch)
  assert.equal(publicBeforePublish.clubs.length, 0)
  assert.equal(Object.keys(publicBeforePublish.mediaByEntity).length, 0)

  // 2. Publish club and media -> must copy storage object to public/ prefix and update public_published_snapshot
  overlay.clubs[0].publicationStatus = 'published'
  overlay.clubs[0].logoUrl = '/api/media/med-t1?v=1'
  overlay.mediaAssets[0].publicationStatus = 'published'
  overlay.mediaAssets[0].visibility = 'public'
  overlay.cacheVersion = 2

  await saveEditorialOverlayAsync(overlay, {
    actor: ADMIN_ACTOR,
    sourceEnv: STAGING_ENV,
    fetchImpl: fakeFetch,
  })

  assert.equal(overlay.mediaAssets[0].storagePath, 'public/club/asec-mimosas/hash1234.png')
  assert.ok(db.storageOps.some((o) => o.op === 'copy' && o.destinationKey === 'public/club/asec-mimosas/hash1234.png'))

  const publicAfterPublish = await loadPublishedPublicSnapshotAsync(STAGING_ENV, fakeFetch)
  assert.equal(publicAfterPublish.cacheVersion, 2)
  assert.equal(publicAfterPublish.clubs.length, 1)
  assert.equal(publicAfterPublish.mediaByEntity['club_logo:asec-mimosas']?.url, '/api/media/med-t1?v=1')

  // 3. Archive media -> must demote back to draft/ and clear stale /api/media/ URL from club
  overlay.mediaAssets[0].archived = true
  overlay.mediaAssets[0].visibility = 'draft'
  overlay.mediaAssets[0].publicationStatus = 'rejected'
  await saveEditorialOverlayAsync(overlay, {
    actor: ADMIN_ACTOR,
    sourceEnv: STAGING_ENV,
    fetchImpl: fakeFetch,
  })

  assert.equal(overlay.mediaAssets[0].storagePath, 'draft/club/asec-mimosas/hash1234.png')
  assert.ok(db.storageOps.some((o) => o.op === 'delete' && o.url.includes('public/club/asec-mimosas/hash1234.png')))

  const snapAfterArchive = buildPublishedPublicSnapshot(overlay)
  assert.equal(Object.keys(snapAfterArchive.mediaByEntity).length, 0)
  assert.equal(snapAfterArchive.clubs[0].logoUrl, null)
})
