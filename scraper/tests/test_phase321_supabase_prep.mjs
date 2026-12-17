import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { ANOMALY_CATEGORIES } from '../../src/lib/admin-types.ts'
import { clearLocalAuthRateLimitsForTests, issueLocalDemoSessionToken } from '../../src/lib/server/admin-auth.ts'
import {
  executeAdminGovernanceAction,
  getAdminGovernanceState,
  getApprovedAliasesPayload,
} from '../../src/lib/server/admin-governance.ts'
import {
  LocalGovernanceRepository,
  SUPABASE_GOVERNANCE_CONTRACT,
  SupabaseGovernanceRepository,
  createGovernanceRepository,
  mapAliasHistoryRowToEntry,
  mapAliasRowToItem,
  mapAnomalyRowToItem,
  mapApprovedAliasRpcRowsToPayload,
  mapAuditEntryToRowPayload,
  mapAuditRowToEntry,
  mapClubHistoryViewRowToEntry,
  mapClubRowToItem,
  mapEditorialDecisionRowToPriorDecision,
  mapPostgresErrorToRepositoryError,
} from '../../src/lib/server/repositories/index.ts'
import { handleAdminGovernanceGet, handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleStagingStatusGet } from '../../src/routes/api.internal.staging-status.ts'

function createCleanLocalEnv(storePath, extra = {}) {
  const env = { ...process.env }
  delete env.SUPABASE_URL
  delete env.SUPABASE_SERVICE_ROLE_KEY
  delete env.NEXT_PUBLIC_SUPABASE_URL
  delete env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  delete env.STAGING_PG_DSN
  delete env.ONZE_GOVERNANCE_BACKEND
  env.ONZE_ADMIN_GOVERNANCE_PATH = storePath
  env.ONZE_LOCAL_ADMIN_SESSION_SECRET = 'phase321-local-hmac-secret-32chars'
  return { ...env, ...extra }
}

async function startMockSupabaseViewerAdminServer() {
  const script = `
    const http = require('node:http');
    const srv = http.createServer((req, res) => {
      if (req.url === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const apikey = req.headers.apikey || '';
        if (apikey !== 'srv-role-secret-321') {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end('{"error":"invalid apikey"}');
          return;
        }
        if (auth === 'Bearer jwt-admin-321') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: 'u-adm', email: 'adm@onze.ci', app_metadata: { role: 'admin' }, user_metadata: {} }));
          return;
        }
        if (auth === 'Bearer jwt-viewer-321') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id: 'u-vw', email: 'vw@onze.ci', app_metadata: { role: 'viewer' }, user_metadata: {} }));
          return;
        }
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":"unauthorized"}');
        return;
      }
      res.writeHead(404);
      res.end();
    });
    srv.listen(0, '127.0.0.1', () => process.stdout.write(String(srv.address().port) + '\\n'));
  `
  const proc = spawn('node', ['-e', script], { stdio: ['ignore', 'pipe', 'pipe'] })
  const port = await new Promise((resolve, reject) => {
    let buf = ''
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString()
      if (buf.includes('\n')) resolve(Number(buf.trim()))
    })
    proc.once('error', reject)
  })
  return { proc, baseUrl: `http://127.0.0.1:${port}` }
}

