import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF, FORBIDDEN_PRODUCTION_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import {
  createGovernanceRepository,
  resolveActivatedStagingRuntimeEnv,
  resolveAdminStorageMode,
} from '../../src/lib/server/admin-governance.ts'
import { redactSecrets } from '../../src/lib/server/python-scraper-bridge.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'

const STAGING_URL = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
const PROD_URL = `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`

test('resolveActivatedStagingRuntimeEnv activates staging + atomic RPCs only with verified STAGING and strong collector token', () => {
  const strongToken = crypto.randomBytes(32).toString('base64url')
  const validEnv = {
    STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
    STAGING_SUPABASE_URL: STAGING_URL,
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_staging_example_key',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging_example_key',
    ONZE_INTERNAL_COLLECTOR_TOKEN: strongToken,
  }

  // 1. Default raw env stays sandbox (safe unit-test invariant).
  assert.equal(resolveAdminStorageMode(validEnv), 'sandbox')

  // 2. Activated runtime helper promotes to staging + atomic RPCs when complete & strong.
  const activated = resolveActivatedStagingRuntimeEnv(validEnv)
  assert.equal(activated.ONZE_ADMIN_STORAGE_MODE, 'staging')
  assert.equal(activated.ONZE_ADMIN_USE_ATOMIC_RPCS, '1')
  assert.equal(resolveAdminStorageMode(activated), 'staging')

  const repo = createGovernanceRepository(activated)
  assert.ok(repo instanceof StagingSupabaseGovernanceRepository)
  assert.equal(repo.environmentMode, 'staging_supabase')
  assert.equal(repo.useAtomicRpcs, true)

  // 3. Explicit sandbox override is strictly respected.
  const forcedSandbox = resolveActivatedStagingRuntimeEnv({
    ...validEnv,
    ONZE_ADMIN_STORAGE_MODE: 'sandbox',
  })
  assert.equal(resolveAdminStorageMode(forcedSandbox), 'sandbox')

  // 4. Weak or missing collector token refuses auto-activation.
  const missingCollector = resolveActivatedStagingRuntimeEnv({
    ...validEnv,
    ONZE_INTERNAL_COLLECTOR_TOKEN: '',
  })
  assert.equal(resolveAdminStorageMode(missingCollector), 'sandbox')

  const weakCollector = resolveActivatedStagingRuntimeEnv({
    ...validEnv,
    ONZE_INTERNAL_COLLECTOR_TOKEN: 'changeme',
  })
  assert.equal(resolveAdminStorageMode(weakCollector), 'sandbox')

  // 5. Production URL collision refuses activation.
  const prodCollision = resolveActivatedStagingRuntimeEnv({
    ...validEnv,
    STAGING_SUPABASE_URL: PROD_URL,
  })
  assert.equal(resolveAdminStorageMode(prodCollision), 'sandbox')
})

test('redactSecrets suppresses STAGING_ADMIN_PASSWORD and collector token', () => {
  const env = {
    STAGING_ADMIN_PASSWORD: 'SuperSecretAdminPassword#2026',
    ONZE_INTERNAL_COLLECTOR_TOKEN: 'collector-token-super-secret-2026',
  }
  const msg = redactSecrets(
    `Auth failed with ${env.STAGING_ADMIN_PASSWORD} and token ${env.ONZE_INTERNAL_COLLECTOR_TOKEN}`,
    env,
  )
  assert.equal(msg.includes(env.STAGING_ADMIN_PASSWORD), false)
  assert.equal(msg.includes(env.ONZE_INTERNAL_COLLECTOR_TOKEN), false)
  assert.equal(msg.includes('[REDACTED_STAGING_ADMIN_PASSWORD]'), true)
  assert.equal(msg.includes('[REDACTED_ONZE_INTERNAL_COLLECTOR_TOKEN]'), true)
})
