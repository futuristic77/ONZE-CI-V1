import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import test from 'node:test'

import {
  assertBridgeStagingIsolation,
  buildPythonChildEnv,
  inspectStagingEnvBridge,
  redactSecrets,
  runReadOnlyStagingCheck,
  runStagingPipelineFromServer,
} from '../../src/lib/server/python-scraper-bridge.ts'

test('buildPythonChildEnv forwards STAGING_* keys and strips unrelated host secrets', () => {
  const source = {
    PATH: process.env.PATH,
    SUPABASE_URL: 'https://prodprojref12345.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'prod-service-key',
    NEXT_PUBLIC_SUPABASE_URL: 'https://prodprojref12345.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'prod-pub-key',
    STAGING_PG_DSN: 'postgresql://postgres:stg-pw@db.stagingref99999.supabase.co:5432/postgres',
    STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'stg-service-key',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'stg-pub-key',
    GEMINI_API_KEY: 'must-not-leak-to-python',
    UNRELATED_TOKEN: 'also-blocked',
  }

  const child = buildPythonChildEnv(source)
  assert.equal(child.STAGING_PG_DSN, source.STAGING_PG_DSN)
  assert.equal(child.STAGING_SUPABASE_URL, source.STAGING_SUPABASE_URL)
  assert.equal(child.STAGING_SUPABASE_SERVICE_ROLE_KEY, source.STAGING_SUPABASE_SERVICE_ROLE_KEY)
  assert.equal(child.STAGING_SUPABASE_PUBLISHABLE_KEY, source.STAGING_SUPABASE_PUBLISHABLE_KEY)
  assert.equal(child.NEXT_PUBLIC_SUPABASE_URL, source.NEXT_PUBLIC_SUPABASE_URL)
  assert.equal(child.GEMINI_API_KEY, undefined)
  assert.equal(child.UNRELATED_TOKEN, undefined)
})

test('redactSecrets scrubs STAGING keys, PG DSN passwords, Bearer tokens, and JWTs', () => {
  const env = {
    STAGING_PG_DSN: 'postgresql://postgres:SuperSecret99@db.stagingref99999.supabase.co:5432/postgres',
    STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'stg-secret-svc-key-123',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'stg-secret-pub-key-456',
  }

  const raw = [
    `dsn=${env.STAGING_PG_DSN}`,
    'other=postgresql://user_x:AnotherPw123@pooler.supabase.com:6543/postgres',
    `url=${env.STAGING_SUPABASE_URL}/rest/v1/ingest_runs`,
    `svc=${env.STAGING_SUPABASE_SERVICE_ROLE_KEY}`,
    'auth=Bearer tok_abc_123',
    'jwt=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.sig1234567890',
  ].join(' ')

  const scrubbed = redactSecrets(raw, env)
  assert.ok(!scrubbed.includes('SuperSecret99'))
  assert.ok(!scrubbed.includes('AnotherPw123'))
  assert.ok(!scrubbed.includes('stagingref99999.supabase.co'))
  assert.ok(!scrubbed.includes('stg-secret-svc-key-123'))
  assert.ok(!scrubbed.includes('tok_abc_123'))
  assert.ok(!scrubbed.includes('sig1234567890'))
})

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  SUPABASE_ROOT_2021_CA_SHA256,
  assertStrictStagingPgIsolation,
  buildStrictStagingPgSslConfig,
  loadVerifiedSupabaseRootCa,
  stripSslQueryParams,
} from '../../src/lib/server/staging-pg.ts'