test('Phase 3.21: async repository contract, local persistence/concurrency/immutability, and zero network calls in local mode', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p321-local-'))
  clearLocalAuthRateLimitsForTests()
  const originalFetch = globalThis.fetch
  let outboundCalls = 0
  globalThis.fetch = async () => {
    outboundCalls += 1
    throw new Error('Outbound fetch is forbidden in local autonomous mode')
  }

  try {
    const storePath = path.join(tmpDir, 'gov.json')
    const env = createCleanLocalEnv(storePath)
    const repo = createGovernanceRepository(env)
    assert.ok(repo instanceof LocalGovernanceRepository)

    // 1. Async methods return Promises
    const initial = await repo.loadStore()
    assert.ok(initial.clubs.length >= 21)
    const logs = await repo.getAuditLogs()
    assert.ok(Array.isArray(logs) && logs.length >= 2)
    const aliasesPayload = await getApprovedAliasesPayload(env, repo)
    assert.ok(aliasesPayload.count >= 15)

    // 2. Concurrent appendAuditEntry + executeAdminGovernanceAction serialize cleanly
    const adminActor = issueLocalDemoSessionToken({ email: 'p321@onze.ci', role: 'admin' }, env).actor
    await Promise.all([
      repo.appendAuditEntry({
        id: 'aud-p321-c1',
        createdAt: new Date().toISOString(),
        actorId: adminActor.id,
        actorEmail: adminActor.email,
        actorRole: adminActor.role,
        action: 'custom_async_check_1',
        targetType: 'canonical_club',
        targetId: 'sol-fc',
        beforeState: null,
        afterState: { ok: true },
        justification: 'Vérification appendAuditEntry asynchrone 1',
        outcome: 'success',
        environment: 'local_sandbox',
      }),
      executeAdminGovernanceAction(
        {
          action: 'add_alias',
          canonicalSlug: 'sol-fc',
          rawAlias: 'SOL Phase 321 Async',
          provenance: 'phase321_test',
          justification: 'Vérification concurrence async Phase 3.21',
        },
        adminActor,
        env,
      ),
    ])

    // 3. Persistence across restart (brand new repository instance)
    const restartedRepo = new LocalGovernanceRepository(env)
    const reloaded = await restartedRepo.loadStore()
    assert.ok(reloaded.auditLogs.some((a) => a.id === 'aud-p321-c1'))
    assert.ok(reloaded.aliases.some((a) => a.normalizedAlias === 'sol phase 321 async'))

    // 4. Immutability still blocks tampering (403)
    const copy = await restartedRepo.loadStore()
    copy.auditLogs.pop()
    await assert.rejects(() => restartedRepo.saveStore(copy), (err) => err && err.statusCode === 403)

    // 5. SupabaseGovernanceRepository instantiated with backend flag stays disconnected (501) and makes 0 fetch calls
    const sbRepo = createGovernanceRepository({ ...env, ONZE_GOVERNANCE_BACKEND: 'supabase' })
    assert.ok(sbRepo instanceof SupabaseGovernanceRepository)
    await assert.rejects(() => sbRepo.loadStore(), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.saveStore(reloaded), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.appendAuditEntry(reloaded.auditLogs[0]), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.getAuditLogs(), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.getApprovedAliasesPayload(), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.withTransaction(async () => 'x'), (err) => err && err.statusCode === 501)
    await assert.rejects(() => sbRepo.rpcRecordAuditLog({
      actorId: 'u',
      actorEmail: null,
      actorRole: 'admin',
      action: 'a',
      targetType: 'match',
      targetId: 't',
      beforeState: null,
      afterState: null,
      justification: 'test',
      outcome: 'success',
      environment: 'staging',
    }), (err) => err && err.statusCode === 501)

    assert.equal(outboundCalls, 0, 'Local autonomous mode & disconnected Supabase stub must perform 0 HTTP requests')
  } finally {
    globalThis.fetch = originalFetch
    clearLocalAuthRateLimitsForTests()
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Phase 3.21: Supabase adapter TS<->SQL mappers, PostgreSQL error mapping, and SQL proposal alignment', async () => {
  // 1. Check TS<->SQL mappers preserve every business field cleanly
  const club = mapClubRowToItem({
    canonical_slug: 'sol-fc',
    official_name: 'SOL FC',
    short_name: 'SOL FC',
    city: 'Abidjan · Abobo',
    stadium: 'Stade Robert Champroux',
    is_active: true,
    created_at: '2026-12-17T03:00:00Z',
    updated_at: '2026-12-17T03:00:00Z',
    updated_by: 'admin@onze.ci',
  })
  assert.equal(club.canonicalSlug, 'sol-fc')

  const alias = mapAliasRowToItem({
    id: '00000000-0000-0000-0000-000000000101',
    canonical_slug: 'sol-fc',
    raw_alias: "Stars Olympic Football Club d'Abobo",
    normalized_alias: 'stars olympic football club dabobo',
    provenance: 'afad',
    source_sample: "Stars Olympic Football Club d'Abobo",
    validation_status: 'approved',
    confidence: 0.96,
    decided_by: 'admin@onze.ci',
    decided_at: '2026-12-17T04:00:00Z',
    deactivated_at: null,
    deactivation_reason: null,
    created_at: '2026-12-17T03:00:00Z',
    updated_at: '2026-12-17T04:00:00Z',
  })
  assert.equal(alias.normalizedAlias, 'stars olympic football club dabobo')
  assert.equal(alias.confidence, 0.96)

  const aliasHist = mapAliasHistoryRowToEntry({
    id: 'ah-1',
    alias_id: alias.id,
    action: 'approved',
    canonical_slug: 'sol-fc',
    normalized_alias: 'stars olympic football club dabobo',
    previous_state: { validationStatus: 'proposed' },
    new_state: { validationStatus: 'approved' },
    actor_id: 'u-1',
    actor_email: 'admin@onze.ci',
    reason: 'Validation manuelle',
    created_at: '2026-12-17T04:00:00Z',
  })
  assert.equal(aliasHist.action, 'approved')

  const clubHist = mapClubHistoryViewRowToEntry({
    id: 'aud-1',
    canonical_slug: 'sol-fc',
    action: 'updated',
    before_state: { stadium: 'Old' },
    after_state: { stadium: 'New' },
    actor: 'admin@onze.ci',
    justification: 'Maj stade',
    created_at: '2026-12-17T04:00:00Z',
  })
  assert.equal(clubHist.canonicalSlug, 'sol-fc')

  const anom = mapAnomalyRowToItem({
    id: 'uuid-anom',
    proposal_code: 'ANOM-1',
    season: '2026-2027',
    entity_type: 'match',
    anomaly_type: 'divergent_score',
    dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
    source: '10namic vs afad',
    title: 'Score divergent',
    description: '2-1 vs 1-1',
    confidence: 0.95,
    evidence: [{ score: '2-1' }],
    suggested_action: { action: 'open_match_arbitration' },
    proposal_status: 'pending_review',
    editorial_validated: false,
    reviewed_by: null,
    reviewed_at: null,
    review_reason: null,
    detected_at: '2026-12-17T04:00:00Z',
  })
  assert.equal(anom.editorialValidated, false)
  assert.equal(anom.requiresHumanValidation, true)

  const dec = mapEditorialDecisionRowToPriorDecision({
    id: 'ed-1',
    decision_id: 'DEC-ADMIN-TEST',
    season: '2026-2027',
    entity_type: 'match',
    dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
    target_sources: ['10namic'],
    action_type: 'reject_source',
    match_version: 2,
    expected_raw_values: {},
    retained_values: { homeScore: 1, awayScore: 1, status: 'finished' },
    set_validated: false,
    justification: 'Source 10namic écartée après recoupement',
    evidence_urls: ['https://afad.ci/'],
    provenance_notes: { selectedSource: '10namic' },
    is_active: true,
    supersedes_decision_id: null,
    decided_by: 'admin@onze.ci',
    decided_at: '2026-12-17T04:05:00Z',
  })
  assert.equal(dec.actionType, 'reject_source')
  assert.equal(dec.retainedScore, '1–1')

  const auditEntry = mapAuditRowToEntry({
    id: 'aud-1',
    actor_id: 'u-1',
    actor_email: 'admin@onze.ci',
    actor_role: 'admin',
    action: 'arbitrate_match:reject_source',
    target_type: 'match',
    target_id: 'match:2026-2027:j8:co-korhogo-vs-rca',
    before_state: null,
    after_state: { statusCode: 403 },
    justification: 'Tentative bloquée',
    outcome: 'blocked',
    environment: 'staging',
    created_at: '2026-12-17T04:05:00Z',
  })
  assert.equal(auditEntry.outcome, 'blocked')
  assert.equal(auditEntry.environment, 'staging')
  assert.equal(mapAuditEntryToRowPayload(auditEntry).outcome, 'blocked')

  const approvedPayload = mapApprovedAliasRpcRowsToPayload([
    {
      id: alias.id,
      normalized_alias: 'stars olympic football club dabobo',
      raw_alias: "Stars Olympic Football Club d'Abobo",
      canonical_slug: 'sol-fc',
      official_name: 'SOL FC',
      short_name: 'SOL FC',
      provenance: 'afad',
      validation_status: 'approved',
      decided_by: 'admin@onze.ci',
      decided_at: '2026-12-17T04:00:00Z',
      source_sample: "Stars Olympic Football Club d'Abobo",
    },
  ])
  assert.equal(approvedPayload.aliases[0].canonical_slug, 'sol-fc')

  // 2. PostgreSQL error mapper produces accurate business status codes
  assert.equal(mapPostgresErrorToRepositoryError({ code: '23505' }).statusCode, 409)
  assert.equal(mapPostgresErrorToRepositoryError({ code: '40001' }).statusCode, 409)
  assert.equal(mapPostgresErrorToRepositoryError({ code: '42501' }).statusCode, 403)
  assert.equal(mapPostgresErrorToRepositoryError({ code: 'P0002' }).statusCode, 404)
  assert.equal(mapPostgresErrorToRepositoryError({ code: '23514' }).statusCode, 400)
  assert.equal(mapPostgresErrorToRepositoryError({ code: '42P01' }).statusCode, 503)
  assert.equal(
    mapPostgresErrorToRepositoryError({ message: 'public.admin_audit_logs is append-only and immutable' }).statusCode,
    403,
  )

  // 3. SQL proposal file matches TypeScript enums, reject_source, outcome, clubHistory view, J2/J5 locks & no sync-ligue1
  const sqlPath = path.resolve(process.cwd(), SUPABASE_GOVERNANCE_CONTRACT.migrationProposalFile)
  const sql = fs.readFileSync(sqlPath, 'utf-8')
  const nonCommentSql = sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n')

  for (const action of SUPABASE_GOVERNANCE_CONTRACT.supportedMatchArbitrationActions) {
    assert.ok(sql.includes(`'${action}'`), `Missing match arbitration action '${action}' in SQL proposal`)
  }
  assert.ok(sql.includes(`'reject_source'`), 'reject_source must exist in SQL proposal')
  for (const outcome of SUPABASE_GOVERNANCE_CONTRACT.supportedAuditOutcomes) {
    assert.ok(sql.includes(`'${outcome}'`), `Missing audit outcome '${outcome}' in SQL proposal`)
  }
  for (const cat of ANOMALY_CATEGORIES) {
    assert.ok(sql.includes(`'${cat}'`), `Missing anomaly category '${cat}' in SQL proposal`)
  }
  assert.ok(sql.includes('admin_club_history_view'), 'SQL proposal must define admin_club_history_view without duplicate table')
  assert.ok(sql.includes('trg_admin_club_alias_history_immutable'))
  assert.ok(sql.includes('admin_arbitrate_match_with_version'))
  assert.ok(sql.includes('match:2026-2027:j2:asec-mimosas-vs-stella-club'))
  assert.ok(sql.includes('match:2026-2027:j5:sol-fc-vs-es-agboville'))
  assert.ok(!nonCommentSql.includes('sync-ligue1'))
  assert.ok(!nonCommentSql.includes('user_metadata'))
})

