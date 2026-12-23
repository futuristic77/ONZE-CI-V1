import assert from 'node:assert/strict'
import test from 'node:test'

import {
  EXPECTED_STAGING_PROJECT_REF,
  FORBIDDEN_PRODUCTION_PROJECT_REF,
  authenticateSupabaseAdminRequest,
  precheckBearerJwtForStaging,
} from '../../src/lib/server/admin-auth.ts'
import { GovernanceError } from '../../src/lib/server/governance/repository.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import {
  STAGING_ADMIN_STORAGE_KEY,
  resolveStagingAdminBrowserConfig,
} from '../../src/lib/supabase/staging-admin-client.ts'

const STAGING_URL = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
const PROD_URL = `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`

const VALID_STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: STAGING_URL,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-example',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging-publishable-example',
}

const ADMIN_ACTOR = {
  id: 'usr-admin-320',
  email: 'admin320@onze-ci.ci',
  role: 'admin',
}

function makeJwt(payload) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig_mock`
}

test('resolveStagingAdminBrowserConfig enforces strict STAGING isolation and rejects Production or privileged keys', () => {
  // 1. Missing vars -> fail closed, even when public NEXT_PUBLIC_SUPABASE_* vars are present (no fallback!).
  const missing = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_SUPABASE_URL: PROD_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_public_only',
  })
  assert.equal(missing.ok, false)
  assert.deepEqual(missing.missing, [
    'NEXT_PUBLIC_STAGING_SUPABASE_URL',
    'NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY',
  ])

  // 2. Invalid URL.
  const badUrl = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: 'not-a-url',
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging',
  })
  assert.equal(badUrl.ok, false)

  // 3. Non-HTTPS URL.
  const httpUrl = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: `http://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging',
  })
  assert.equal(httpUrl.ok, false)

  // 4. Unexpected third-party project ref.
  const wrongRef = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: 'https://zzzzzzzzzzzzzzzz.supabase.co',
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging',
  })
  assert.equal(wrongRef.ok, false)
  assert.equal(wrongRef.productionViolation, false)

  // 5. Production project ref placed in STAGING var -> productionViolation = true.
  const prodRef = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: PROD_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging',
  })
  assert.equal(prodRef.ok, false)
  assert.equal(prodRef.productionViolation, true)

  // 6. URL matching public client var -> anti-collision refusal.
  const urlCollision = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging',
    NEXT_PUBLIC_SUPABASE_URL: STAGING_URL,
  })
  assert.equal(urlCollision.ok, false)
  assert.equal(urlCollision.productionViolation, true)

  // 7. Key matching public client var -> anti-collision refusal.
  const keyCollision = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'same-key',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'same-key',
  })
  assert.equal(keyCollision.ok, false)
  assert.equal(keyCollision.productionViolation, true)

  // 8. sb_secret_* key forbidden in browser.
  const secretPrefix = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_never_expose_in_browser',
  })
  assert.equal(secretPrefix.ok, false)

  // 9. service_role JWT forbidden in browser.
  const serviceJwt = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: makeJwt({
      role: 'service_role',
      ref: EXPECTED_STAGING_PROJECT_REF,
    }),
  })
  assert.equal(serviceJwt.ok, false)

  // 10. Wrong-ref JWT in publishable key -> refused.
  const wrongJwtRef = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: makeJwt({
      role: 'anon',
      ref: FORBIDDEN_PRODUCTION_PROJECT_REF,
    }),
  })
  assert.equal(wrongJwtRef.ok, false)
  assert.equal(wrongJwtRef.productionViolation, true)

  // 11. Valid isolated STAGING config -> ok.
  const valid = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: `${STAGING_URL}/`,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: makeJwt({
      role: 'anon',
      ref: EXPECTED_STAGING_PROJECT_REF,
    }),
    NEXT_PUBLIC_SUPABASE_URL: PROD_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_prod_separate',
  })
  assert.equal(valid.ok, true)
  assert.equal(valid.url, STAGING_URL)
  assert.equal(valid.projectRef, EXPECTED_STAGING_PROJECT_REF)
  assert.equal(valid.productionViolation, false)

  // 12. Dedicated admin storageKey distinct from default Supabase `sb-*-auth-token`.
  assert.equal(STAGING_ADMIN_STORAGE_KEY, 'onze-ci-admin-staging-auth')
  assert.equal(STAGING_ADMIN_STORAGE_KEY.includes('auth-token'), false)
})

