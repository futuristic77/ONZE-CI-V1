import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import { getAdminGovernanceStateWithRepo } from '../../src/lib/server/governance/governance-service.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import { handleAdminGovernanceGet } from '../../src/routes/api.admin.governance.ts'
import { handlePublicPlayersGet } from '../../src/routes/api.players.ts'

const STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging_service_key_test_328',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging_pub_key_test_328',
  ONZE_ADMIN_USE_ATOMIC_RPCS: '1',
}

test('Phase 3.28 StagingSupabaseGovernanceRepository maps real ingest_runs, ingest_raw_snapshots, and standings without fake telemetry', async () => {
  const fetchMock = async (url) => {
    if (url.includes('admin_club_identities')) {
      return new Response(
        JSON.stringify([
          { canonical_slug: 'asec-mimosas', official_name: 'ASEC Mimosas', short_name: 'ASEC', city: 'Abidjan', stadium: 'FHB', is_active: true },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_matches')) {
      return new Response(
        JSON.stringify([
          {
            id: 'm1',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            collected_at: '2026-12-21T10:00:00Z',
            season: '2026-2027',
            validation_status: 'validated',
            dedupe_key: 'match:2026-2027:j1:asec-vs-afad',
            matchday: 1,
            home_club_slug: 'asec-mimosas',
            home_club_name: 'ASEC Mimosas',
            away_club_slug: 'afad-plateau',
            away_club_name: 'AFAD Plateau',
            kickoff_time_label: '16:00',
            status: 'finished',
            home_score: 1,
            away_score: 0,
            venue: 'FHB',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_players')) {
      return new Response(
        JSON.stringify([
          {
            id: 'p1',
            source: 'afad',
            url: 'https://afad.ci/equipe/',
            season: '2026-2027',
            validation_status: 'validated',
            dedupe_key: 'player:2026-2027:afad-plateau:kone',
            club_slug: 'afad-plateau',
            club_name: 'AFAD Plateau',
            club_ownership_verified: true,
            ownership_note: 'afad.ci/equipe',
            full_name: 'Koné Test',
            position_label: 'Milieu',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_standings')) {
      return new Response(
        JSON.stringify([
          { id: 'st1', source: '10namic', season: '2026-2027', validation_status: 'validated' },
          { id: 'st2', source: 'afad', season: '2026-2027', validation_status: 'validated' },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_discrepancies')) {
      return new Response(
        JSON.stringify([
          {
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-rca',
            entity_type: 'match',
            field_name: 'home_score',
            primary_source: '10namic',
            primary_value: '2',
            secondary_source: 'afad',
            secondary_value: '1',
            resolution_status: 'open',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_error_logs')) {
      return new Response(
        JSON.stringify([
          {
            source: 'fifciv',
            url: 'https://www.fifciv.com/robots.txt',
            stage: 'robots',
            error_type: 'RobotsHTTP500',
            error_message: 'HTTP 500 on robots.txt — fail closed',
            occurred_at: '2026-12-21T11:00:00Z',
          },
          {
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            stage: 'reconcile',
            error_type: 'EditorialArbitrationApplied',
            error_message: 'Decision J2 applied',
            occurred_at: '2026-12-21T10:30:00Z',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_runs')) {
      return new Response(
        JSON.stringify([
          {
            id: 'run-328',
            source: '10namic,afad',
            season: '2026-2027',
            provider_mode: 'scraper',
            status: 'completed_with_warnings',
            started_at: '2026-12-21T10:59:00Z',
            finished_at: '2026-12-21T11:00:05Z',
            raw_snapshots_count: 2,
            staged_records_count: 4,
            discrepancies_count: 1,
            errors_count: 1,
            metadata: {
              source_outcomes: {
                '10namic': { status: 'success', duration_ms: 482.5, http_status: 200, robots_allowed: true },
                afad: { status: 'partial', duration_ms: 1520.0, http_status: 200, robots_allowed: true },
              },
            },
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_raw_snapshots')) {
      return new Response(
        JSON.stringify([
          {
            id: 'snap-10n',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            season: '2026-2027',
            http_status: 200,
            collected_at: '2026-12-21T11:00:00Z',
          },
          {
            id: 'snap-afad',
            source: 'afad',
            url: 'https://afad.ci/equipe/',
            season: '2026-2027',
            http_status: 200,
            collected_at: '2026-12-21T11:00:02Z',
          },
        ]),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(STAGING_ENV, { fetchImpl: fetchMock })
  const state = await getAdminGovernanceStateWithRepo(repo)

  assert.equal(state.recentRuns?.length, 1)
  assert.equal(state.recentRuns?.[0]?.id, 'run-328')
  assert.equal(state.recentRuns?.[0]?.rawSnapshotsCount, 2)

  const src10 = state.sources.find((s) => s.source === '10namic')
  assert.equal(src10?.lastHttpStatus, 200)
  assert.equal(src10?.observationsCount, 2) // 1 match + 1 standing
  assert.equal(src10?.discrepanciesCount, 1)
  assert.equal(src10?.errorsCount, 0) // EditorialArbitrationApplied excluded from operational failures
  assert.equal(src10?.lastDurationMs, 482.5)
  assert.equal(src10?.healthStatus, 'warning') // due to 1 open discrepancy

  const srcAfad = state.sources.find((s) => s.source === 'afad')
  assert.equal(srcAfad?.observationsCount, 2) // 1 player + 1 standing
  assert.equal(srcAfad?.discrepanciesCount, 1)
  assert.equal(srcAfad?.lastDurationMs, 1520.0)

  const srcFif = state.sources.find((s) => s.source === 'fifciv')
  assert.equal(srcFif?.healthStatus, 'blocked')
  assert.equal(srcFif?.robotsAllowed, false)
  assert.equal(srcFif?.lastHttpStatus, null) // Never fabricated when no snapshot exists

  const srcApi = state.sources.find((s) => s.source === 'api_football')
  assert.equal(srcApi?.healthStatus, 'warning')
  assert.equal(srcApi?.observationsCount, 0)
  assert.equal(srcApi?.lastDurationMs, null)
})

test('Phase 3.28 supervision UI includes recentRuns and telemetry without anti-slop regressions', () => {
  const srcPath = path.resolve(process.cwd(), 'src/components/admin/anomalies-players-sources-audit.tsx')
  const src = fs.readFileSync(srcPath, 'utf-8')
  assert.ok(src.includes('Journal des exécutions récentes'))
  assert.ok(src.includes('src.observationsCount'))
  assert.ok(src.includes('src.discrepanciesCount'))
  assert.ok(src.includes('src.errorsCount'))
  assert.ok(src.includes('src.lastDurationMs'))
  assert.equal(/border-l-4/.test(src), false)
  assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(src), false)
})

test('Phase 3.28 API endpoints enforce auth fail-closed and exclude quarantined players from public players API', async () => {
  const unauthRes = await handleAdminGovernanceGet(new Request('http://localhost:3000/api/admin/governance'), STAGING_ENV)
  assert.equal(unauthRes.status, 401)
  const unauthJson = await unauthRes.json()
  assert.equal(unauthJson.ok, false)

  const pubRes = await handlePublicPlayersGet(new Request('http://localhost:3000/api/players?season=2026-2027'), {
    ONZE_ADMIN_STORAGE_MODE: 'sandbox',
  })
  assert.equal(pubRes.status, 200)
  const pubJson = await pubRes.json()
  assert.equal(pubJson.ok, true)
  assert.equal(pubJson.provenance?.quarantinedExcluded, true)
  assert.ok(Array.isArray(pubJson.players))
  assert.ok(pubJson.players.length >= 1)
  assert.ok(pubJson.players.every((p) => !String(p.fullName).includes('Entrée externe')))
})
