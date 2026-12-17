import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ANOMALY_CATEGORIES } from '../../src/lib/admin-types.ts'
import { authenticateAdminRequest, resolveAdminAuthMode } from '../../src/lib/server/admin-auth.ts'
import { getAdminGovernanceState } from '../../src/lib/server/admin-governance.ts'
import {
  LocalGovernanceRepository,
  SupabaseGovernanceRepository,
  createGovernanceRepository,
  normalizeAliasKey,
  resolveLocalGovernanceStorePath,
} from '../../src/lib/server/repositories/index.ts'
import { handleAdminGovernanceGet, handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleAdminSessionGet, handleAdminSessionPost } from '../../src/routes/api.admin.session.ts'
import { handleApprovedAliasesGet } from '../../src/routes/api.internal.approved-aliases.ts'

function createCleanLocalEnv(storePath, extra = {}) {
  const env = { ...process.env }
  delete env.SUPABASE_URL
  delete env.SUPABASE_SERVICE_ROLE_KEY
  delete env.NEXT_PUBLIC_SUPABASE_URL
  delete env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  delete env.STAGING_PG_DSN
  delete env.ONZE_LOCAL_ADMIN_PASSCODE
  env.ONZE_ADMIN_GOVERNANCE_PATH = storePath
  env.ONZE_LOCAL_ADMIN_SESSION_SECRET = 'phase319-test-hmac-secret'
  return { ...env, ...extra }
}

test('Phase 3.19: repository layer decouples local storage (outside /tmp) and keeps Supabase stub disconnected', async () => {
  const cleanEnv = { ...process.env }
  delete cleanEnv.SUPABASE_URL
  delete cleanEnv.SUPABASE_SERVICE_ROLE_KEY
  delete cleanEnv.ONZE_ADMIN_GOVERNANCE_PATH

  const defaultPath = resolveLocalGovernanceStorePath(cleanEnv)
  assert.ok(!defaultPath.startsWith(os.tmpdir()), 'Default local storage must not live inside /tmp')
  assert.ok(defaultPath.includes('.onze-local-data'), 'Default local storage must use .onze-local-data')

  const repo = createGovernanceRepository(cleanEnv)
  assert.ok(repo instanceof LocalGovernanceRepository)
  assert.equal(repo.getStorageInfo().adapter, 'LocalGovernanceRepository')

  const sbRepo = new SupabaseGovernanceRepository()
  assert.equal(sbRepo.getStorageInfo().adapter, 'SupabaseGovernanceRepository')
  await assert.rejects(() => sbRepo.loadStore(), (err) => err && err.statusCode === 501)
  await assert.rejects(() => sbRepo.getApprovedAliasesPayload(), (err) => err && err.statusCode === 501)
})

