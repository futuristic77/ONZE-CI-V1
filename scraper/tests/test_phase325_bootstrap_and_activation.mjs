import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { bootstrapFirstStagingAdmin } from '../../scripts/bootstrap-staging-admin.mjs'
import { EXPECTED_STAGING_PROJECT_REF, FORBIDDEN_PRODUCTION_PROJECT_REF, verifyCollectorOrAdminRequest } from '../../src/lib/server/admin-auth.ts'
import { handleAdminGovernanceGet } from '../../src/routes/api.admin.governance.ts'
import { handleApprovedAliasesGet } from '../../src/routes/api.internal.approved-aliases.ts'

const STAGING_URL = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
const PROD_URL = `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`

test('bootstrapFirstStagingAdmin creates only the first admin via app_metadata and auto-closes afterward', async () => {
  const users = []
  let writeCalls = 0

  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(url)
    const method = (init.method || 'GET').toUpperCase()
    assert.equal(parsed.hostname, `${EXPECTED_STAGING_PROJECT_REF}.supabase.co`)

    if (method === 'GET' && parsed.pathname === '/auth/v1/admin/users') {
      const page = Number(parsed.searchParams.get('page') || '1')
      const perPage = Number(parsed.searchParams.get('per_page') || '100')
      const slice = users.slice((page - 1) * perPage, page * perPage)
      return new Response(JSON.stringify({ users: slice }), { status: 200 })
    }

    if (method === 'POST' && parsed.pathname === '/auth/v1/admin/users') {
      writeCalls += 1
      const body = JSON.parse(String(init.body))
      assert.equal(body.email_confirm, true)
      assert.equal(body.app_metadata?.role, 'admin')
      assert.deepEqual(body.app_metadata?.roles, ['admin'])
      assert.equal(body.user_metadata, undefined)

      const created = {
        id: '00000000-0000-4000-8000-000000000001',
        email: body.email,
        email_confirmed_at: '2026-12-20T12:40:00Z',
        app_metadata: body.app_metadata,
        user_metadata: {},
      }
      users.push(created)
      return new Response(JSON.stringify(created), { status: 201 })
    }

    if (method === 'GET' && parsed.pathname.startsWith('/auth/v1/admin/users/')) {
      const id = decodeURIComponent(parsed.pathname.split('/').pop() || '')
      const found = users.find((u) => u.id === id)
      return found
        ? new Response(JSON.stringify(found), { status: 200 })
        : new Response(JSON.stringify({ message: 'not found' }), { status: 404 })
    }

    if (method === 'PUT') {
      writeCalls += 1
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 404 })
  }

  const baseEnv = {
    STAGING_SUPABASE_URL: STAGING_URL,
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-key-example',
  }

  // 1. Missing credentials -> 400 MISSING_VARIABLES (never invents defaults).
  const missingRes = await bootstrapFirstStagingAdmin(baseEnv, { fetchImpl: mockFetch })
  assert.equal(missingRes.ok, false)
  assert.equal(missingRes.code, 'MISSING_VARIABLES')

  // 2. Production URL -> 403 PRODUCTION_REFUSED.
  const prodRes = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_SUPABASE_URL: PROD_URL,
      STAGING_ADMIN_EMAIL: 'first-admin@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'StrongStagingPassword#2026',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(prodRes.ok, false)
  assert.equal(prodRes.code, 'PRODUCTION_REFUSED')

  // 3. Weak password -> 400 WEAK_PASSWORD.
  const weakRes = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_ADMIN_EMAIL: 'first-admin@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'short',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(weakRes.ok, false)
  assert.equal(weakRes.code, 'WEAK_PASSWORD')

  // 4. Valid first admin creation -> 201 created_first_admin_and_closed.
  const createdRes = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_ADMIN_EMAIL: 'first-admin@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'StrongStagingPassword#2026',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(createdRes.ok, true)
  assert.equal(createdRes.code, 'created_first_admin_and_closed')
  assert.equal(createdRes.bootstrapClosed, true)
  assert.equal(writeCalls, 1)

  // 5. Re-running with SAME first admin email -> idempotent closed without extra writes.
  const idempotentRes = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_ADMIN_EMAIL: 'first-admin@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'StrongStagingPassword#2026',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(idempotentRes.ok, true)
  assert.equal(idempotentRes.code, 'already_initialized_bootstrap_closed')
  assert.equal(writeCalls, 1)

  // 6. Attempting to create a SECOND admin -> 409 BOOTSTRAP_CLOSED_ADMIN_EXISTS.
  const secondAdminRes = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_ADMIN_EMAIL: 'second-admin@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'AnotherStrongPassword#2026',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(secondAdminRes.ok, false)
  assert.equal(secondAdminRes.status, 409)
  assert.equal(secondAdminRes.code, 'BOOTSTRAP_CLOSED_ADMIN_EXISTS')
  assert.equal(secondAdminRes.bootstrapClosed, true)
  assert.equal(writeCalls, 1)

  // 7. Paginated detection: admin on page 2 (user #105) still locks bootstrap.
  users.length = 0
  for (let i = 0; i < 104; i += 1) {
    users.push({
      id: `usr-reader-${i}`,
      email: `reader${i}@onze-ci.ci`,
      app_metadata: { role: 'reader' },
    })
  }
  users.push({
    id: 'usr-page2-admin',
    email: 'page2-admin@onze-ci.ci',
    app_metadata: { roles: ['admin'] },
  })
  const page2Blocked = await bootstrapFirstStagingAdmin(
    {
      ...baseEnv,
      STAGING_ADMIN_EMAIL: 'attacker@onze-ci.ci',
      STAGING_ADMIN_PASSWORD: 'AnotherStrongPassword#2026',
    },
    { fetchImpl: mockFetch },
  )
  assert.equal(page2Blocked.ok, false)
  assert.equal(page2Blocked.status, 409)
  assert.equal(page2Blocked.code, 'BOOTSTRAP_CLOSED_ADMIN_EXISTS')
})