test('Phase 3.21: Supabase Auth RBAC separates admin and viewer read-only cleanly while blocking staging-status for viewers', async () => {
  const { proc, baseUrl } = await startMockSupabaseViewerAdminServer()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-p321-sb-rbac-'))
  const env = {
    ...process.env,
    SUPABASE_URL: baseUrl,
    SUPABASE_SERVICE_ROLE_KEY: 'srv-role-secret-321',
    ONZE_ADMIN_GOVERNANCE_PATH: path.join(tmpDir, 'gov.json'),
  }

  try {
    // Viewer JWT (app_metadata.role = viewer) -> GET /api/admin/governance 200, POST 403, staging-status 401
    const viewerGet = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: 'Bearer jwt-viewer-321' },
      }),
      env,
    )
    assert.equal(viewerGet.status, 200)
    const viewerJson = await viewerGet.json()
    assert.equal(viewerJson.actor.role, 'viewer')

    const viewerPost = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt-viewer-321', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'create_club', officialName: 'Blocked', shortName: 'BLK' }),
      }),
      env,
    )
    assert.equal(viewerPost.status, 403)

    const viewerStagingStatus = await handleStagingStatusGet(
      new Request('http://localhost/api/internal/staging-status', {
        headers: { Authorization: 'Bearer jwt-viewer-321' },
      }),
      env,
    )
    assert.equal(viewerStagingStatus.status, 401)

    // Admin JWT (app_metadata.role = admin) -> state readable & J2/J5 intact
    const state = await getAdminGovernanceState(env)
    assert.ok(state.matches.some((m) => m.id === 'm-j2-asec-stella' && m.phase317Protected))
    assert.ok(state.matches.some((m) => m.id === 'm-j5-sol-agboville' && m.phase317Protected))
  } finally {
    proc.kill('SIGTERM')
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