test('Phase 3.19: local demo session auth and server-side RBAC (401 / 403 / 200) work without Supabase keys', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p319-auth-'))
  const env = createCleanLocalEnv(path.join(tmpDir, 'governance.json'))

  try {
    assert.equal(resolveAdminAuthMode(env), 'local_demo')

    // 1. Session probe confirms local_demo mode and simulated auth notice
    const probeRes = handleAdminSessionGet(env)
    assert.equal(probeRes.status, 200)
    const probeJson = await probeRes.json()
    assert.equal(probeJson.authMode, 'local_demo')
    assert.equal(probeJson.supabaseConfigured, false)
    assert.equal(probeJson.isSimulatedAuth, true)
    assert.match(probeJson.demoWarning, /Ne constitue pas une sécurité de production/i)

    // 2. Unauthenticated or tampered bearer token -> 401
    const unauthGet = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance'),
      env,
    )
    assert.equal(unauthGet.status, 401)

    const badTokenGet = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: 'Bearer tampered.token.invalid' },
      }),
      env,
    )
    assert.equal(badTokenGet.status, 401)

    // 3. Issue viewer token -> GET allowed (200), POST mutation blocked (403)
    const viewerSessionRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'viewer@onze-ci.local', role: 'viewer' }),
      }),
      env,
    )
    assert.equal(viewerSessionRes.status, 200)
    const viewerSession = await viewerSessionRes.json()
    assert.equal(viewerSession.actor.role, 'viewer')

    const viewerGet = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${viewerSession.accessToken}` },
      }),
      env,
    )
    assert.equal(viewerGet.status, 200)

    const viewerPost = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${viewerSession.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'create_club',
          officialName: 'Club Test Viewer',
          shortName: 'CTV',
        }),
      }),
      env,
    )
    assert.equal(viewerPost.status, 403)

    // 4. Issue admin token -> GET and POST allowed (200)
    const adminSessionRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'admin@onze-ci.local', role: 'admin' }),
      }),
      env,
    )
    assert.equal(adminSessionRes.status, 200)
    const adminSession = await adminSessionRes.json()
    const authCheck = await authenticateAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: `Bearer ${adminSession.accessToken}` },
      }),
      env,
      { requireWrite: true },
    )
    assert.equal(authCheck.ok, true)
    assert.equal(authCheck.actor?.role, 'admin')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.19: clubs CRUD, duplicate/collision blocking, SOL FC variants normalization, and alias history', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p319-clubs-'))
  const env = createCleanLocalEnv(path.join(tmpDir, 'governance.json'))

  try {
    const sessRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'editor@onze-ci.local', role: 'admin' }),
      }),
      env,
    )
    const { accessToken } = await sessRes.json()

    const post = (body) =>
      handleAdminGovernancePost(
        new Request('http://localhost/api/admin/governance', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        }),
        env,
      )

    // 1. Create canonical club + record clubHistory + baseline alias
    const createRes = await post({
      action: 'create_club',
      officialName: 'US Tchologo Test',
      shortName: 'UST',
      city: 'Ferkessédougou',
      stadium: 'Stade Municipal de Ferkessédougou',
      justification: 'Création fiche canonique test Phase 3.19',
    })
    assert.equal(createRes.status, 200)
    const createdJson = await createRes.json()
    assert.equal(createdJson.extra.canonicalSlug, 'us-tchologo-test')
    assert.ok(createdJson.state.clubs.some((c) => c.canonicalSlug === 'us-tchologo-test'))
    assert.ok(createdJson.state.clubHistory.some((h) => h.canonicalSlug === 'us-tchologo-test' && h.action === 'created'))

    // 2. Duplicate club creation (including existing seeded Bouaké FC) -> 409
    const dupClubRes = await post({
      action: 'create_club',
      officialName: 'US Tchologo Test',
      shortName: 'UST',
    })
    assert.equal(dupClubRes.status, 409)

    const dupSeededRes = await post({
      action: 'create_club',
      officialName: 'Bouake FC',
      shortName: 'BFC',
    })
    assert.equal(dupSeededRes.status, 409)

    // 3. Create club colliding with existing SOL FC alias -> 409
    const dupSolRes = await post({
      action: 'create_club',
      officialName: "Stars Olympic Football Club d'Abobo",
      shortName: 'SOFCA',
    })
    assert.equal(dupSolRes.status, 409)

    // 4. Update club -> records clubHistory & audit
    const updRes = await post({
      action: 'update_club',
      canonicalSlug: 'us-tchologo-test',
      officialName: 'Union Sportive du Tchologo',
      shortName: 'UST',
      city: 'Ferkessédougou',
      stadium: 'Stade Municipal de Ferké',
      justification: 'Précision appellation officielle Ligue 1',
    })
    assert.equal(updRes.status, 200)
    const updJson = await updRes.json()
    assert.ok(updJson.state.clubHistory.some((h) => h.canonicalSlug === 'us-tchologo-test' && h.action === 'updated'))

    // 5. Auto-merge strictly forbidden -> 400
    const mergeRes = await post({
      action: 'merge_clubs',
      sourceSlug: 'us-tchologo-test',
      targetSlug: 'sol-fc',
    })
    assert.equal(mergeRes.status, 400)

    // 6. SOL FC normalization rule across variants without creating duplicate
    const collapsedVariants = [
      'stars olympic football club dabobo',
      "Stars Olympic Football Club d'Abobo",
      'Stars Olympic Football Club d’Abobo',
    ]
    for (const v of collapsedVariants) {
      assert.equal(normalizeAliasKey(v), 'stars olympic football club dabobo')
    }
    const spacedVariants = [
      'Stars Olympic Football Club d Abobo',
      'Stars Olympic Football Club d-Abobo',
    ]
    for (const v of spacedVariants) {
      assert.equal(normalizeAliasKey(v), 'stars olympic football club d abobo')
    }

    const valSolRes = await post({
      action: 'validate_alias',
      aliasId: 'al-sol-3',
      justification: 'Validation SOL FC Dabobo depuis Phase 3.19',
    })
    assert.equal(valSolRes.status, 200)
    const valSolJson = await valSolRes.json()
    assert.equal(
      valSolJson.state.aliases.filter((a) => a.normalizedAlias === 'stars olympic football club dabobo').length,
      1,
    )
    assert.equal(
      valSolJson.state.aliases.filter((a) => a.normalizedAlias === 'stars olympic football club d abobo').length,
      1,
    )

    // Attempting to add either variant again (on sol-fc or another club) -> 409
    const dupSolAlias = await post({
      action: 'add_alias',
      canonicalSlug: 'sol-fc',
      rawAlias: 'Stars Olympic Football Club d-Abobo',
      provenance: 'test',
    })
    assert.equal(dupSolAlias.status, 409)

    const collisionRes = await post({
      action: 'add_alias',
      canonicalSlug: 'us-tchologo-test',
      rawAlias: 'Stars Olympic Football Club d’Abobo',
      provenance: 'test',
    })
    assert.equal(collisionRes.status, 409)

    // 7. Propose and reject an alias -> keeps aliasHistory
    const propRes = await post({
      action: 'add_alias',
      canonicalSlug: 'us-tchologo-test',
      rawAlias: 'Tchologo Utd',
      status: 'proposed',
      provenance: '10namic',
    })
    assert.equal(propRes.status, 200)
    const propJson = await propRes.json()
    const newAliasId = propJson.extra.aliasId

    const rejAliasRes = await post({
      action: 'reject_alias',
      aliasId: newAliasId,
      justification: 'Libellé ne correspond pas au club US Tchologo',
    })
    assert.equal(rejAliasRes.status, 200)
    const rejAliasJson = await rejAliasRes.json()
    assert.ok(rejAliasJson.state.aliasHistory.some((h) => h.aliasId === newAliasId && h.action === 'rejected'))
    assert.ok(rejAliasJson.state.aliasHistory.some((h) => h.aliasId === 'al-sol-3' && h.action === 'approved'))

    // Internal approved-aliases API still works with admin bearer
    const internalRes = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
      env,
    )
    assert.equal(internalRes.status, 200)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.19: all 9 anomaly categories detected cleanly without auto-validation; human review and audit immutability enforced', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p319-anom-'))
  const env = createCleanLocalEnv(path.join(tmpDir, 'governance.json'))

  try {
    const sessRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'arbiter@onze-ci.local', role: 'admin' }),
      }),
      env,
    )
    const { accessToken } = await sessRes.json()
    const post = (body) =>
      handleAdminGovernancePost(
        new Request('http://localhost/api/admin/governance', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        }),
        env,
      )

    // 1. Scan all 9 anomaly categories via Python scanner fixture
    const scanRes = await post({
      action: 'run_anomaly_scan',
      probeClubLabel: 'AS Plateau Test',
      includeAllCategoriesFixture: true,
    })
    assert.equal(scanRes.status, 200)
    const scanJson = await scanRes.json()
    const detectedCategories = new Set(scanJson.extra.categoriesDetected)
    for (const cat of ANOMALY_CATEGORIES) {
      assert.ok(detectedCategories.has(cat), `Missing anomaly category from Python scan: ${cat}`)
    }
    for (const anom of scanJson.state.anomalies) {
      assert.equal(anom.editorialValidated, false, 'Automatic detection must NEVER set editorialValidated=true')
      assert.equal(anom.requiresHumanValidation, true)
    }

    // 2. Human review requires justification and supports accept / reject / dismiss
    const openAnom = scanJson.state.anomalies.find((a) => a.proposalStatus === 'pending_review')
    assert.ok(openAnom)

    const shortReason = await post({
      action: 'review_anomaly',
      proposalId: openAnom.proposalId,
      decision: 'dismiss',
      justification: 'no',
    })
    assert.equal(shortReason.status, 400)

    const dismissRes = await post({
      action: 'review_anomaly',
      proposalId: openAnom.proposalId,
      decision: 'dismiss',
      justification: 'Anomalie classée sans suite après vérification humaine.',
    })
    assert.equal(dismissRes.status, 200)
    const dismissJson = await dismissRes.json()
    const reviewed = dismissJson.state.anomalies.find((a) => a.proposalId === openAnom.proposalId)
    assert.equal(reviewed.proposalStatus, 'dismissed')
    assert.equal(reviewed.editorialValidated, false)

    // 3. Audit log immutability via API (403) and repository saveStore guard (403)
    const updAudit = await post({
      action: 'update_audit',
      auditId: dismissJson.state.auditLogs[0].id,
      justification: 'Attempt to alter log',
    })
    assert.equal(updAudit.status, 403)

    const delAudit = await post({
      action: 'delete_audit',
      auditId: dismissJson.state.auditLogs[0].id,
    })
    assert.equal(delAudit.status, 403)

    const repo = new LocalGovernanceRepository(env)
    const store = await repo.loadStore()
    store.auditLogs.pop()
    await assert.rejects(() => repo.saveStore(store), (err) => err && err.statusCode === 403)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.19: match arbitration guards reject invalid scores, missing source fallback, unknown->finished auto-conversion, and J2/J5 mutation', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p319-match-'))
  const env = createCleanLocalEnv(path.join(tmpDir, 'governance.json'))

  try {
    const sessRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'arbiter@onze-ci.local', role: 'admin' }),
      }),
      env,
    )
    const { accessToken } = await sessRes.json()
    const post = (body) =>
      handleAdminGovernancePost(
        new Request('http://localhost/api/admin/governance', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
        }),
        env,
      )

    // 1. Protected matches J2 and J5 snapshot before tests
    const beforeState = await getAdminGovernanceState(env)
    const j2Before = beforeState.matches.find((m) => m.id === 'm-j2-asec-stella')
    const j5Before = beforeState.matches.find((m) => m.id === 'm-j5-sol-agboville')
    assert.equal(j2Before.homeScore, 0)
    assert.equal(j2Before.awayScore, 0)
    assert.equal(j2Before.status, 'finished')
    assert.equal(j2Before.validationStatus, 'validated')
    assert.equal(j5Before.homeScore, 1)
    assert.equal(j5Before.awayScore, 1)
    assert.equal(j5Before.validationStatus, 'pending')

    const j2Block = await post({
      action: 'arbitrate_match',
      matchId: 'm-j2-asec-stella',
      arbitrationAction: 'correct_score',
      homeScore: 2,
      awayScore: 0,
      matchStatus: 'finished',
      justification: 'Tentative modification interdite sur J2',
    })
    assert.equal(j2Block.status, 403)

    const j5Block = await post({
      action: 'arbitrate_match',
      matchId: 'm-j5-sol-agboville',
      arbitrationAction: 'accept_source',
      selectedSource: 'afad',
      matchStatus: 'finished',
      justification: 'Tentative modification interdite sur J5',
    })
    assert.equal(j5Block.status, 403)

    // 2. Non-integer or negative scores refused (400)
    for (const badScore of [1.5, -1, null, Number.NaN]) {
      const badRes = await post({
        action: 'arbitrate_match',
        matchId: 'm-j8-korhogo-rca',
        arbitrationAction: 'correct_score',
        homeScore: badScore,
        awayScore: 1,
        matchStatus: 'finished',
        justification: 'Test score invalide refusé côté serveur',
      })
      assert.equal(badRes.status, 400, `Expected 400 for invalid score ${String(badScore)}`)
    }

    // 3. Missing selectedSource MUST fail 404 (never silently fall back to sources[0])
    const missingSrcRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'accept_source',
      selectedSource: 'source-inexistante',
      matchStatus: 'finished',
      justification: 'Vérification absence de sélection silencieuse',
    })
    assert.equal(missingSrcRes.status, 404)

    // 4. Unknown status on J9 ISCA - FC Mouna MUST NEVER auto-convert unknown -> finished
    const unknownAutoRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j9-isca-mouna',
      arbitrationAction: 'accept_source',
      selectedSource: '10namic',
      matchStatus: 'unknown',
      justification: 'Vérification refus conversion automatique unknown vers finished',
    })
    assert.equal(unknownAutoRes.status, 400)

    const unknownOmittedRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j9-isca-mouna',
      arbitrationAction: 'accept_source',
      selectedSource: '10namic',
      justification: 'Statut non précisé ne doit pas convertir unknown en finished',
    })
    assert.equal(unknownOmittedRes.status, 400)

    // 5. Reject a source (`reject_source`) & request verification (`keep_pending`)
    const rejSrcRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'reject_source',
      selectedSource: '10namic',
      justification: 'Score 2-1 non confirmé par la feuille AFAD',
    })
    assert.equal(rejSrcRes.status, 200)
    const rejSrcJson = await rejSrcRes.json()
    const j8AfterRej = rejSrcJson.state.matches.find((m) => m.id === 'm-j8-korhogo-rca')
    assert.equal(j8AfterRej.sources.find((s) => s.source === '10namic').observationStatus, 'rejected')

    const verifyReqRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j9-isca-mouna',
      arbitrationAction: 'keep_pending',
      justification: 'Attente PV officiel de la commission des compétitions',
    })
    assert.equal(verifyReqRes.status, 200)
    const verifyJson = await verifyReqRes.json()
    const j9After = verifyJson.state.matches.find((m) => m.id === 'm-j9-isca-mouna')
    assert.equal(j9After.verificationRequested, true)
    assert.equal(j9After.validationStatus, 'pending')

    // 6. Verify audit entry records actor, action, target, date, justification, outcome
    const latestAudit = verifyJson.state.auditLogs[0]
    assert.equal(latestAudit.actorEmail, 'arbiter@onze-ci.local')
    assert.equal(latestAudit.action, 'arbitrate_match:keep_pending')
    assert.equal(latestAudit.targetId, 'match:2026-2027:j9:isca-vs-fc-mouna')
    assert.equal(latestAudit.outcome, 'success')
    assert.ok(latestAudit.createdAt)
    assert.ok(latestAudit.justification.includes('PV officiel'))

    // 7. Re-verify J2 & J5 completely untouched
    const finalState = await getAdminGovernanceState(env)
    const j2After = finalState.matches.find((m) => m.id === 'm-j2-asec-stella')
    const j5After = finalState.matches.find((m) => m.id === 'm-j5-sol-agboville')
    assert.equal(j2After.homeScore, 0)
    assert.equal(j2After.awayScore, 0)
    assert.equal(j2After.status, 'finished')
    assert.equal(j2After.validationStatus, 'validated')
    assert.equal(j5After.homeScore, 1)
    assert.equal(j5After.awayScore, 1)
    assert.equal(j5After.validationStatus, 'pending')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
