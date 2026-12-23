import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { authenticateSupabaseAdminRequest, verifySupabaseAdminRequest } from '../../src/lib/server/admin-auth.ts'
import { getAdminGovernanceState } from '../../src/lib/server/admin-governance.ts'
import { handleAdminGovernanceGet, handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleApprovedAliasesGet } from '../../src/routes/api.internal.approved-aliases.ts'

async function startMockSupabaseAuthServer() {
  const script = `
    const http = require('node:http');
    const srv = http.createServer((req, res) => {
      if (req.url === '/auth/v1/user') {
        const auth = req.headers.authorization || '';
        const apikey = req.headers.apikey || '';
        if (apikey !== 'srv-role-secret') {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end('{"error":"invalid apikey"}');
          return;
        }
        if (auth === 'Bearer jwt-admin') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            id: 'usr-admin-1',
            email: 'admin@onze-ci.ci',
            app_metadata: { role: 'admin', roles: ['admin'] },
            user_metadata: {}
          }));
          return;
        }
        if (auth === 'Bearer jwt-spoofed') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            id: 'usr-spoof-2',
            email: 'spoof@onze-ci.ci',
            app_metadata: { role: 'reader' },
            user_metadata: { role: 'admin', roles: ['admin'] }
          }));
          return;
        }
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":"invalid token"}');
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

test('admin auth and API permissions enforce fail-closed 401/403 and block user_metadata spoofing', async () => {
  const { proc, baseUrl } = await startMockSupabaseAuthServer()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-admin-auth-'))
  const env = {
    ...process.env,
    ONZE_ALLOW_LOCAL_MOCK_AUTH: '1',
    STAGING_PG_DSN: 'postgresql://postgres.rolpapzbszmfdhrfqkfy:testpass@127.0.0.1:5432/postgres?sslmode=require',
    STAGING_SUPABASE_URL: baseUrl,
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'srv-role-secret',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'pub-role-staging-key',
    ONZE_INTERNAL_COLLECTOR_TOKEN: 'collector-secret-xyz',
    ONZE_ADMIN_GOVERNANCE_PATH: path.join(tmpDir, 'gov.json'),
  }

  try {
    // 1. Missing token -> 401
    const unauthRes = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance'),
      env,
    )
    assert.equal(unauthRes.status, 401)
    assert.equal(await verifySupabaseAdminRequest(new Request('http://localhost/api/admin/governance'), env), false)

    // 2. Spoofed user_metadata.role = admin -> 403
    const spoofReq = new Request('http://localhost/api/admin/governance', {
      headers: { Authorization: 'Bearer jwt-spoofed' },
    })
    const spoofRes = await handleAdminGovernanceGet(spoofReq, env)
    assert.equal(spoofRes.status, 403)
    const spoofPost = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt-spoofed', 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'validate_alias', aliasId: 'al-sol-3' }),
      }),
      env,
    )
    assert.equal(spoofPost.status, 403)

    // 3. Valid app_metadata admin -> 200
    const adminAuth = await authenticateSupabaseAdminRequest(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: 'Bearer jwt-admin' },
      }),
      env,
    )
    assert.equal(adminAuth.ok, true)
    assert.equal(adminAuth.status, 200)
    assert.equal(adminAuth.actor?.email, 'admin@onze-ci.ci')

    const adminGet = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { Authorization: 'Bearer jwt-admin' },
      }),
      env,
    )
    assert.equal(adminGet.status, 200)
    const getBody = await adminGet.json()
    assert.equal(getBody.ok, true)
    assert.equal(getBody.state.stagingWritesDisabled, true)
    assert.equal(getBody.state.productionWritesDisabled, true)
    assert.ok(!JSON.stringify(getBody).includes('srv-role-secret'))

    // 4. Internal collector approved-aliases endpoint checks collector token & admin JWT
    const unauthAlias = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases'),
      env,
    )
    assert.equal(unauthAlias.status, 401)

    const collectorAlias = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': 'collector-secret-xyz' },
      }),
      env,
    )
    assert.equal(collectorAlias.status, 200)
    const aliasJson = await collectorAlias.json()
    assert.ok(aliasJson.count >= 20)
  } finally {
    proc.kill('SIGTERM')
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('alias management validates sol-fc proposal, blocks collisions, preserves history, and protects J2/J5 invariants', async () => {
  const { proc, baseUrl } = await startMockSupabaseAuthServer()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-admin-gov-'))
  const env = {
    ...process.env,
    ONZE_ALLOW_LOCAL_MOCK_AUTH: '1',
    STAGING_PG_DSN: 'postgresql://postgres.rolpapzbszmfdhrfqkfy:testpass@127.0.0.1:5432/postgres?sslmode=require',
    STAGING_SUPABASE_URL: baseUrl,
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'srv-role-secret',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'pub-role-staging-key',
    ONZE_INTERNAL_COLLECTOR_TOKEN: 'collector-secret-xyz',
    ONZE_ADMIN_GOVERNANCE_PATH: path.join(tmpDir, 'gov.json'),
  }

  const post = (body) =>
    handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: { Authorization: 'Bearer jwt-admin', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      env,
    )

  try {
    // 1. Validate `stars olympic football club dabobo → sol-fc`
    const valRes = await post({
      action: 'validate_alias',
      aliasId: 'al-sol-3',
      justification: 'Preuve AFAD fiche J5 confirmée',
    })
    assert.equal(valRes.status, 200)
    const valJson = await valRes.json()
    const sol3 = valJson.state.aliases.find((a) => a.id === 'al-sol-3')
    assert.equal(sol3.validationStatus, 'approved')
    assert.equal(sol3.normalizedAlias, 'stars olympic football club dabobo')

    // Confirm internal collector endpoint now includes `stars olympic football club dabobo`
    const collectorRes = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': 'collector-secret-xyz' },
      }),
      env,
    )
    const collectorJson = await collectorRes.json()
    assert.ok(
      collectorJson.aliases.some(
        (a) => a.normalized_alias === 'stars olympic football club dabobo' && a.canonical_slug === 'sol-fc',
      ),
    )

    // 2. Collision guard: adding an existing alias of SOL FC to ASEC Mimosas -> 409 Conflict
    const collRes = await post({
      action: 'add_alias',
      canonicalSlug: 'asec-mimosas',
      rawAlias: "Stars Olympic Football Club d'Abobo",
      provenance: 'test',
    })
    assert.equal(collRes.status, 409)
    const collJson = await collRes.json()
    assert.equal(collJson.details.collisionTargetSlug, 'sol-fc')

    // 3. Auto-merge of two canonical clubs -> strictly refused (400)
    const mergeRes = await post({
      action: 'merge_clubs',
      sourceSlug: 'sol-fc',
      targetSlug: 'asec-mimosas',
    })
    assert.equal(mergeRes.status, 400)

    // 4. Historical deactivation preserves trace instead of deleting approved alias
    const delApproved = await post({
      action: 'delete_alias',
      aliasId: 'al-sol-2',
      justification: 'Test conservation historique',
    })
    assert.equal(delApproved.status, 200)
    const afterDel = await getAdminGovernanceState(env)
    const sol2 = afterDel.aliases.find((a) => a.id === 'al-sol-2')
    assert.equal(sol2.validationStatus, 'deactivated')

    // 5. Phase 3.17 invariants J2 (0-0 validated) & J5 (1-1 pending) cannot be mutated
    const j2Initial = afterDel.matches.find((m) => m.id === 'm-j2-asec-stella')
    assert.equal(j2Initial.homeScore, 0)
    assert.equal(j2Initial.awayScore, 0)
    assert.equal(j2Initial.status, 'finished')
    assert.equal(j2Initial.validationStatus, 'validated')

    const j5Initial = afterDel.matches.find((m) => m.id === 'm-j5-sol-agboville')
    assert.equal(j5Initial.homeScore, 1)
    assert.equal(j5Initial.awayScore, 1)
    assert.equal(j5Initial.validationStatus, 'pending')

    const j5Block = await post({
      action: 'arbitrate_match',
      matchId: 'm-j5-sol-agboville',
      arbitrationAction: 'correct_score',
      homeScore: 1,
      awayScore: 2,
      justification: 'Tentative interdite pendant Phase 3.17',
    })
    assert.equal(j5Block.status, 403)

    // 6. Non-protected divergent match (J8 CO Korhogo - RCA) requires justification and records history
    const noJustRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'accept_source',
      selectedSource: '10namic',
      justification: 'ok',
    })
    assert.equal(noJustRes.status, 400)

    const standingsAutoRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'correct_score',
      homeScore: 2,
      awayScore: 1,
      derivedFromStandingsOnly: true,
      justification: 'Validation automatique calcul classement interdite',
    })
    assert.equal(standingsAutoRes.status, 400)

    const arbOkRes = await post({
      action: 'arbitrate_match',
      matchId: 'm-j8-korhogo-rca',
      arbitrationAction: 'accept_source',
      selectedSource: 'afad',
      justification: 'Confirmé par la fiche officielle AFAD Plateau J8',
    })
    assert.equal(arbOkRes.status, 200)
    const arbJson = await arbOkRes.json()
    const j8 = arbJson.state.matches.find((m) => m.id === 'm-j8-korhogo-rca')
    assert.equal(j8.homeScore, 1)
    assert.equal(j8.awayScore, 1)
    assert.equal(j8.validationStatus, 'validated')
    assert.equal(j8.versionHistory.length, 2)
    assert.equal(j8.priorDecisions.length, 1)

    // 7. Python anomaly scanner integration
    const scanRes = await post({
      action: 'run_anomaly_scan',
      probeClubLabel: 'AS Plateau Mystère',
    })
    assert.equal(scanRes.status, 200)
    const scanJson = await scanRes.json()
    assert.ok(scanJson.extra.detectedCount >= 3)
  } finally {
    proc.kill('SIGTERM')
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
