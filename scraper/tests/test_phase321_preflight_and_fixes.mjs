import assert from 'node:assert/strict'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import { executeAdminGovernanceActionWithRepo } from '../../src/lib/server/governance/governance-service.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import { resolveStagingAdminBrowserConfig } from '../../src/lib/supabase/staging-admin-client.ts'
import { handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'

const STAGING_URL = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
const VALID_STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: STAGING_URL,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging-service-role-example',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_staging_only_example',
}
const ADMIN_ACTOR = { id: 'usr-admin-321', email: 'admin321@onze-ci.ci', role: 'admin' }

test('Phase 3.21: modern opaque sb_publishable_ key works with STAGING URL while sb_secret_ is blocked', () => {
  const ok = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_modern_key_example',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.projectRef, EXPECTED_STAGING_PROJECT_REF)

  const blocked = resolveStagingAdminBrowserConfig({
    NEXT_PUBLIC_STAGING_SUPABASE_URL: STAGING_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_modern_key_example',
  })
  assert.equal(blocked.ok, false)
})

test('Phase 3.21: POST /api/admin/governance returns structured error code on 401/403', async () => {
  const res = await handleAdminGovernancePost(
    new Request('http://localhost/api/admin/governance', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'check_staging_readonly' }),
    }),
    VALID_STAGING_ENV,
  )
  assert.equal(res.status, 401)
  const body = await res.json()
  assert.equal(body.ok, false)
  assert.equal(body.code, 'MISSING_BEARER_TOKEN')
})

test('Phase 3.21: run_anomaly_scan deduplicates semantically against PostgreSQL UUID rows in STAGING mode', async () => {
  const insertedPayloads = []
  let existingAnomalies = []

  const mockFetch = async (url, init = {}) => {
    const parsed = new URL(url)
    const resource = parsed.pathname.replace('/rest/v1/', '')
    const method = (init.method ?? 'GET').toUpperCase()

    if (method === 'GET') {
      if (resource === 'admin_anomaly_proposals') {
        return new Response(JSON.stringify(existingAnomalies), { status: 200 })
      }
      if (resource === 'admin_club_identities') {
        return new Response(
          JSON.stringify([
            { canonical_slug: 'sol-fc', official_name: 'SOL FC', short_name: 'SOL FC', city: 'Abobo', stadium: 'Champroux', is_active: true },
          ]),
          { status: 200 },
        )
      }
      return new Response(JSON.stringify([]), { status: 200 })
    }

    if (method === 'POST' && resource === 'admin_anomaly_proposals') {
      const rows = JSON.parse(String(init.body))
      insertedPayloads.push(rows)
      // Simulate PostgreSQL generating random UUIDs (different from Python deterministic proposal_id!).
      existingAnomalies = rows.map((r, i) => ({
        ...r,
        id: `99999999-9999-4999-8999-99999999990${i}`,
        detected_at: '2026-12-19T15:30:00Z',
      }))
      return new Response(null, { status: 204 })
    }

    if (method === 'POST' && resource === 'admin_audit_logs') {
      return new Response(null, { status: 204 })
    }

    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(VALID_STAGING_ENV, { fetchImpl: mockFetch })

  const first = await executeAdminGovernanceActionWithRepo(
    repo,
    { action: 'run_anomaly_scan', probeClubLabel: 'Club Inconnu Phase321' },
    ADMIN_ACTOR,
    VALID_STAGING_ENV,
  )
  assert.ok(first.extra.newlyQueuedCount > 0)
  assert.equal(insertedPayloads.length, 1)

  // Second run MUST detect zero new anomalies even though PostgreSQL replaced proposalId with UUIDs!
  const second = await executeAdminGovernanceActionWithRepo(
    repo,
    { action: 'run_anomaly_scan', probeClubLabel: 'Club Inconnu Phase321' },
    ADMIN_ACTOR,
    VALID_STAGING_ENV,
  )
  assert.equal(second.extra.newlyQueuedCount, 0)
  assert.equal(insertedPayloads.length, 1)
})

test('Phase 3.21: arbitrate_match computes nextVersion with Math.max when versionHistory is newest-first', async () => {
  const capturedMatches = []
  const fakeRepo = {
    mode: 'staging',
    environment: 'staging',
    environmentMode: 'staging_supabase',
    stagingWritesDisabled: false,
    async loadStore() {
      return {
        version: 1,
        season: '2026-2027',
        clubs: [],
        aliases: [],
        anomalies: [],
        players: [],
        sources: [],
        auditLogs: [],
        lastDryRunSummary: null,
        matches: [
          {
            id: 'm-j8',
            season: '2026-2027',
            matchday: 8,
            dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
            homeSlug: 'co-korhogo',
            homeName: 'CO Korhogo',
            awaySlug: 'rca',
            awayName: 'RCA',
            kickoffLabel: '15:30 GMT',
            venue: 'Korhogo',
            status: 'finished',
            homeScore: 2,
            awayScore: 1,
            validationStatus: 'divergent',
            hasDiscrepancy: true,
            discrepancySummary: 'test',
            phase317Protected: false,
            protectionNotice: null,
            sources: [],
            // Newest-first order as returned by StagingSupabaseGovernanceRepository (`decided_at.desc`).
            versionHistory: [
              { version: 3, updatedAt: '2026-12-19T12:00:00Z', actor: 'a', status: 'finished', homeScore: 2, awayScore: 1, validationStatus: 'pending', note: 'v3' },
              { version: 2, updatedAt: '2026-12-18T12:00:00Z', actor: 'a', status: 'finished', homeScore: 1, awayScore: 1, validationStatus: 'pending', note: 'v2' },
              { version: 1, updatedAt: '2026-12-17T12:00:00Z', actor: 'a', status: 'finished', homeScore: 0, awayScore: 0, validationStatus: 'pending', note: 'v1' },
            ],
            priorDecisions: [],
          },
        ],
      }
    },
    async loadApprovedAliases() {
      return { season: '2026-2027', aliases: [] }
    },
    async insertAlias(a) { return a },
    async updateAlias(a) { return a },
    async deleteDraftAlias() {},
    async upsertAnomalies() {},
    async updateAnomalyReview() {},
    async recordMatchArbitration(updatedMatch) {
      capturedMatches.push(updatedMatch)
    },
    async recordDryRunSummary() {},
  }

  await executeAdminGovernanceActionWithRepo(
    fakeRepo,
    {
      action: 'arbitrate_match',
      matchId: 'm-j8',
      arbitrationAction: 'correct_score',
      homeScore: 1,
      awayScore: 1,
      justification: 'Arbitrage officiel de vérification de version',
    },
    ADMIN_ACTOR,
    VALID_STAGING_ENV,
  )
  assert.equal(capturedMatches.length, 1)
  const latest = capturedMatches[0].versionHistory.at(-1)
  assert.equal(latest.version, 4)
})
