import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ANOMALY_CATEGORIES } from '../../src/lib/admin-types.ts'
import {
  clearLocalAuthRateLimitsForTests,
  issueLocalDemoSessionToken,
  resolveAdminAuthMode,
} from '../../src/lib/server/admin-auth.ts'
import {
  executeAdminGovernanceAction,
  getAdminGovernanceState,
} from '../../src/lib/server/admin-governance.ts'
import {
  LocalGovernanceRepository,
  SupabaseGovernanceRepository,
  normalizeAliasKey,
  resolveLocalGovernanceStorePath,
} from '../../src/lib/server/repositories/index.ts'
import { handleAdminGovernanceGet, handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleAdminSessionDelete, handleAdminSessionPost } from '../../src/routes/api.admin.session.ts'
import { handleApprovedAliasesGet } from '../../src/routes/api.internal.approved-aliases.ts'
import { handleStagingStatusGet } from '../../src/routes/api.internal.staging-status.ts'

function createCleanLocalEnv(storePath, extra = {}) {
  const env = { ...process.env }
  delete env.SUPABASE_URL
  delete env.SUPABASE_SERVICE_ROLE_KEY
  delete env.NEXT_PUBLIC_SUPABASE_URL
  delete env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  delete env.STAGING_PG_DSN
  delete env.ONZE_LOCAL_ADMIN_PASSCODE
  delete env.ONZE_INTERNAL_COLLECTOR_TOKEN
  env.ONZE_ADMIN_GOVERNANCE_PATH = storePath
  env.ONZE_LOCAL_ADMIN_SESSION_SECRET = 'phase320-audit-hmac-secret-32chars'
  return { ...env, ...extra }
}

function forgeSignedLocalToken(payloadObj, secret) {
  const encoded = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(`onze-local.v1.${encoded}`).digest('base64url')
  return `onze-local.${encoded}.${sig}`
}

