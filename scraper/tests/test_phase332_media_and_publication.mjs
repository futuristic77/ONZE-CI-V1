import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  MediaValidationError,
  buildStorageObjectPath,
  resolveSafeLocalMediaPath,
  sanitizeStrictSvg,
  validateAndSanitizeMediaUpload,
} from '../../src/lib/server/media-security.ts'
import {
  buildSourceRegistry,
  createEmptyEditorialOverlay,
  loadEditorialOverlay,
  saveEditorialOverlay,
} from '../../src/lib/server/editorial-store.ts'
import {
  attachMediaToOverlay,
  buildPublishedPublicSnapshot,
  isStandingMathValid,
} from '../../src/lib/server/publication-engine.ts'
import { executeEditorialAction } from '../../src/lib/server/editorial-actions.ts'
import { createInitialSandboxStore } from '../../src/lib/server/governance/sandbox-repository.ts'
import { handleAdminMediaPost } from '../../src/routes/api.admin.media.ts'
import { handleMediaAssetGet } from '../../src/routes/api.media.$assetId.ts'
import { handlePublishedContentGet } from '../../src/routes/api.published-content.ts'

const ADMIN_ACTOR = {
  id: 'admin-test-1',
  email: 'admin@onze-ci.ci',
  role: 'admin',
  projectRef: 'rolpapzbszmfdhrfqkfy',
}

function makeTempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p332-test-'))
  return {
    dir,
    env: {
      ONZE_EDITORIAL_STORE_PATH: path.join(dir, 'editorial.json'),
      ONZE_MEDIA_STORE_DIR: path.join(dir, 'media'),
    },
  }
}

function makeMinimalPngBytes() {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
  ])
}

test('SVG sanitizer rejects scripts, event handlers, foreignObject, DOCTYPE, and external href', () => {
  const malicious = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><circle r="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject></foreignObject></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
  ]
  for (const payload of malicious) {
    assert.throws(() => sanitizeStrictSvg(payload), MediaValidationError)
  }

  const safeSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8" fill="#0EA652"/></svg>'
  const cleaned = sanitizeStrictSvg(safeSvg)
  assert.ok(cleaned.includes('<circle'))
})

test('Deceptive extension (.png with HTML bytes) and path traversal are blocked', () => {
  assert.throws(
    () =>
      validateAndSanitizeMediaUpload({
        filename: 'logo.png',
        declaredMimeType: 'image/png',
        bytes: Buffer.from('<html><body>fake</body></html>'),
        assetType: 'club_logo',
      }),
    MediaValidationError,
  )

  const pathOk = buildStorageObjectPath({
    visibility: 'draft',
    entityType: 'club',
    entityId: 'asec-mimosas',
    sha256: '0123456789abcdef1234',
    extension: '.png',
  })
  assert.equal(pathOk, 'draft/club/asec-mimosas/0123456789abcdef.png')
  assert.throws(() => resolveSafeLocalMediaPath('/tmp/safe-media', '../../etc/passwd'), MediaValidationError)
})

