import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF, FORBIDDEN_PRODUCTION_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import { getAdminGovernanceStateWithRepo } from '../../src/lib/server/admin-governance.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import { handleAdminGovernanceGet, handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleApprovedAliasesGet } from '../../src/routes/api.internal.approved-aliases.ts'

const STAGING_URL = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
const PROD_URL = `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`

const VALID_STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: STAGING_URL,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-example',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging-publishable-example',
  ONZE_INTERNAL_COLLECTOR_TOKEN: 'collector-secret-324',
}

function makeJwt(payload) {
  const encode = (obj) => Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url')
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.sig_mock`
}

test('StagingSupabaseGovernanceRepository.loadStore overlays active editorial decision on non-protected match while preserving J2/J5 invariants', async () => {
  const mockFetch = async (url) => {
    const pathName = new URL(url).pathname.replace('/rest/v1/', '')
    if (pathName === 'admin_club_identities') return new Response(JSON.stringify([]), { status: 200 })
    if (pathName === 'admin_club_aliases') return new Response(JSON.stringify([]), { status: 200 })
    if (pathName === 'admin_anomaly_proposals') return new Response(JSON.stringify([]), { status: 200 })
    if (pathName === 'admin_audit_logs') return new Response(JSON.stringify([]), { status: 200 })
    if (pathName === 'ingest_staging_players') return new Response(JSON.stringify([]), { status: 200 })
    if (pathName === 'ingest_error_logs') return new Response(JSON.stringify([]), { status: 200 })

    if (pathName === 'admin_editorial_decisions') {
      return new Response(
        JSON.stringify([
          {
            decision_id: 'DEC-ADMIN-J8NEW',
            season: '2026-2027',
            entity_type: 'match',
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
            action_type: 'correct_score',
            retained_values: { status: 'finished', home_score: 1, away_score: 1 },
            set_validated: true,
            justification: 'Feuille officielle J8 validée',
            evidence_urls: ['https://10namic.ci/competitions/ligue-1'],
            provenance_notes: { derived_from_standings_only: false },
            decided_by: 'admin@onze-ci.ci',
            decided_at: '2026-12-20T12:00:00Z',
            is_active: true,
          },
          {
            decision_id: 'DEC-TAMPER-J2',
            season: '2026-2027',
            entity_type: 'match',
            dedupe_key: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
            action_type: 'correct_score',
            retained_values: { status: 'finished', home_score: 9, away_score: 9 },
            set_validated: false,
            justification: 'Attempted override must be ignored',
            evidence_urls: [],
            decided_by: 'rogue',
            decided_at: '2026-12-20T12:01:00Z',
            is_active: true,
          },
        ]),
        { status: 200 },
      )
    }

    if (pathName === 'ingest_staging_matches') {
      return new Response(
        JSON.stringify([
          {
            id: 'm-j2-other',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            collected_at: '2026-12-20T10:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j2:afad-vs-bouake-fc',
            matchday: 2,
            home_club_slug: 'afad',
            home_club_name: 'AFAD',
            away_club_slug: 'bouake-fc',
            away_club_name: 'Bouaké FC',
            status: 'finished',
            home_score: 1,
            away_score: 0,
          },
          {
            id: 'm-j2',
            source: 'asec',
            url: 'https://www.asec.ci/season/results',
            collected_at: '2026-12-20T10:00:00Z',
            season: '2026-2027',
            validation_status: 'validated',
            dedupe_key: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
            matchday: 2,
            home_club_slug: 'asec-mimosas',
            home_club_name: 'ASEC Mimosas',
            away_club_slug: 'stella-club',
            away_club_name: 'Stella Club',
            status: 'finished',
            home_score: 0,
            away_score: 0,
          },
          {
            id: 'm-j5',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            collected_at: '2026-12-20T10:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
            matchday: 5,
            home_club_slug: 'sol-fc',
            home_club_name: 'SOL FC',
            away_club_slug: 'es-agboville',
            away_club_name: 'ES Agboville',
            status: 'finished',
            home_score: 1,
            away_score: 1,
          },
          {
            id: 'm-j8',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            collected_at: '2026-12-20T10:00:00Z',
            season: '2026-2027',
            validation_status: 'divergent',
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
            matchday: 8,
            home_club_slug: 'co-korhogo',
            home_club_name: 'CO Korhogo',
            away_club_slug: 'rca',
            away_club_name: 'RCA',
            status: 'finished',
            home_score: 2,
            away_score: 1,
          },
        ]),
        { status: 200 },
      )
    }

    if (pathName === 'ingest_discrepancies') {
      return new Response(
        JSON.stringify([
          {
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
            entity_type: 'match',
            field_name: 'score',
            primary_source: '10namic',
            primary_value: '2-1',
            secondary_source: 'afad',
            secondary_value: '1-1',
            resolution_status: 'open',
          },
        ]),
        { status: 200 },
      )
    }

    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(VALID_STAGING_ENV, { fetchImpl: mockFetch })
  const state = await getAdminGovernanceStateWithRepo(repo)

  const j8 = state.matches.find((m) => m.id === 'm-j8')
  assert.ok(j8)
  assert.equal(j8.homeScore, 1)
  assert.equal(j8.awayScore, 1)
  assert.equal(j8.validationStatus, 'validated')
  assert.equal(j8.hasDiscrepancy, false)
  assert.equal(j8.discrepancySummary, null)
  assert.equal(j8.versionHistory.length, 1)
  assert.equal(j8.priorDecisions[0].decisionId, 'DEC-ADMIN-J8NEW')

  const j2 = state.matches.find((m) => m.dedupeKey === 'match:2026-2027:j2:asec-mimosas-vs-stella-club')
  assert.ok(j2)
  assert.equal(j2.phase317Protected, true)
  assert.equal(j2.homeScore, 0)
  assert.equal(j2.awayScore, 0)
  assert.equal(j2.validationStatus, 'validated')

  // Summary count excludes validated j8 and j2, leaving only j2-other (pending) and j5 (pending) = 2
  assert.equal(state.summary.pendingOrDivergentMatchesCount, 2)
})

test('HTTP routes enforce strict JWT verification, metadata spoofing defense, malformed payload rejection, and collector auth', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-324-http-'))
  const storePath = path.join(tmpDir, 'sandbox.json')
  const env = { ...VALID_STAGING_ENV, ONZE_ADMIN_GOVERNANCE_PATH: storePath }

  const futureExp = Math.floor(Date.now() / 1000) + 3600
  const expiredJwt = makeJwt({
    iss: `${STAGING_URL}/auth/v1`,
    ref: EXPECTED_STAGING_PROJECT_REF,
    role: 'authenticated',
    exp: Math.floor(Date.now() / 1000) - 60,
  })
  const prodJwt = makeJwt({
    iss: `${PROD_URL}/auth/v1`,
    ref: FORBIDDEN_PRODUCTION_PROJECT_REF,
    role: 'authenticated',
    exp: futureExp,
  })
  const serviceRoleJwt = makeJwt({
    iss: `${STAGING_URL}/auth/v1`,
    ref: EXPECTED_STAGING_PROJECT_REF,
    role: 'service_role',
    exp: futureExp,
  })
  const validShapeJwt = makeJwt({
    iss: `${STAGING_URL}/auth/v1`,
    ref: EXPECTED_STAGING_PROJECT_REF,
    role: 'authenticated',
    exp: futureExp,
  })

  const originalFetch = globalThis.fetch
  let authMode = 'reader_spoofing'
  globalThis.fetch = async (input) => {
    if (String(input).endsWith('/auth/v1/user')) {
      if (authMode === 'expired_remote') {
        return new Response(JSON.stringify({ message: 'invalid JWT' }), { status: 401 })
      }
      if (authMode === 'reader_spoofing') {
        return new Response(
          JSON.stringify({
            id: 'usr-reader-324',
            email: 'reader@onze-ci.ci',
            app_metadata: { role: 'reader' },
            user_metadata: { role: 'admin' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          id: 'usr-admin-324',
          email: 'admin@onze-ci.ci',
          app_metadata: { role: 'admin' },
          user_metadata: {},
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('not found', { status: 404 })
  }

  try {
    // 1. Missing bearer token -> 401
    const noTok = await handleAdminGovernanceGet(new Request('http://localhost/api/admin/governance'), env)
    assert.equal(noTok.status, 401)
    assert.equal((await noTok.json()).code, 'MISSING_BEARER_TOKEN')

    // 2. Expired JWT -> 401 JWT_EXPIRED
    const expRes = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: `Bearer ${expiredJwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'check_staging_readonly' }),
      }),
      env,
    )
    assert.equal(expRes.status, 401)
    assert.equal((await expRes.json()).code, 'JWT_EXPIRED')

    // 3. Production JWT -> 403 PRODUCTION_JWT_REFUSED
    const prodRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${prodJwt}` },
      }),
      env,
    )
    assert.equal(prodRes.status, 403)
    assert.equal((await prodRes.json()).code, 'PRODUCTION_JWT_REFUSED')

    // 4. Service role JWT as Bearer -> 403 SERVICE_ROLE_TOKEN_FORBIDDEN
    const svcRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${serviceRoleJwt}` },
      }),
      env,
    )
    assert.equal(svcRes.status, 403)
    assert.equal((await svcRes.json()).code, 'SERVICE_ROLE_TOKEN_FORBIDDEN')

    // 5. Non-admin with user_metadata.role='admin' spoofing -> 403 ADMIN_ROLE_REQUIRED
    authMode = 'reader_spoofing'
    const spoofRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${validShapeJwt}` },
      }),
      env,
    )
    assert.equal(spoofRes.status, 403)
    assert.equal((await spoofRes.json()).code, 'ADMIN_ROLE_REQUIRED')

    // 6. Invalid session token from /auth/v1/user -> 401 INVALID_SESSION_TOKEN
    authMode = 'expired_remote'
    const invalidRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${validShapeJwt}` },
      }),
      env,
    )
    assert.equal(invalidRes.status, 401)
    assert.equal((await invalidRes.json()).code, 'INVALID_SESSION_TOKEN')

    // 7. Authenticated admin: invalid JSON -> 400, missing action -> 400, merge_clubs -> 400
    authMode = 'admin'
    const badJson = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validShapeJwt}`, 'content-type': 'application/json' },
        body: '{not-json',
      }),
      env,
    )
    assert.equal(badJson.status, 400)

    const missingAction = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validShapeJwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }),
      env,
    )
    assert.equal(missingAction.status, 400)

    const mergeBlocked = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: `Bearer ${validShapeJwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'merge_clubs', sourceSlug: 'sol-fc', targetSlug: 'asec-mimosas' }),
      }),
      env,
    )
    assert.equal(mergeBlocked.status, 400)

    // 8. Collector machine token allowed on /api/internal/approved-aliases, refused on /api/admin/governance
    const collectorAliases = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': VALID_STAGING_ENV.ONZE_INTERNAL_COLLECTOR_TOKEN },
      }),
      env,
    )
    assert.equal(collectorAliases.status, 200)

    const collectorAdminDenied = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { 'x-onze-collector-token': VALID_STAGING_ENV.ONZE_INTERNAL_COLLECTOR_TOKEN },
      }),
      env,
    )
    assert.equal(collectorAdminDenied.status, 401)
  } finally {
    globalThis.fetch = originalFetch
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
