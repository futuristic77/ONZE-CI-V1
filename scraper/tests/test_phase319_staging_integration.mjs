import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  EXPECTED_STAGING_PROJECT_REF,
  FORBIDDEN_PRODUCTION_PROJECT_REF,
  authenticateSupabaseAdminRequest,
  resolveStrictStagingAuthConfig,
} from '../../src/lib/server/admin-auth.ts'
import {
  GovernanceError,
  createGovernanceRepository,
  executeAdminGovernanceActionWithRepo,
  getAdminGovernanceStateAsync,
  getAdminGovernanceStateWithRepo,
  getApprovedAliasesPayloadWithRepo,
} from '../../src/lib/server/admin-governance.ts'
import {
  BASELINE_CLUB_ALIASES,
  CANONICAL_CLUBS,
  normalizeAliasKey,
  resolveClubIdentity,
} from '../../src/lib/server/governance/canonical-aliases.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import { handleStagingStatusGet } from '../../src/routes/api.internal.staging-status.ts'

const VALID_STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-key-example',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging-publishable-key-example',
}

const ADMIN_ACTOR = {
  id: 'usr-admin-319',
  email: 'admin@onze-ci.ci',
  role: 'admin',
}

test('strict STAGING auth config rejects missing vars, invalid URLs, wrong project refs, and Production fallback', async () => {
  // 1. Only Production SUPABASE_* vars present -> MUST fail closed (no fallback!).
  const prodOnlyEnv = {
    SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
    SUPABASE_SERVICE_ROLE_KEY: 'prod-secret-key',
  }
  const prodOnlyCfg = resolveStrictStagingAuthConfig(prodOnlyEnv)
  assert.equal(prodOnlyCfg.ok, false)
  assert.equal(prodOnlyCfg.missing.length, 4)

  const prodOnlyAuth = await authenticateSupabaseAdminRequest(
    new Request('http://localhost/api/admin/governance', {
      headers: { Authorization: 'Bearer some-token' },
    }),
    prodOnlyEnv,
  )
  assert.equal(prodOnlyAuth.ok, false)
  assert.equal(prodOnlyAuth.status, 401)
  assert.equal(prodOnlyAuth.code, 'STAGING_CONFIG_MISSING')

  // 2. Production project ref placed inside STAGING_SUPABASE_URL -> 403 refusal.
  const targetedProd = resolveStrictStagingAuthConfig({
    ...VALID_STAGING_ENV,
    STAGING_SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
  })
  assert.equal(targetedProd.ok, false)
  assert.equal(targetedProd.productionViolation, true)
  assert.equal(targetedProd.status, 403)

  const targetedProdAuth = await authenticateSupabaseAdminRequest(
    new Request('http://localhost/api/admin/governance', {
      headers: { Authorization: 'Bearer some-token' },
    }),
    {
      ...VALID_STAGING_ENV,
      STAGING_SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
    },
  )
  assert.equal(targetedProdAuth.ok, false)
  assert.equal(targetedProdAuth.status, 403)
  assert.equal(targetedProdAuth.code, 'PRODUCTION_TARGET_REFUSED')

  // 3. Matching Production service key -> 403 refusal.
  const reusedKey = resolveStrictStagingAuthConfig({
    ...VALID_STAGING_ENV,
    SUPABASE_SERVICE_ROLE_KEY: VALID_STAGING_ENV.STAGING_SUPABASE_SERVICE_ROLE_KEY,
  })
  assert.equal(reusedKey.ok, false)
  assert.equal(reusedKey.productionViolation, true)

  // 4. Unexpected third-party Supabase project ref -> refused.
  const wrongRef = resolveStrictStagingAuthConfig({
    ...VALID_STAGING_ENV,
    STAGING_SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co',
  })
  assert.equal(wrongRef.ok, false)
  assert.equal(wrongRef.productionViolation, false)

  // 5. Insecure PostgreSQL sslmode -> refused.
  const insecureDsn = resolveStrictStagingAuthConfig({
    ...VALID_STAGING_ENV,
    STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=disable`,
  })
  assert.equal(insecureDsn.ok, false)

  // 6. Loopback URL without explicit mock opt-in -> refused.
  const loopbackNoFlag = resolveStrictStagingAuthConfig({
    ...VALID_STAGING_ENV,
    STAGING_SUPABASE_URL: 'http://127.0.0.1:54321',
  })
  assert.equal(loopbackNoFlag.ok, false)

  // 7. Valid isolated STAGING config -> ok.
  const valid = resolveStrictStagingAuthConfig(VALID_STAGING_ENV)
  assert.equal(valid.ok, true)
  assert.equal(valid.projectRef, EXPECTED_STAGING_PROJECT_REF)
  assert.equal(valid.isLocalMock, false)

  // 8. ONZE_ADMIN_STORAGE_MODE=staging with missing vars -> throws 503, NEVER falls back to sandbox.
  await assert.rejects(
    () => getAdminGovernanceStateAsync({ ONZE_ADMIN_STORAGE_MODE: 'staging' }),
    (err) => err instanceof GovernanceError && err.statusCode === 503,
  )
  assert.throws(
    () => createGovernanceRepository({ ONZE_ADMIN_STORAGE_MODE: 'staging' }),
    (err) => err instanceof GovernanceError && err.statusCode === 503,
  )
})

test('internal staging-status route returns 401 unauthenticated and 403 non-admin (never boolean 401 masking)', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    const url = String(input)
    if (url.endsWith('/auth/v1/user')) {
      return new Response(
        JSON.stringify({
          id: 'usr-reader-1',
          email: 'reader@onze-ci.ci',
          app_metadata: { role: 'reader' },
          user_metadata: { role: 'admin' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    return new Response('not found', { status: 404 })
  }

  try {
    const unauth = await handleStagingStatusGet(
      new Request('http://localhost/api/internal/staging-status'),
      VALID_STAGING_ENV,
    )
    assert.equal(unauth.status, 401)

    const futureExp = Math.floor(Date.now() / 1000) + 3600
    const encode = (obj) => Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url')
    const readerJwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({
      iss: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co/auth/v1`,
      ref: EXPECTED_STAGING_PROJECT_REF,
      role: 'authenticated',
      exp: futureExp,
    })}.sig_mock`

    const nonAdmin = await handleStagingStatusGet(
      new Request('http://localhost/api/internal/staging-status', {
        headers: { Authorization: `Bearer ${readerJwt}` },
      }),
      VALID_STAGING_ENV,
    )
    assert.equal(nonAdmin.status, 403)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('StagingSupabaseGovernanceRepository handles reads, controlled writes, RLS 403, 409 conflicts, network errors, and J2/J5 locks', async () => {
  const writes = []
  const state = {
    clubs: [
      { canonical_slug: 'sol-fc', official_name: 'SOL FC', short_name: 'SOL FC', city: 'Abobo', stadium: 'Champroux', is_active: true },
      { canonical_slug: 'asec-mimosas', official_name: 'ASEC Mimosas', short_name: 'ASEC', city: 'Abidjan', stadium: 'Felicia', is_active: true },
      { canonical_slug: 'stella-club', official_name: 'Stella Club', short_name: 'STELLA', city: 'Abidjan', stadium: 'Champroux', is_active: true },
      { canonical_slug: 'es-agboville', official_name: 'ES Agboville', short_name: 'AGBOVILLE', city: 'Agboville', stadium: 'Agboville', is_active: true },
      { canonical_slug: 'co-korhogo', official_name: 'CO Korhogo', short_name: 'KORHOGO', city: 'Korhogo', stadium: 'Korhogo', is_active: true },
      { canonical_slug: 'rca', official_name: 'RCA', short_name: 'RCA', city: 'Abidjan', stadium: 'Champroux', is_active: true },
    ],
    aliases: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        canonical_slug: 'sol-fc',
        raw_alias: "Stars Olympic Football Club d'Abobo",
        normalized_alias: 'stars olympic football club dabobo',
        provenance: 'afad',
        source_sample: 'fiche J5',
        validation_status: 'proposed',
        confidence: 0.96,
        decided_by: null,
        decided_at: null,
        deactivated_at: null,
        deactivation_reason: null,
        created_at: '2026-12-19T12:00:00Z',
      },
    ],
    anomalies: [],
    decisions: [],
    audits: [],
    aliasHistory: [],
    matches: [
      {
        id: 'm-j2',
        source: 'asec',
        url: 'https://www.asec.ci/season/results',
        collected_at: '2026-12-19T10:00:00Z',
        season: '2026-2027',
        validation_status: 'validated',
        dedupe_key: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
        matchday: 2,
        home_club_slug: 'asec-mimosas',
        home_club_name: 'ASEC Mimosas',
        away_club_slug: 'stella-club',
        away_club_name: 'Stella Club',
        kickoff_time_label: '16:00 GMT',
        status: 'finished',
        home_score: 0,
        away_score: 0,
        venue: 'Ebimpé',
      },
      {
        id: 'm-j5',
        source: '10namic',
        url: 'https://10namic.ci/competitions/ligue-1',
        collected_at: '2026-12-19T10:00:00Z',
        season: '2026-2027',
        validation_status: 'pending',
        dedupe_key: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
        matchday: 5,
        home_club_slug: 'sol-fc',
        home_club_name: 'SOL FC',
        away_club_slug: 'es-agboville',
        away_club_name: 'ES Agboville',
        kickoff_time_label: '15:30 GMT',
        status: 'finished',
        home_score: 1,
        away_score: 1,
        venue: 'Champroux',
      },
      {
        id: 'm-j8',
        source: '10namic',
        url: 'https://10namic.ci/competitions/ligue-1',
        collected_at: '2026-12-19T10:00:00Z',
        season: '2026-2027',
        validation_status: 'divergent',
        dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
        matchday: 8,
        home_club_slug: 'co-korhogo',
        home_club_name: 'CO Korhogo',
        away_club_slug: 'rca',
        away_club_name: 'RCA',
        kickoff_time_label: '15:30 GMT',
        status: 'finished',
        home_score: 2,
        away_score: 1,
        venue: 'Korhogo',
      },
    ],
  }

  let mockFailureMode = null
  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(url)
    assert.equal(parsed.hostname, `${EXPECTED_STAGING_PROJECT_REF}.supabase.co`)
    assert.equal(init.headers?.apikey, VALID_STAGING_ENV.STAGING_SUPABASE_SERVICE_ROLE_KEY)

    if (mockFailureMode === 'network') {
      throw new TypeError('fetch failed: connection refused')
    }
    if (mockFailureMode === 'rls_403') {
      return new Response(JSON.stringify({ message: 'permission denied' }), { status: 403 })
    }
    if (mockFailureMode === 'conflict_409') {
      return new Response(JSON.stringify({ code: '23505', message: 'duplicate key value' }), { status: 409 })
    }
    if (mockFailureMode === 'missing_table') {
      return new Response(JSON.stringify({ message: 'relation not found' }), { status: 404 })
    }

    const method = (init.method || 'GET').toUpperCase()
    const pathName = parsed.pathname.replace('/rest/v1/', '')

    if (method === 'GET') {
      if (pathName === 'admin_club_identities') return new Response(JSON.stringify(state.clubs), { status: 200 })
      if (pathName === 'admin_club_aliases') return new Response(JSON.stringify(state.aliases), { status: 200 })
      if (pathName === 'admin_anomaly_proposals') return new Response(JSON.stringify(state.anomalies), { status: 200 })
      if (pathName === 'admin_editorial_decisions') return new Response(JSON.stringify(state.decisions), { status: 200 })
      if (pathName === 'admin_audit_logs') return new Response(JSON.stringify(state.audits), { status: 200 })
      if (pathName === 'ingest_staging_matches') return new Response(JSON.stringify(state.matches), { status: 200 })
      if (pathName === 'ingest_staging_players') return new Response(JSON.stringify([]), { status: 200 })
      if (pathName === 'ingest_discrepancies') return new Response(JSON.stringify([]), { status: 200 })
      if (pathName === 'ingest_error_logs') return new Response(JSON.stringify([]), { status: 200 })
    }

    if (pathName === 'rpc/get_approved_club_aliases') {
      const approved = state.aliases
        .filter((a) => a.validation_status === 'approved')
        .map((a) => ({
          normalized_alias: a.normalized_alias,
          raw_alias: a.raw_alias,
          canonical_slug: a.canonical_slug,
          official_name: 'SOL FC',
          short_name: 'SOL FC',
          provenance: a.provenance,
          decided_at: a.decided_at,
        }))
      return new Response(JSON.stringify(approved), { status: 200 })
    }

    const body = init.body ? JSON.parse(String(init.body)) : null
    writes.push({ method, pathName, body })

    if (method === 'PATCH' && pathName === 'admin_club_aliases') {
      const targetId = parsed.searchParams.get('id')?.replace('eq.', '')
      const row = state.aliases.find((a) => a.id === targetId)
      if (row) {
        Object.assign(row, body)
        return new Response(JSON.stringify([row]), { status: 200 })
      }
      return new Response(JSON.stringify([]), { status: 200 })
    }
    if (method === 'POST' && pathName === 'admin_club_alias_history') {
      state.aliasHistory.push(body)
      return new Response(null, { status: 204 })
    }
    if (method === 'POST' && pathName === 'admin_audit_logs') {
      state.audits.unshift({ ...body, id: `aud-${state.audits.length + 1}`, created_at: '2026-12-19T12:05:00Z' })
      return new Response(null, { status: 204 })
    }
    if (method === 'POST' && pathName === 'admin_editorial_decisions') {
      state.decisions.unshift(body)
      return new Response(null, { status: 204 })
    }
    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(VALID_STAGING_ENV, { fetchImpl: mockFetch })

  // 1. Initial load exposes proposed alias, J2 validated, J5 pending, environmentMode = staging_supabase.
  const initialState = await getAdminGovernanceStateWithRepo(repo)
  assert.equal(initialState.environmentMode, 'staging_supabase')
  assert.equal(initialState.stagingWritesDisabled, false)
  assert.equal(initialState.productionWritesDisabled, true)
  assert.equal(initialState.matches.find((m) => m.id === 'm-j2').phase317Protected, true)
  assert.equal(initialState.matches.find((m) => m.id === 'm-j5').phase317Protected, true)

  // Before approval, get_approved_club_aliases does NOT return proposed SOL FC alias.
  const beforeApproved = await getApprovedAliasesPayloadWithRepo(repo)
  assert.equal(beforeApproved.count, 0)

  // 2. Validate alias writes PATCH + alias_history + audit log (environment='staging').
  const valRes = await executeAdminGovernanceActionWithRepo(
    repo,
    {
      action: 'validate_alias',
      aliasId: '11111111-1111-4111-8111-111111111111',
      justification: 'Preuve fiche match AFAD J5 confirmée',
    },
    ADMIN_ACTOR,
    VALID_STAGING_ENV,
  )
  assert.equal(valRes.ok, true)
  assert.equal(state.aliasHistory.length, 1)
  assert.equal(state.aliasHistory[0].action, 'approved')
  assert.equal(state.audits[0].environment, 'staging')

  const afterApproved = await getApprovedAliasesPayloadWithRepo(repo)
  assert.equal(afterApproved.count, 1)
  assert.equal(afterApproved.aliases[0].normalized_alias, 'stars olympic football club dabobo')

  // 3. J2 and J5 protected invariants refuse mutation with 403.
  await assert.rejects(
    () =>
      executeAdminGovernanceActionWithRepo(
        repo,
        {
          action: 'arbitrate_match',
          matchId: 'm-j2',
          arbitrationAction: 'correct_score',
          homeScore: 1,
          awayScore: 1,
          justification: 'Tentative interdite sur J2',
        },
        ADMIN_ACTOR,
        VALID_STAGING_ENV,
      ),
    (err) => err instanceof GovernanceError && err.statusCode === 403,
  )

  await assert.rejects(
    () =>
      executeAdminGovernanceActionWithRepo(
        repo,
        {
          action: 'arbitrate_match',
          matchId: 'm-j5',
          arbitrationAction: 'accept_source',
          selectedSource: '10namic',
          justification: 'Tentative interdite sur J5',
        },
        ADMIN_ACTOR,
        VALID_STAGING_ENV,
      ),
    (err) => err instanceof GovernanceError && err.statusCode === 403,
  )

  // 4. Non-protected J8 arbitration inserts editorial decision + audit log.
  const arbRes = await executeAdminGovernanceActionWithRepo(
    repo,
    {
      action: 'arbitrate_match',
      matchId: 'm-j8',
      arbitrationAction: 'correct_score',
      homeScore: 1,
      awayScore: 1,
      justification: 'Confirmation fiche officielle J8 CO Korhogo - RCA',
    },
    ADMIN_ACTOR,
    VALID_STAGING_ENV,
  )
  assert.equal(arbRes.ok, true)
  assert.equal(state.decisions.length, 1)
  assert.equal(state.decisions[0].set_validated, true)
  assert.equal(state.decisions[0].dedupe_key, 'match:2026-2027:j8:co-korhogo-vs-rca')

  // 5. Network failure -> explicit 503 (zero silent fallback to sandbox).
  mockFailureMode = 'network'
  await assert.rejects(
    () => repo.loadStore(),
    (err) => err instanceof GovernanceError && err.statusCode === 503,
  )

  // 6. RLS 403 -> explicit 403.
  mockFailureMode = 'rls_403'
  await assert.rejects(
    () => repo.loadStore(),
    (err) => err instanceof GovernanceError && err.statusCode === 403,
  )

  // 7. Missing migration table 404 -> explicit 503.
  mockFailureMode = 'missing_table'
  await assert.rejects(
    () => repo.loadStore(),
    (err) => err instanceof GovernanceError && err.statusCode === 503,
  )

  // 8. Unique collision 409 -> explicit 409.
  mockFailureMode = 'conflict_409'
  await assert.rejects(
    () =>
      repo.insertAlias(
        {
          id: 'al-dup',
          canonicalSlug: 'asec-mimosas',
          rawAlias: "Stars Olympic Football Club d'Abobo",
          normalizedAlias: 'stars olympic football club dabobo',
          provenance: 'test',
          sourceSample: null,
          validationStatus: 'proposed',
          confidence: 0.9,
          decidedBy: null,
          decidedAt: null,
          deactivatedAt: null,
          deactivationReason: null,
          createdAt: '2026-12-19T12:00:00Z',
        },
        {
          aliasId: 'al-dup',
          action: 'proposed',
          canonicalSlug: 'asec-mimosas',
          normalizedAlias: 'stars olympic football club dabobo',
          previousState: null,
          newState: null,
          actor: ADMIN_ACTOR,
          reason: 'test',
        },
        ADMIN_ACTOR,
        {
          action: 'add_alias',
          targetType: 'club_alias',
          targetId: 'al-dup',
          beforeState: null,
          afterState: null,
          justification: 'test',
        },
      ),
    (err) => err instanceof GovernanceError && err.statusCode === 409,
  )
})

test('TypeScript and Python canonical alias registries stay bit-for-bit aligned and separate proposed vs approved', () => {
  const pyOut = spawnSync(
    'python3',
    [
      '-c',
      [
        'import json',
        'from onze_scraper.canonical import CANONICAL_CLUBS, CLUB_ALIASES, strip_accents_and_punct',
        'samples = [',
        '  "Stars Olympic Football Club d\'Abobo",',
        '  "Stars Olympic Football Club d’Abobo",',
        '  "  stars   olympic - football club  dabobo  ",',
        '  "Racing Club d\'Abidjan",',
        '  "Académie de Football Amadou Diallo",',
        ']',
        'print(json.dumps({"clubs": sorted(CANONICAL_CLUBS.keys()), "aliases": CLUB_ALIASES, "norms": [strip_accents_and_punct(s) for s in samples]}))',
      ].join('\n'),
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, PYTHONPATH: path.resolve(process.cwd(), 'scraper') },
      encoding: 'utf-8',
    },
  )
  assert.equal(pyOut.status, 0, pyOut.stderr)
  const py = JSON.parse(pyOut.stdout)

  const tsClubSlugs = CANONICAL_CLUBS.map((c) => c.canonicalSlug).sort()
  assert.deepEqual(tsClubSlugs, py.clubs)
  assert.deepEqual(BASELINE_CLUB_ALIASES, py.aliases)

  const samples = [
    "Stars Olympic Football Club d'Abobo",
    'Stars Olympic Football Club d’Abobo',
    '  stars   olympic - football club  dabobo  ',
    "Racing Club d'Abidjan",
    'Académie de Football Amadou Diallo',
  ]
  assert.deepEqual(samples.map(normalizeAliasKey), py.norms)
  assert.equal(normalizeAliasKey("Stars Olympic Football Club d'Abobo"), 'stars olympic football club dabobo')

  // Proposed alias MUST NOT resolve as approved.
  const unresolved = resolveClubIdentity(
    CANONICAL_CLUBS,
    [
      {
        id: 'al-sol-3',
        canonicalSlug: 'sol-fc',
        rawAlias: "Stars Olympic Football Club d'Abobo",
        normalizedAlias: 'stars olympic football club dabobo',
        provenance: 'afad',
        sourceSample: null,
        validationStatus: 'proposed',
        confidence: 0.96,
        decidedBy: null,
        decidedAt: null,
        deactivatedAt: null,
        deactivationReason: null,
        createdAt: '2026-12-19T12:00:00Z',
      },
    ],
    "Stars Olympic Football Club d'Abobo",
  )
  assert.equal(unresolved.matched, false)
  assert.equal(unresolved.isPending, true)
})

test('sandbox corrupt JSON creates backup and check_staging_readonly does not write disk store', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-319-sandbox-'))
  const storePath = path.join(tmpDir, 'gov.json')
  try {
    fs.writeFileSync(storePath, '{corrupt-json', 'utf-8')
    const env = { ONZE_ADMIN_GOVERNANCE_PATH: storePath }
    const repo = createGovernanceRepository(env)
    const state = await getAdminGovernanceStateWithRepo(repo)
    assert.equal(state.clubs.length, 21)
    const files = fs.readdirSync(tmpDir)
    assert.ok(files.some((f) => f.includes('.corrupt.') && f.endsWith('.bak')))

    const beforeMtime = fs.statSync(storePath).mtimeMs
    const check = await executeAdminGovernanceActionWithRepo(
      repo,
      { action: 'check_staging_readonly' },
      ADMIN_ACTOR,
      env,
    )
    assert.equal(check.ok, true)
    assert.equal(fs.statSync(storePath).mtimeMs, beforeMtime)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