test('precheckBearerJwtForStaging and authenticateSupabaseAdminRequest enforce issuer, ref, expiry, role, and app_metadata', async () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600
  const pastExp = Math.floor(Date.now() / 1000) - 60

  // 1. Malformed JWT -> 401.
  const malformed = precheckBearerJwtForStaging('not-a-jwt', STAGING_URL)
  assert.equal(malformed?.status, 401)
  assert.equal(malformed?.code, 'MALFORMED_JWT')

  // 2. Expired JWT -> 401.
  const expired = precheckBearerJwtForStaging(
    makeJwt({ iss: `${STAGING_URL}/auth/v1`, ref: EXPECTED_STAGING_PROJECT_REF, role: 'authenticated', exp: pastExp }),
    STAGING_URL,
  )
  assert.equal(expired?.status, 401)
  assert.equal(expired?.code, 'JWT_EXPIRED')

  // 3. Production issuer -> 403.
  const prodIss = precheckBearerJwtForStaging(
    makeJwt({ iss: `${PROD_URL}/auth/v1`, role: 'authenticated', exp: futureExp }),
    STAGING_URL,
  )
  assert.equal(prodIss?.status, 403)
  assert.equal(prodIss?.code, 'PRODUCTION_JWT_REFUSED')

  // 4. Production ref -> 403.
  const prodRef = precheckBearerJwtForStaging(
    makeJwt({ iss: `${STAGING_URL}/auth/v1`, ref: FORBIDDEN_PRODUCTION_PROJECT_REF, role: 'authenticated', exp: futureExp }),
    STAGING_URL,
  )
  assert.equal(prodRef?.status, 403)
  assert.equal(prodRef?.code, 'PRODUCTION_JWT_REFUSED')

  // 5. Wrong issuer -> 403.
  const wrongIss = precheckBearerJwtForStaging(
    makeJwt({ iss: 'https://otherproject123.supabase.co/auth/v1', role: 'authenticated', exp: futureExp }),
    STAGING_URL,
  )
  assert.equal(wrongIss?.status, 403)
  assert.equal(wrongIss?.code, 'JWT_ISSUER_MISMATCH')

  // 6. Missing issuer -> 403.
  const missingIss = precheckBearerJwtForStaging(
    makeJwt({ role: 'authenticated', exp: futureExp }),
    STAGING_URL,
  )
  assert.equal(missingIss?.status, 403)
  assert.equal(missingIss?.code, 'JWT_ISSUER_MISSING')

  // 7. service_role token rejected -> 403.
  const svcToken = precheckBearerJwtForStaging(
    makeJwt({ iss: `${STAGING_URL}/auth/v1`, role: 'service_role', exp: futureExp }),
    STAGING_URL,
  )
  assert.equal(svcToken?.status, 403)
  assert.equal(svcToken?.code, 'SERVICE_ROLE_TOKEN_FORBIDDEN')

  // 8. End-to-end authenticateSupabaseAdminRequest with mocked /auth/v1/user.
  const validToken = makeJwt({
    iss: `${STAGING_URL}/auth/v1`,
    ref: EXPECTED_STAGING_PROJECT_REF,
    role: 'authenticated',
    exp: futureExp,
  })
  const originalFetch = globalThis.fetch
  let currentUserPayload = null
  let fetchCalls = 0
  globalThis.fetch = async (input) => {
    fetchCalls += 1
    assert.equal(String(input), `${STAGING_URL}/auth/v1/user`)
    return new Response(JSON.stringify(currentUserPayload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }

  try {
    // 8a. Invalid issuer must short-circuit BEFORE calling /auth/v1/user.
    const badIssRes = await authenticateSupabaseAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${makeJwt({ iss: `${PROD_URL}/auth/v1`, exp: futureExp })}` },
      }),
      VALID_STAGING_ENV,
    )
    assert.equal(badIssRes.status, 403)
    assert.equal(fetchCalls, 0)

    // 8b. user_metadata.role = admin without app_metadata -> 403.
    currentUserPayload = {
      id: 'usr-spoof',
      email: 'spoof@onze-ci.ci',
      app_metadata: { role: 'reader' },
      user_metadata: { role: 'admin' },
    }
    const spoofRes = await authenticateSupabaseAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${validToken}` },
      }),
      VALID_STAGING_ENV,
    )
    assert.equal(spoofRes.status, 403)
    assert.equal(spoofRes.code, 'ADMIN_ROLE_REQUIRED')

    // 8c. Non-admin -> 403.
    currentUserPayload = { id: 'usr-reader', email: 'reader@onze-ci.ci', app_metadata: {} }
    const readerRes = await authenticateSupabaseAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${validToken}` },
      }),
      VALID_STAGING_ENV,
    )
    assert.equal(readerRes.status, 403)

    // 8d. Valid app_metadata admin -> 200.
    currentUserPayload = {
      id: 'usr-admin',
      email: 'admin@onze-ci.ci',
      app_metadata: { role: 'admin' },
    }
    const okRes = await authenticateSupabaseAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${validToken}` },
      }),
      VALID_STAGING_ENV,
    )
    assert.equal(okRes.ok, true)
    assert.equal(okRes.status, 200)
    assert.equal(okRes.actor?.id, 'usr-admin')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('StagingSupabaseGovernanceRepository routes writes through atomic RPCs when enabled, preserves J2/J5 locks, and never falls back on failure', async () => {
  const calls = []
  let forcedStatus = null

  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(url)
    const resource = parsed.pathname.replace('/rest/v1/', '')
    const body = init.body ? JSON.parse(String(init.body)) : null
    calls.push({ resource, method: init.method ?? 'GET', body })

    if (forcedStatus) {
      return new Response(JSON.stringify({ message: `forced-${forcedStatus}` }), { status: forcedStatus })
    }

    if (resource === 'rpc/admin_rpc_upsert_club_alias') {
      return new Response(
        JSON.stringify({
          ok: true,
          alias: {
            id: '22222222-2222-4222-8222-222222222222',
            canonical_slug: body.p_payload.canonical_slug,
            raw_alias: body.p_payload.raw_alias,
            normalized_alias: body.p_payload.normalized_alias,
            provenance: body.p_payload.provenance,
            source_sample: body.p_payload.source_sample ?? null,
            validation_status: body.p_payload.validation_status,
            confidence: body.p_payload.confidence,
            decided_by: body.p_payload.decided_by,
            decided_at: body.p_payload.decided_at,
            deactivated_at: null,
            deactivation_reason: null,
            created_at: '2026-12-19T14:00:00Z',
          },
        }),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(VALID_STAGING_ENV, {
    fetchImpl: mockFetch,
    useAtomicRpcs: true,
  })
  assert.equal(repo.useAtomicRpcs, true)

  const sampleAlias = {
    id: '22222222-2222-4222-8222-222222222222',
    canonicalSlug: 'sol-fc',
    rawAlias: "Stars Olympic Football Club d'Abobo",
    normalizedAlias: 'stars olympic football club dabobo',
    provenance: 'afad',
    sourceSample: 'J5',
    validationStatus: 'proposed',
    confidence: 0.96,
    decidedBy: null,
    decidedAt: null,
    deactivatedAt: null,
    deactivationReason: null,
    createdAt: '2026-12-19T14:00:00Z',
  }

  const sampleHistory = {
    aliasId: sampleAlias.id,
    action: 'proposed',
    canonicalSlug: 'sol-fc',
    normalizedAlias: sampleAlias.normalizedAlias,
    previousState: null,
    newState: null,
    actor: ADMIN_ACTOR,
    reason: 'Proposition source AFAD',
  }

  const sampleAudit = {
    action: 'add_alias',
    targetType: 'club_alias',
    targetId: sampleAlias.id,
    beforeState: null,
    afterState: { rawAlias: sampleAlias.rawAlias },
    justification: 'Proposition source AFAD',
  }

  // 1. insertAlias -> rpc/admin_rpc_upsert_club_alias (mode=insert).
  const inserted = await repo.insertAlias(sampleAlias, sampleHistory, ADMIN_ACTOR, sampleAudit)
  assert.equal(inserted.normalizedAlias, 'stars olympic football club dabobo')
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_upsert_club_alias')
  assert.equal(calls.at(-1).body.p_payload.mode, 'insert')

  // 2. updateAlias with related anomalies -> rpc/admin_rpc_upsert_club_alias (mode=update).
  await repo.updateAlias(
    { ...sampleAlias, validationStatus: 'approved', decidedBy: ADMIN_ACTOR.email, decidedAt: '2026-12-19T14:10:00Z' },
    { ...sampleHistory, action: 'approved' },
    ADMIN_ACTOR,
    { ...sampleAudit, action: 'validate_alias' },
    [
      {
        proposalId: '33333333-3333-4333-8333-333333333333',
        season: '2026-2027',
        entityType: 'club_alias',
        anomalyType: 'probable_alias',
        dedupeKey: null,
        source: 'afad',
        title: 'Alias SOL FC',
        description: 'Correspondance probable',
        confidence: 0.96,
        evidence: [],
        suggestedAction: {},
        proposalStatus: 'accepted',
        editorialValidated: false,
        requiresHumanValidation: true,
        reviewedBy: ADMIN_ACTOR.email,
        reviewedAt: '2026-12-19T14:10:00Z',
        reviewReason: 'Validation humaine',
        detectedAt: '2026-12-19T13:00:00Z',
      },
    ],
  )
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_upsert_club_alias')
  assert.equal(calls.at(-1).body.p_payload.mode, 'update')
  assert.equal(calls.at(-1).body.p_payload.related_anomalies.length, 1)

  // 3. deleteDraftAlias -> rpc/admin_rpc_delete_draft_alias.
  await repo.deleteDraftAlias(sampleAlias.id, sampleHistory, ADMIN_ACTOR, sampleAudit)
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_delete_draft_alias')

  // 4. upsertAnomalies -> rpc/admin_rpc_upsert_anomalies.
  await repo.upsertAnomalies(
    [
      {
        proposalId: '44444444-4444-4444-8444-444444444444',
        season: '2026-2027',
        entityType: 'match',
        anomalyType: 'score_divergence',
        dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
        source: '10namic',
        title: 'Score divergent',
        description: 'Divergence test',
        confidence: 0.85,
        evidence: [],
        suggestedAction: {},
        proposalStatus: 'pending_review',
        editorialValidated: false,
        requiresHumanValidation: true,
        reviewedBy: null,
        reviewedAt: null,
        reviewReason: null,
        detectedAt: '2026-12-19T14:15:00Z',
      },
    ],
    ADMIN_ACTOR,
    sampleAudit,
  )
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_upsert_anomalies')

  // 5. updateAnomalyReview with approve_alias -> rpc/admin_rpc_review_anomaly.
  await repo.updateAnomalyReview(
    {
      proposalId: '33333333-3333-4333-8333-333333333333',
      season: '2026-2027',
      entityType: 'club_alias',
      anomalyType: 'probable_alias',
      dedupeKey: null,
      source: 'afad',
      title: 'Alias probable',
      description: 'Test',
      confidence: 0.96,
      evidence: [],
      suggestedAction: {},
      proposalStatus: 'accepted',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: ADMIN_ACTOR.email,
      reviewedAt: '2026-12-19T14:20:00Z',
      reviewReason: 'Confirmé par source officielle',
      detectedAt: '2026-12-19T13:00:00Z',
    },
    ADMIN_ACTOR,
    { ...sampleAudit, action: 'anomaly_accepted' },
    { alias: sampleAlias, history: sampleHistory },
  )
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_review_anomaly')
  assert.equal(calls.at(-1).body.p_payload.approve_alias.alias_id, sampleAlias.id)

  // 6. J2 & J5 protected match invariants MUST fail 403 locally with zero HTTP calls.
  const callsBeforeLocks = calls.length
  await assert.rejects(
    () =>
      repo.recordMatchArbitration(
        {},
        {
          decisionId: 'dec-j2-forbidden',
          season: '2026-2027',
          entityType: 'match',
          dedupeKey: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
          targetSources: ['asec'],
          actionType: 'correct_score',
          expectedRawValues: {},
          retainedValues: { home_score: 2, away_score: 0 },
          setValidated: true,
          justification: 'Tentative interdite sur J2',
          evidenceUrls: [],
          provenanceNotes: {},
          decidedBy: ADMIN_ACTOR.email,
          decidedAt: '2026-12-19T14:25:00Z',
        },
        ADMIN_ACTOR,
        sampleAudit,
      ),
    (err) => err instanceof GovernanceError && err.statusCode === 403,
  )
  await assert.rejects(
    () =>
      repo.recordMatchArbitration(
        {},
        {
          decisionId: 'dec-j5-forbidden',
          season: '2026-2027',
          entityType: 'match',
          dedupeKey: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
          targetSources: ['10namic'],
          actionType: 'accept_source',
          expectedRawValues: {},
          retainedValues: { home_score: 1, away_score: 1 },
          setValidated: true,
          justification: 'Tentative interdite sur J5',
          evidenceUrls: [],
          provenanceNotes: {},
          decidedBy: ADMIN_ACTOR.email,
          decidedAt: '2026-12-19T14:25:00Z',
        },
        ADMIN_ACTOR,
        sampleAudit,
      ),
    (err) => err instanceof GovernanceError && err.statusCode === 403,
  )
  assert.equal(calls.length, callsBeforeLocks)

  // 7. Non-protected J8 arbitration -> rpc/admin_rpc_record_match_arbitration.
  await repo.recordMatchArbitration(
    {},
    {
      decisionId: 'dec-j8-ok',
      season: '2026-2027',
      entityType: 'match',
      dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
      targetSources: ['10namic'],
      actionType: 'correct_score',
      expectedRawValues: {},
      retainedValues: { home_score: 1, away_score: 1 },
      setValidated: true,
      justification: 'Arbitrage officiel confirmé J8',
      evidenceUrls: [],
      provenanceNotes: {},
      decidedBy: ADMIN_ACTOR.email,
      decidedAt: '2026-12-19T14:30:00Z',
    },
    ADMIN_ACTOR,
    sampleAudit,
  )
  assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_record_match_arbitration')

  // 8. RPC failure (409, 403, 503) propagates cleanly with a SINGLE call (no fallback to PostgREST/sandbox).
  for (const [httpCode, expectedCode] of [
    [409, 409],
    [403, 403],
    [503, 503],
  ]) {
    forcedStatus = httpCode
    const beforeCount = calls.length
    await assert.rejects(
      () => repo.insertAlias(sampleAlias, sampleHistory, ADMIN_ACTOR, sampleAudit),
      (err) => err instanceof GovernanceError && err.statusCode === expectedCode,
    )
    assert.equal(calls.length, beforeCount + 1)
    assert.equal(calls.at(-1).resource, 'rpc/admin_rpc_upsert_club_alias')
  }
})