test('Phase 3.20 Sec 2: HMAC token integrity, role allowlist, expiration, revocation, passcode brute-force & mode isolation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p320-auth-'))
  clearLocalAuthRateLimitsForTests()

  try {
    const storePath = path.join(tmpDir, 'governance.json')
    const env = createCleanLocalEnv(storePath)

    // 1. Invalid roles refused at issuance (400), never silently elevated to admin
    for (const badRole of ['superadmin', 'moderator', '', null, 123, ['admin']]) {
      const res = await handleAdminSessionPost(
        new Request('http://localhost/api/admin/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'attacker@onze-ci.local', role: badRole }),
        }),
        env,
      )
      assert.equal(res.status, 400, `Invalid role ${JSON.stringify(badRole)} must be rejected with 400`)
    }

    // 2. Non-object / array bodies rejected cleanly (400)
    const arrBodyRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(['admin']),
      }),
      env,
    )
    assert.equal(arrBodyRes.status, 400)

    // 3. Issue valid viewer token and attempt payload role tampering -> 401
    const viewerIssued = issueLocalDemoSessionToken({ email: 'viewer@onze-ci.local', role: 'viewer' }, env)
    assert.equal(viewerIssued.ok, true)
    const [prefix, encoded, sig] = viewerIssued.accessToken.split('.')
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8'))
    decoded.role = 'admin'
    const tamperedRoleToken = `${prefix}.${Buffer.from(JSON.stringify(decoded)).toString('base64url')}.${sig}`

    const tamperedRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${tamperedRoleToken}` },
      }),
      env,
    )
    assert.equal(tamperedRes.status, 401)

    // 4. Reject forged tokens signed with valid secret if claims violate bounds (expired, future iat, >12h TTL, unknown role)
    const nowSec = Math.floor(Date.now() / 1000)
    const badClaimsList = [
      {
        jti: crypto.randomUUID(),
        sub: 'local-admin-1234',
        email: 'a@onze.ci',
        role: 'admin',
        authMode: 'local_demo',
        iat: nowSec - 7200,
        exp: nowSec - 1, // expired
      },
      {
        jti: crypto.randomUUID(),
        sub: 'local-admin-1234',
        email: 'a@onze.ci',
        role: 'admin',
        authMode: 'local_demo',
        iat: nowSec + 3600, // far future iat
        exp: nowSec + 7200,
      },
      {
        jti: crypto.randomUUID(),
        sub: 'local-admin-1234',
        email: 'a@onze.ci',
        role: 'admin',
        authMode: 'local_demo',
        iat: nowSec,
        exp: nowSec + 24 * 60 * 60, // > 12h max TTL
      },
      {
        jti: crypto.randomUUID(),
        sub: 'local-admin-1234',
        email: 'a@onze.ci',
        role: 'root', // unlisted role
        authMode: 'local_demo',
        iat: nowSec,
        exp: nowSec + 3600,
      },
    ]
    for (const claims of badClaimsList) {
      const forged = forgeSignedLocalToken(claims, env.ONZE_LOCAL_ADMIN_SESSION_SECRET)
      const r = await handleAdminGovernanceGet(
        new Request('http://localhost/api/admin/governance', {
          headers: { Authorization: `Bearer ${forged}` },
        }),
        env,
      )
      assert.equal(r.status, 401)
    }

    // 5. Server-side token revocation on DELETE /api/admin/session blocks reuse
    const adminIssued = issueLocalDemoSessionToken({ email: 'admin@onze-ci.local', role: 'admin' }, env)
    assert.equal(adminIssued.ok, true)

    const beforeLogout = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${adminIssued.accessToken}` },
      }),
      env,
    )
    assert.equal(beforeLogout.status, 200)

    const logoutRes = await handleAdminSessionDelete(
      new Request('http://localhost/api/admin/session', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminIssued.accessToken}` },
      }),
      env,
    )
    assert.equal(logoutRes.status, 200)
    const logoutJson = await logoutRes.json()
    assert.equal(logoutJson.revoked, true)

    const afterLogoutReuse = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${adminIssued.accessToken}` },
      }),
      env,
    )
    assert.equal(afterLogoutReuse.status, 401)

    // 6. Ephemeral server secret fallback when ONZE_LOCAL_ADMIN_SESSION_SECRET is missing
    const noSecretEnv = createCleanLocalEnv(storePath)
    delete noSecretEnv.ONZE_LOCAL_ADMIN_SESSION_SECRET
    const ephemIssued = issueLocalDemoSessionToken({ email: 'ephem@onze.ci', role: 'admin' }, noSecretEnv)
    assert.equal(ephemIssued.ok, true)
    const ephemValid = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${ephemIssued.accessToken}` },
      }),
      noSecretEnv,
    )
    assert.equal(ephemValid.status, 200)

    // Token signed with short/weak fallback string must fail
    const weakGuess = forgeSignedLocalToken(
      {
        jti: crypto.randomUUID(),
        sub: 'local-admin-bad',
        email: 'bad@onze.ci',
        role: 'admin',
        authMode: 'local_demo',
        iat: nowSec,
        exp: nowSec + 3600,
      },
      'weak-secret',
    )
    const weakRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${weakGuess}` },
      }),
      noSecretEnv,
    )
    assert.equal(weakRes.status, 401)

    // 7. Passcode brute-force protection triggers 429 after 5 failed attempts
    const passEnv = createCleanLocalEnv(storePath, { ONZE_LOCAL_ADMIN_PASSCODE: 'OnzeSecret2026!' })
    for (let i = 0; i < 5; i += 1) {
      const badPassRes = await handleAdminSessionPost(
        new Request('http://localhost/api/admin/session', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
          body: JSON.stringify({ email: 'admin@onze.ci', role: 'admin', passcode: `wrong-${i}` }),
        }),
        passEnv,
      )
      assert.equal(badPassRes.status, 401)
    }
    const lockedRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.77' },
        body: JSON.stringify({ email: 'admin@onze.ci', role: 'admin', passcode: 'OnzeSecret2026!' }),
      }),
      passEnv,
    )
    assert.equal(lockedRes.status, 429)
    assert.ok(Number(lockedRes.headers.get('retry-after')) > 0)

    // Another client IP still succeeds with valid passcode
    const validIpRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '198.51.100.88' },
        body: JSON.stringify({ email: 'admin@onze.ci', role: 'admin', passcode: 'OnzeSecret2026!' }),
      }),
      passEnv,
    )
    assert.equal(validIpRes.status, 200)

    // 8. Strict separation when Supabase server credentials are configured
    const sbModeEnv = createCleanLocalEnv(storePath, {
      SUPABASE_URL: 'https://example-stub.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'stub-not-real-key',
    })
    assert.equal(resolveAdminAuthMode(sbModeEnv), 'supabase')

    const blockDemoSessionRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'admin@onze.ci', role: 'admin' }),
      }),
      sbModeEnv,
    )
    assert.equal(blockDemoSessionRes.status, 403)

    // A valid local_demo HMAC token MUST NOT authenticate in supabase mode
    const freshLocal = issueLocalDemoSessionToken({ email: 'admin@onze.ci', role: 'admin' }, env)
    assert.equal(freshLocal.ok, true)
    const crossModeRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${freshLocal.accessToken}` },
      }),
      sbModeEnv,
    )
    assert.equal(crossModeRes.status, 401)
  } finally {
    clearLocalAuthRateLimitsForTests()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.20 Sec 3: RBAC access matrix & input validation across anonymous / viewer / admin', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p320-rbac-'))
  clearLocalAuthRateLimitsForTests()

  try {
    const storePath = path.join(tmpDir, 'governance.json')
    const env = createCleanLocalEnv(storePath, { ONZE_INTERNAL_COLLECTOR_TOKEN: 'collector-secret-token-test' })

    const viewerToken = issueLocalDemoSessionToken({ email: 'viewer@onze.ci', role: 'viewer' }, env).accessToken
    const adminToken = issueLocalDemoSessionToken({ email: 'admin@onze.ci', role: 'admin' }, env).accessToken

    // Matrix: GET /api/admin/governance
    assert.equal((await handleAdminGovernanceGet(new Request('http://localhost/api/admin/governance'), env)).status, 401)
    assert.equal(
      (
        await handleAdminGovernanceGet(
          new Request('http://localhost/api/admin/governance', {
            headers: { Authorization: `Bearer ${viewerToken}` },
          }),
          env,
        )
      ).status,
      200,
    )
    assert.equal(
      (
        await handleAdminGovernanceGet(
          new Request('http://localhost/api/admin/governance', {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
          env,
        )
      ).status,
      200,
    )

    // Matrix: POST /api/admin/governance (anonymous -> 401, viewer -> 403 + blocked audit, admin -> allowed)
    const anonPost = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'create_club', officialName: 'Anon FC', shortName: 'AFC' }),
      }),
      env,
    )
    assert.equal(anonPost.status, 401)

    const viewerPost = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: `Bearer ${viewerToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'create_club', officialName: 'Viewer Bypass FC', shortName: 'VBF' }),
      }),
      env,
    )
    assert.equal(viewerPost.status, 403)

    // Verify viewer's blocked attempt was recorded in audit logs with outcome='blocked'
    const afterViewerAttempt = await getAdminGovernanceState(env)
    assert.ok(
      afterViewerAttempt.auditLogs.some(
        (a) => a.outcome === 'blocked' && a.actorRole === 'viewer' && a.action === 'create_club',
      ),
      'Blocked viewer mutation must be logged with outcome=blocked',
    )

    // Matrix: /api/internal/approved-aliases
    assert.equal((await handleApprovedAliasesGet(new Request('http://localhost/api/internal/approved-aliases'), env)).status, 401)
    assert.equal(
      (
        await handleApprovedAliasesGet(
          new Request('http://localhost/api/internal/approved-aliases', {
            headers: { 'x-onze-collector-token': 'collector-secret-token-test' },
          }),
          env,
        )
      ).status,
      200,
    )
    assert.equal(
      (
        await handleApprovedAliasesGet(
          new Request('http://localhost/api/internal/approved-aliases', {
            headers: { Authorization: `Bearer ${viewerToken}` },
          }),
          env,
        )
      ).status,
      200,
    )

    // Matrix: /api/internal/staging-status (strictly requires Supabase admin token -> 401 in local_demo)
    assert.equal(
      (
        await handleStagingStatusGet(
          new Request('http://localhost/api/internal/staging-status', {
            headers: { Authorization: `Bearer ${adminToken}` },
          }),
          env,
        )
      ).status,
      401,
    )

    // Unknown action & malformed payloads MUST return 400 (never silent 200 or 500 TypeError)
    const badPayloads = [
      { action: 'non_existent_action' },
      { action: 'create_club', officialName: 12345, shortName: 'TST' },
      { action: 'add_alias', canonicalSlug: 'sol-fc', rawAlias: { nested: true } },
      { action: 'arbitrate_match', matchId: ['m-j8-korhogo-rca'], arbitrationAction: 'keep_pending', justification: 'valid length' },
      ['create_club'],
    ]
    for (const bad of badPayloads) {
      const r = await handleAdminGovernancePost(
        new Request('http://localhost/api/admin/governance', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
          body: JSON.stringify(bad),
        }),
        env,
      )
      assert.equal(r.status, 400, `Expected 400 for malformed payload ${JSON.stringify(bad)}`)
    }
  } finally {
    clearLocalAuthRateLimitsForTests()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.20 Sec 4 & 5: Repository concurrency, JSON corruption protection, path guards & audit immutability', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p320-repo-'))
  clearLocalAuthRateLimitsForTests()

  try {
    const storePath = path.join(tmpDir, 'governance.json')
    const env = createCleanLocalEnv(storePath)
    const adminActor = issueLocalDemoSessionToken({ email: 'concurrency@onze.ci', role: 'admin' }, env).actor

    // 1. Path validation guards reject null byte or non-.json path
    assert.throws(
      () => resolveLocalGovernanceStorePath({ ...env, ONZE_ADMIN_GOVERNANCE_PATH: path.join(tmpDir, 'bad.txt') }),
      (err) => err && err.statusCode === 400,
    )
    assert.throws(
      () => resolveLocalGovernanceStorePath({ ...env, ONZE_ADMIN_GOVERNANCE_PATH: `${storePath}\0.json` }),
      (err) => err && err.statusCode === 400,
    )

    // 2. Concurrent parallel writes (10 simultaneous alias additions) -> ZERO lost updates
    const initialCount = (await getAdminGovernanceState(env)).aliases.length
    const concurrentOps = Array.from({ length: 10 }, (_, idx) =>
      executeAdminGovernanceAction(
        {
          action: 'add_alias',
          canonicalSlug: 'sol-fc',
          rawAlias: `SOL Concurrent Variant ${idx}`,
          provenance: 'concurrency_test',
          justification: `Test concurrence numéro ${idx}`,
        },
        adminActor,
        env,
      ),
    )
    const results = await Promise.all(concurrentOps)
    assert.equal(results.length, 10)
    assert.ok(results.every((r) => r.ok === true))

    // Reload from fresh repository instance (simulates server restart)
    const freshRepo = new LocalGovernanceRepository(env)
    const persistedStore = await freshRepo.loadStore()
    assert.equal(persistedStore.aliases.length, initialCount + 10, 'All 10 concurrent aliases must persist')
    for (let idx = 0; idx < 10; idx += 1) {
      assert.ok(
        persistedStore.aliases.some((a) => a.normalizedAlias === `sol concurrent variant ${idx}`),
        `Missing concurrent alias ${idx}`,
      )
    }

    // No orphan .tmp files remain after atomic writes
    const dirFiles = fs.readdirSync(tmpDir)
    assert.equal(dirFiles.filter((f) => f.endsWith('.tmp')).length, 0)

    // 3. Audit immutability across ALL fields and blocked-attempt logging
    const preAuditCount = persistedStore.auditLogs.length
    await assert.rejects(
      () =>
        executeAdminGovernanceAction(
          { action: 'update_audit', auditId: persistedStore.auditLogs[0].id, justification: 'tamper' },
          adminActor,
          env,
        ),
      (err) => err && err.statusCode === 403,
    )
    const afterBlockedAudit = await freshRepo.loadStore()
    assert.equal(afterBlockedAudit.auditLogs.length, preAuditCount + 1)
    assert.equal(afterBlockedAudit.auditLogs[0].outcome, 'blocked')
    assert.equal(afterBlockedAudit.auditLogs[0].action, 'update_audit')

    // Mutating any field of an existing audit entry at repository level -> 403
    const mutatedStore = await freshRepo.loadStore()
    mutatedStore.auditLogs[0] = { ...mutatedStore.auditLogs[0], outcome: 'success', justification: 'falsified' }
    await assert.rejects(() => freshRepo.saveStore(mutatedStore), (err) => err && err.statusCode === 403)

    // 4. Corrupted JSON file MUST NOT be silently wiped or overwritten
    const corruptedPath = path.join(tmpDir, 'corrupted.json')
    const corruptedPayload = '{ "version": 2, "clubs": [ BROKEN_JSON '
    fs.writeFileSync(corruptedPath, corruptedPayload, 'utf-8')
    const corruptRepo = new LocalGovernanceRepository({ ...env, ONZE_ADMIN_GOVERNANCE_PATH: corruptedPath })
    await assert.rejects(() => corruptRepo.loadStore(), (err) => err && err.statusCode === 500)
    assert.equal(fs.readFileSync(corruptedPath, 'utf-8'), corruptedPayload, 'Corrupted file must remain intact on disk')

    // 5. Supabase stub stays disconnected (501) including withTransaction
    const sbStub = new SupabaseGovernanceRepository()
    await assert.rejects(() => sbStub.withTransaction(() => 'noop'), (err) => err && err.statusCode === 501)
  } finally {
    clearLocalAuthRateLimitsForTests()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.20 Sec 6, 7, 8: SOL FC concurrency, 9 anomaly categories & match arbitration version/duplicate/J2/J5 locks', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p320-biz-'))
  clearLocalAuthRateLimitsForTests()

  try {
    const storePath = path.join(tmpDir, 'governance.json')
    const env = createCleanLocalEnv(storePath)
    const adminToken = issueLocalDemoSessionToken({ email: 'arbiter320@onze.ci', role: 'admin' }, env).accessToken
    const post = (body) =>
      handleAdminGovernancePost(
        new Request('http://localhost/api/admin/governance', {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        env,
      )

    // 1. SOL FC extra spacing / apostrophe variants normalize identically without creating duplicates
    const variants = [
      '  Stars   Olympic   Football  Club   d’Abobo ',
      "Stars Olympic Football Club d'Abobo",
      'stars olympic football club dabobo',
    ]
    for (const v of variants) {
      assert.equal(normalizeAliasKey(v), 'stars olympic football club dabobo')
    }
    assert.equal(normalizeAliasKey('Stars Olympic Football Club d-Abobo'), 'stars olympic football club d abobo')

    // Concurrent race on adding the exact same new alias -> one 200, one 409
    const [raceA, raceB] = await Promise.all([
      post({ action: 'add_alias', canonicalSlug: 'sol-fc', rawAlias: 'SOL Abobo Race', provenance: 'test' }),
      post({ action: 'add_alias', canonicalSlug: 'sol-fc', rawAlias: 'SOL   Abobo   Race', provenance: 'test' }),
    ])
    const raceStatuses = [raceA.status, raceB.status].sort()
    assert.deepEqual(raceStatuses, [200, 409])

    // 2. Python 9 anomaly categories remain verified & non-auto-validated
    const scanRes = await post({
      action: 'run_anomaly_scan',
      probeClubLabel: 'AS Audit Probe',
      includeAllCategoriesFixture: true,
    })
    assert.equal(scanRes.status, 200)
    const scanJson = await scanRes.json()
    for (const cat of ANOMALY_CATEGORIES) {
      assert.ok(scanJson.extra.categoriesDetected.includes(cat), `Missing category ${cat}`)
    }
    assert.ok(scanJson.state.anomalies.every((a) => a.editorialValidated === false && a.requiresHumanValidation === true))

    // 3. Match arbitration bounds: >99 rejected (400), standings-only rejected (400)
    const over99Res = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'correct_score',
      homeScore: 100,
      awayScore: 1,
      matchStatus: 'finished',
      justification: 'Score hors limite >99 refusé',
    })
    assert.equal(over99Res.status, 400)

    const standingsRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'accept_source',
      selectedSource: 'afad',
      derivedFromStandingsOnly: true,
      justification: 'Tentative dérivation depuis classement seul',
    })
    assert.equal(standingsRes.status, 400)

    // 4. Stale expectedVersion conflict (409) & concurrent arbitration race
    const initialJ8 = (await getAdminGovernanceState(env)).matches.find((m) => m.id === 'm-j8-korhogo-rca')
    const j8Ver = initialJ8.versionHistory[initialJ8.versionHistory.length - 1].version

    const [arb1, arb2] = await Promise.all([
      post({
        action: 'arbitrate_match',
        matchId: 'm-j8-korhogo-rca',
        arbitrationAction: 'accept_source',
        selectedSource: '10namic',
        justification: 'Arbitrage concurrent officiel feuille FTF',
        expectedVersion: j8Ver,
      }),
      post({
        action: 'arbitrate_match',
        matchId: 'm-j8-korhogo-rca',
        arbitrationAction: 'accept_source',
        selectedSource: 'afad',
        justification: 'Arbitrage concurrent alternatif AFAD',
        expectedVersion: j8Ver,
      }),
    ])
    const arbStatuses = [arb1.status, arb2.status].sort()
    assert.deepEqual(arbStatuses, [200, 409])

    // 5. Exact duplicate arbitration without expectedVersion is also blocked (409)
    const winnerBody = arb1.status === 200
      ? {
          action: 'arbitrate_match',
          matchId: 'm-j8-korhogo-rca',
          arbitrationAction: 'accept_source',
          selectedSource: '10namic',
          justification: 'Arbitrage concurrent officiel feuille FTF',
        }
      : {
          action: 'arbitrate_match',
          matchId: 'm-j8-korhogo-rca',
          arbitrationAction: 'accept_source',
          selectedSource: 'afad',
          justification: 'Arbitrage concurrent alternatif AFAD',
        }
    const dupArbRes = await post(winnerBody)
    assert.equal(dupArbRes.status, 409)

    // 6. J2 & J5 invariants remain strictly locked (403 + logged as blocked + state unchanged)
    const j2Attack = await post({
      action: 'arbitrate_match',
      matchId: 'm-j2-asec-stella',
      arbitrationAction: 'correct_score',
      homeScore: 3,
      awayScore: 1,
      matchStatus: 'finished',
      justification: 'Tentative altération invariant J2 Phase 3.20',
    })
    assert.equal(j2Attack.status, 403)

    const j5Attack = await post({
      action: 'arbitrate_match',
      matchId: 'm-j5-sol-agboville',
      arbitrationAction: 'accept_source',
      selectedSource: 'afad',
      justification: 'Tentative altération invariant J5 Phase 3.20',
    })
    assert.equal(j5Attack.status, 403)

    const finalState = await getAdminGovernanceState(env)
    const j2 = finalState.matches.find((m) => m.id === 'm-j2-asec-stella')
    const j5 = finalState.matches.find((m) => m.id === 'm-j5-sol-agboville')
    assert.deepEqual(
      { home: j2.homeScore, away: j2.awayScore, status: j2.status, val: j2.validationStatus },
      { home: 0, away: 0, status: 'finished', val: 'validated' },
    )
    assert.deepEqual(
      { home: j5.homeScore, away: j5.awayScore, status: j5.status, val: j5.validationStatus },
      { home: 1, away: 1, status: 'finished', val: 'pending' },
    )
    assert.ok(
      finalState.auditLogs.some(
        (a) => a.outcome === 'blocked' && (a.targetId === j2.dedupeKey || a.targetId === j2.id),
      ),
      'Blocked J2 attack must be logged in auditLogs',
    )
  } finally {
    clearLocalAuthRateLimitsForTests()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