test('collector token verification rejects weak/wrong tokens and accepts 256-bit CSPRNG token only on internal endpoint', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-325-collector-'))
  const storePath = path.join(tmpDir, 'sandbox.json')
  const strongRandomToken = crypto.randomBytes(32).toString('base64url')

  const baseEnv = {
    STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
    STAGING_SUPABASE_URL: STAGING_URL,
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-example',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging-publishable-example',
    ONZE_ADMIN_GOVERNANCE_PATH: storePath,
  }

  try {
    // 1. Wrong collector header -> 401 INVALID_COLLECTOR_TOKEN
    const wrongRes = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': 'wrong-token-value-123456' },
      }),
      { ...baseEnv, ONZE_INTERNAL_COLLECTOR_TOKEN: strongRandomToken },
    )
    assert.equal(wrongRes.status, 401)
    assert.equal((await wrongRes.json()).code, 'INVALID_COLLECTOR_TOKEN')

    // 2. Weak/short configured server token (< 16 chars) -> refused fail-closed even if matched
    const weakServerTokenAuth = await verifyCollectorOrAdminRequest(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': 'changeme' },
      }),
      { ...baseEnv, ONZE_INTERNAL_COLLECTOR_TOKEN: 'changeme' },
    )
    assert.equal(weakServerTokenAuth.ok, false)
    assert.equal(weakServerTokenAuth.status, 401)

    // 3. Valid CSPRNG 256-bit collector token -> 200 on /api/internal/approved-aliases
    const validRes = await handleApprovedAliasesGet(
      new Request('http://localhost/api/internal/approved-aliases', {
        headers: { 'x-onze-collector-token': strongRandomToken },
      }),
      { ...baseEnv, ONZE_INTERNAL_COLLECTOR_TOKEN: strongRandomToken },
    )
    assert.equal(validRes.status, 200)
    const body = await validRes.json()
    assert.equal(body.season, '2026-2027')
    assert.ok(Array.isArray(body.aliases))

    // 4. Collector token CANNOT access /api/admin/governance
    const adminDenied = await handleAdminGovernanceGet(
      new Request('http://localhost/api/admin/governance', {
        headers: { 'x-onze-collector-token': strongRandomToken },
      }),
      { ...baseEnv, ONZE_INTERNAL_COLLECTOR_TOKEN: strongRandomToken },
    )
    assert.equal(adminDenied.status, 401)

    // 5. No public admin signup in browser workspace component
    const workspaceSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/admin/admin-workspace.tsx'),
      'utf-8',
    )
    assert.equal(workspaceSrc.includes('signUp('), false)
    assert.equal(workspaceSrc.includes('createUser('), false)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