test('runReadOnlyStagingCheck refuses production collision and succeeds read-only against mock STAGING', async () => {
  const serverScript = `
    const http = require('node:http');
    const tables = new Set([
      'ingest_runs','ingest_raw_snapshots','ingest_staging_clubs','ingest_staging_players',
      'ingest_staging_matches','ingest_staging_standings','ingest_discrepancies','ingest_error_logs'
    ]);
    const srv = http.createServer((req, res) => {
      const url = req.url || '/';
      if (url === '/auth/v1/user') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end('{"error":"Unauthorized"}');
        return;
      }
      const key = req.headers.apikey;
      if (url.startsWith('/rest/v1/rpc/')) {
        res.writeHead(key === 'stg-svc-secret' ? 200 : 403, { 'content-type': 'application/json' });
        res.end(key === 'stg-svc-secret' ? 'false' : '{"message":"denied"}');
        return;
      }
      const tbl = url.replace('/rest/v1/', '').split('?')[0];
      if (key !== 'stg-svc-secret') {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end('{"message":"RLS enforced"}');
        return;
      }
      if (!tables.has(tbl)) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{"code":"PGRST205"}');
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', 'content-range': '0-0/0' });
      res.end('[]');
    });
    srv.listen(0, '127.0.0.1', () => {
      process.stdout.write(String(srv.address().port) + '\\n');
    });
  `

  const mockProc = spawn('node', ['-e', serverScript], { stdio: ['ignore', 'pipe', 'pipe'] })
  const port = await new Promise((resolve, reject) => {
    let buf = ''
    mockProc.stdout.on('data', (chunk) => {
      buf += chunk.toString()
      if (buf.includes('\n')) resolve(Number(buf.trim()))
    })
    mockProc.once('error', reject)
  })

  try {
    const baseUrl = `http://127.0.0.1:${port}`

    // 1. Collision STAGING_SUPABASE_URL === SUPABASE_URL -> refused
    const blocked = runReadOnlyStagingCheck({
      PATH: process.env.PATH,
      SUPABASE_URL: baseUrl,
      SUPABASE_SERVICE_ROLE_KEY: 'prod-svc-secret',
      STAGING_SUPABASE_URL: baseUrl,
      STAGING_SUPABASE_SERVICE_ROLE_KEY: 'prod-svc-secret',
      STAGING_SUPABASE_PUBLISHABLE_KEY: 'stg-pub-secret',
    })
    assert.equal(blocked.staging_distinct_from_production, false)
    assert.equal(blocked.connection_ok, false)

    // 2. Distinct isolated STAGING -> Python receives STAGING_* and reads all 8 tables cleanly
    const ok = runReadOnlyStagingCheck({
      PATH: process.env.PATH,
      SUPABASE_URL: 'https://prodprojref12345.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'prod-svc-secret',
      STAGING_PG_DSN: 'postgresql://postgres:stg-pw@db.stagingref99999.supabase.co:5432/postgres',
      STAGING_SUPABASE_URL: baseUrl,
      STAGING_SUPABASE_SERVICE_ROLE_KEY: 'stg-svc-secret',
      STAGING_SUPABASE_PUBLISHABLE_KEY: 'stg-pub-secret',
    })
    assert.equal(ok.staging_distinct_from_production, true)
    assert.equal(ok.STAGING_SUPABASE_URL_configured, true)
    assert.equal(ok.STAGING_SUPABASE_SERVICE_ROLE_KEY_configured, true)
    assert.equal(ok.STAGING_SUPABASE_PUBLISHABLE_KEY_configured, true)
    assert.equal(ok.STAGING_PG_DSN_configured, true)
    assert.equal(ok.Python_environment_received, true)
    assert.equal(ok.env_loader_preserved_injected_secrets, true)
    assert.equal(ok.connection_ok, true)
    assert.equal(ok.migration_applied, true)
    assert.equal(ok.tables.length, 8)
    assert.equal(ok.blocking_reason, null)
    const serialized = JSON.stringify(ok)
    assert.ok(!serialized.includes('stg-svc-secret'))
    assert.ok(!serialized.includes('stg-pw'))
  } finally {
    mockProc.kill('SIGTERM')
  }
})