test('Draft media and entities remain invisible publicly until published', async () => {
  const { dir, env } = makeTempEnv()
  try {
    const store = createInitialSandboxStore()
    // Save a draft club & draft media
    executeEditorialAction({
      payload: {
        action: 'upsert_club',
        canonicalSlug: 'asec-mimosas',
        officialName: 'ASEC Mimosas',
        shortName: 'ASEC',
        primaryColor: '#F4C427',
        secondaryColor: '#141715',
        publicationStatus: 'pending',
      },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    const overlay = loadEditorialOverlay(env)
    const pngBytes = makeMinimalPngBytes()
    const relPath = buildStorageObjectPath({
      visibility: 'draft',
      entityType: 'club',
      entityId: 'asec-mimosas',
      sha256: 'aaaabbbbccccdddd',
      extension: '.png',
    })
    const diskPath = resolveSafeLocalMediaPath(env.ONZE_MEDIA_STORE_DIR, relPath)
    fs.mkdirSync(path.dirname(diskPath), { recursive: true })
    fs.writeFileSync(diskPath, pngBytes)

    attachMediaToOverlay({
      overlay,
      asset: {
        id: 'med-draft-1',
        assetType: 'club_logo',
        entityType: 'club',
        entityId: 'asec-mimosas',
        entityLabel: 'ASEC Mimosas',
        filename: 'asec.png',
        storagePath: relPath,
        url: '/api/media/med-draft-1',
        mimeType: 'image/png',
        sizeBytes: pngBytes.length,
        sha256: 'aaaabbbbccccdddd',
        altText: 'Logo ASEC',
        credit: 'Club',
        visibility: 'draft',
        publicationStatus: 'ready_to_publish',
        cropHint: null,
        version: 1,
        replacesAssetId: null,
        archived: false,
        uploadedBy: 'admin@onze-ci.ci',
        uploadedAt: new Date().toISOString(),
      },
      actor: ADMIN_ACTOR,
    })
    saveEditorialOverlay(overlay, env)

    const pubBefore = buildPublishedPublicSnapshot(loadEditorialOverlay(env))
    assert.equal(pubBefore.clubs.length, 0)
    assert.equal(Object.keys(pubBefore.mediaByEntity).length, 0)

    const draftMediaRes = await handleMediaAssetGet(new Request('http://localhost/api/media/med-draft-1'), 'med-draft-1', env)
    assert.equal(draftMediaRes.status, 403)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Unauthorized requests cannot upload media', async () => {
  const { dir, env } = makeTempEnv()
  try {
    const req = new Request('http://localhost/api/admin/media', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    })
    const res = await handleAdminMediaPost(req, env)
    assert.ok(res.status === 401 || res.status === 403 || res.status === 503)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Standings math validation, match score publication, global cache invalidation, and rollback work cleanly', async () => {
  const { dir, env } = makeTempEnv()
  try {
    const store = createInitialSandboxStore()
    store.clubs = [
      {
        canonicalSlug: 'asec-mimosas',
        officialName: 'ASEC Mimosas',
        shortName: 'ASEC',
        city: 'Abidjan',
        stadium: 'Félix Houphouët-Boigny',
        primaryColor: '#F4C427',
        secondaryColor: '#141715',
        description: '',
      },
      {
        canonicalSlug: 'afad-plateau',
        officialName: 'AFAD Plateau',
        shortName: 'AFAD',
        city: 'Abidjan',
        stadium: 'Robert Champroux',
        primaryColor: '#143D8D',
        secondaryColor: '#FFFFFF',
        description: '',
      },
    ]

    assert.equal(isStandingMathValid({ played: 10, won: 5, drawn: 2, lost: 3, points: 17 }), true)
    assert.equal(isStandingMathValid({ played: 10, won: 5, drawn: 2, lost: 2, points: 17 }), false)
    assert.equal(isStandingMathValid({ played: 10, won: 5, drawn: 2, lost: 3, points: 18 }), false)

    // Invalid standing must be rejected
    assert.throws(() => {
      executeEditorialAction({
        payload: {
          action: 'upsert_standing',
          clubSlug: 'asec-mimosas',
          rank: 1,
          played: 10,
          won: 5,
          drawn: 2,
          lost: 3,
          goalsFor: 12,
          goalsAgainst: 7,
          points: 99,
        },
        actor: ADMIN_ACTOR,
        store,
        environmentMode: 'local_sandbox_non_destructive',
        sourceEnv: env,
      })
    })

    // Add valid club, player, match, and standing ready to publish
    executeEditorialAction({
      payload: {
        action: 'upsert_club',
        canonicalSlug: 'asec-mimosas',
        officialName: 'ASEC Mimosas',
        shortName: 'ASEC',
        primaryColor: '#F4C427',
        secondaryColor: '#141715',
        publicationStatus: 'ready_to_publish',
      },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    executeEditorialAction({
      payload: {
        action: 'upsert_player',
        fullName: 'Test Player Verified',
        clubSlug: 'asec-mimosas',
        positionGroup: 'Attaquants',
        shirtNumber: 9,
        publicationStatus: 'ready_to_publish',
      },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    executeEditorialAction({
      payload: {
        action: 'upsert_match',
        id: 'asec-afad-j12',
        matchday: 12,
        homeSlug: 'asec-mimosas',
        awaySlug: 'afad-plateau',
        homeScore: 2,
        awayScore: 1,
        status: 'finished',
        publicationStatus: 'ready_to_publish',
      },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    executeEditorialAction({
      payload: {
        action: 'upsert_standing',
        clubSlug: 'asec-mimosas',
        rank: 1,
        played: 10,
        won: 6,
        drawn: 2,
        lost: 2,
        goalsFor: 15,
        goalsAgainst: 6,
        points: 20,
        publicationStatus: 'ready_to_publish',
      },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    // Without explicit confirmation, publication must fail closed
    assert.throws(() => {
      executeEditorialAction({
        payload: { action: 'publish_to_onze_ci', confirmed: false },
        actor: ADMIN_ACTOR,
        store,
        environmentMode: 'local_sandbox_non_destructive',
        sourceEnv: env,
      })
    })

    const pubRes = executeEditorialAction({
      payload: { action: 'publish_to_onze_ci', confirmed: true, justification: 'Test publication' },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })
    assert.equal(pubRes.extra?.publicationBatch?.status, 'published')
    assert.equal(pubRes.extra?.publicationSimulation?.productionWriteBlocked, true)

    const apiRes = await handlePublishedContentGet(new Request('http://localhost/api/published-content'), env)
    assert.equal(apiRes.status, 200)
    const etag = apiRes.headers.get('etag')
    assert.ok(etag)
    const snap = await apiRes.json()
    assert.equal(snap.clubs.length, 1)
    assert.equal(snap.players.length, 1)
    assert.equal(snap.matches.length, 1)
    assert.equal(snap.matches[0].homeScore, 2)
    assert.equal(snap.standings.length, 1)

    // Conditional ETag check returns 304
    const res304 = await handlePublishedContentGet(
      new Request('http://localhost/api/published-content', { headers: { 'if-none-match': etag } }),
      env,
    )
    assert.equal(res304.status, 304)

    // Rollback hides batch items again and bumps cache version
    const batchId = pubRes.extra?.publicationBatch?.id
    executeEditorialAction({
      payload: { action: 'rollback_publication', batchId, justification: 'Test rollback' },
      actor: ADMIN_ACTOR,
      store,
      environmentMode: 'local_sandbox_non_destructive',
      sourceEnv: env,
    })

    const afterRollback = buildPublishedPublicSnapshot(loadEditorialOverlay(env))
    assert.equal(afterRollback.clubs.length, 0)
    assert.equal(afterRollback.matches.length, 0)
    assert.ok(afterRollback.cacheVersion > snap.cacheVersion)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('Hard safety locks and multi-source registry remain enforced', () => {
  const overlay = createEmptyEditorialOverlay()
  assert.equal(overlay.settings.liveMatchEnabled, false)
  assert.equal(overlay.settings.autoPublishEnabled, false)
  assert.equal(overlay.settings.sofascoreAutoCollectEnabled, false)
  assert.equal(overlay.settings.svgSanitizationStrict, true)

  const registry = buildSourceRegistry(createInitialSandboxStore(), overlay)
  const gsa = registry.find((s) => s.id === 'gsa')
  const sofa = registry.find((s) => s.id === 'sofascore')
  const apiFootball = registry.find((s) => s.id === 'api_football')
  assert.ok(gsa)
  assert.equal(gsa.authorizationStatus, 'authorized_robots')
  assert.ok(sofa)
  assert.equal(sofa.collectionType, 'manual_reference')
  assert.equal(sofa.autoCollectEnabled, false)
  assert.ok(apiFootball)
  assert.equal(apiFootball.authorizationStatus, 'excluded')
})