test('staging-pg enforces strict TLS with SHA-256 pinned Supabase Root 2021 CA and blocks downgrade/collision', () => {
  const caPem = loadVerifiedSupabaseRootCa()
  assert.ok(caPem.includes('BEGIN CERTIFICATE'))
  const actualSha = crypto.createHash('sha256').update(Buffer.from(caPem, 'utf-8')).digest('hex')
  assert.equal(actualSha, SUPABASE_ROOT_2021_CA_SHA256)

  const sslCfg = buildStrictStagingPgSslConfig('aws-0-eu-west-1.pooler.supabase.com')
  assert.equal(sslCfg.rejectUnauthorized, true)
  assert.equal(sslCfg.servername, 'aws-0-eu-west-1.pooler.supabase.com')
  assert.equal(typeof sslCfg.checkServerIdentity, 'function')
  assert.ok(Array.isArray(sslCfg.ca) && sslCfg.ca.length === 1)

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-ca-test-'))
  try {
    const tamperedPath = path.join(tmpDir, 'fake.crt')
    fs.writeFileSync(tamperedPath, '-----BEGIN CERTIFICATE-----\nFAKE\n-----END CERTIFICATE-----\n')
    assert.throws(() => loadVerifiedSupabaseRootCa(tamperedPath), /SHA-256 mismatch/)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  assert.throws(
    () =>
      assertStrictStagingPgIsolation({
        SUPABASE_URL: 'https://prodprojref12345.supabase.co',
        STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
        STAGING_PG_DSN:
          'postgresql://postgres.stagingref99999:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=disable',
      }),
    /Insecure STAGING_PG_DSN sslmode/,
  )

  assert.throws(
    () =>
      assertStrictStagingPgIsolation({
        SUPABASE_URL: 'https://prodprojref12345.supabase.co',
        STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
        STAGING_PG_DSN:
          'postgresql://postgres.prodprojref12345:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
      }),
    /Production Supabase project/,
  )

  const iso = assertStrictStagingPgIsolation({
    SUPABASE_URL: 'https://prodprojref12345.supabase.co',
    STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
    STAGING_PG_DSN:
      'postgresql://postgres.stagingref99999:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=verify-full&connect_timeout=10',
  })
  assert.equal(iso.stagingRef, 'stagingref99999')
  assert.equal(iso.pgHost, 'aws-0-eu-west-1.pooler.supabase.com')
  assert.equal(
    stripSslQueryParams('postgresql://u:p@h:5432/db?sslmode=require&connect_timeout=10'),
    'postgresql://u:p@h:5432/db?connect_timeout=10',
  )
})

test('inspectStagingEnvBridge transmits all 4 STAGING variables from Node to Python and blocks mismatches/writes without confirmation', () => {
  const validEnv = {
    PATH: process.env.PATH,
    SUPABASE_URL: 'https://prodprojref12345.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'prod-svc-secret',
    NEXT_PUBLIC_SUPABASE_URL: 'https://prodprojref12345.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'prod-pub-secret',
    STAGING_PG_DSN:
      'postgresql://postgres.stagingref99999:stg-pw-secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require',
    STAGING_SUPABASE_URL: 'https://stagingref99999.supabase.co',
    STAGING_SUPABASE_SERVICE_ROLE_KEY: 'stg-svc-secret',
    STAGING_SUPABASE_PUBLISHABLE_KEY: 'stg-pub-secret',
  }

  const report = inspectStagingEnvBridge(validEnv)
  assert.equal(report.ok, true)
  assert.equal(report.node.STAGING_PG_DSN, true)
  assert.equal(report.node.STAGING_SUPABASE_URL, true)
  assert.equal(report.node.STAGING_SUPABASE_SERVICE_ROLE_KEY, true)
  assert.equal(report.node.STAGING_SUPABASE_PUBLISHABLE_KEY, true)
  assert.equal(report.python.received_all_4, true)
  assert.equal(report.python.pg_ok, true)
  assert.equal(report.python.rest_ok, true)
  assert.equal(report.staging_ref, 'stagingref99999')
  assert.equal(report.prod_ref, 'prodprojref12345')
  assert.equal(report.staging_distinct_from_production, true)
  assert.deepEqual(report.isolation_errors, [])

  const serialized = JSON.stringify(report)
  assert.ok(!serialized.includes('stg-pw-secret'))
  assert.ok(!serialized.includes('stg-svc-secret'))
  assert.ok(!serialized.includes('prod-svc-secret'))

  // Mismatched pooler user ref vs STAGING_SUPABASE_URL ref -> refused by both Node & Python
  const mismatch = inspectStagingEnvBridge({
    ...validEnv,
    STAGING_PG_DSN:
      'postgresql://postgres.otherref11111:stg-pw-secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
  })
  assert.equal(mismatch.ok, false)
  assert.equal(mismatch.staging_distinct_from_production, false)
  assert.ok(mismatch.isolation_errors.some((e) => e.includes('does not match STAGING project ref')))

  // Production fallback refusal in runStagingPipelineFromServer
  const unconfirmedWrite = runStagingPipelineFromServer(
    { mode: 'write', season: '2025-2026', confirmIsolatedStaging: false },
    validEnv,
  )
  assert.equal(unconfirmedWrite.ok, false)
  assert.match(unconfirmedWrite.error ?? '', /confirmIsolatedStaging/)

  const prodCollisionWrite = runStagingPipelineFromServer(
    { mode: 'write', season: '2025-2026', confirmIsolatedStaging: true },
    {
      ...validEnv,
      STAGING_SUPABASE_URL: validEnv.SUPABASE_URL,
      STAGING_SUPABASE_SERVICE_ROLE_KEY: validEnv.SUPABASE_SERVICE_ROLE_KEY,
    },
  )
  assert.equal(prodCollisionWrite.ok, false)
  assert.match(prodCollisionWrite.error ?? '', /isolation failed/i)

  const directIso = assertBridgeStagingIsolation(validEnv)
  assert.equal(directIso.ok, true)
})


