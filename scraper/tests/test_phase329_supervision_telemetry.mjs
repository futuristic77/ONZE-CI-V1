import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import { getAdminGovernanceStateWithRepo } from '../../src/lib/server/governance/governance-service.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'

const STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging_service_key_test_329',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging_pub_key_test_329',
  ONZE_ADMIN_USE_ATOMIC_RPCS: '1',
}

test('Phase 3.29 StagingSupabaseGovernanceRepository selects real season_verified and surfaces accurate supervision telemetry', async () => {
  const requestedUrls = []
  const fetchMock = async (url) => {
    requestedUrls.push(String(url))
    if (url.includes('ingest_staging_matches')) {
      return new Response(
        JSON.stringify([
          {
            id: 'm1',
            source: '10namic',
            url: 'https://10namic.ci/competitions/ligue-1',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
            matchday: 5,
            home_club_slug: 'sol-fc',
            home_club_name: 'SOL FC',
            away_club_slug: 'es-agboville',
            away_club_name: 'ES Agboville',
            kickoff_time_label: '15:30',
            status: 'finished',
            home_score: 1,
            away_score: 1,
            venue: 'Champroux',
            season_verified: true,
            detected_season: '2026-2027',
            quarantine_reason: null,
          },
          {
            id: 'm2',
            source: 'asec',
            url: 'https://www.asec.ci/season/results',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
            matchday: 2,
            home_club_slug: 'asec-mimosas',
            home_club_name: 'ASEC Mimosas',
            away_club_slug: 'stella-club',
            away_club_name: 'Stella Club',
            kickoff_time_label: '16:00',
            status: 'finished',
            home_score: 0,
            away_score: 0,
            venue: 'FHB',
            season_verified: false,
            detected_season: '2026-2027',
            quarantine_reason: null,
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_players')) {
      return new Response(
        JSON.stringify([
          {
            id: 'p-afad-ok',
            source: 'afad',
            url: 'https://afad.ci/equipe/',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'player:2026-2027:afad-plateau:kone',
            club_slug: 'afad-plateau',
            club_name: 'AFAD Plateau',
            club_ownership_verified: true,
            ownership_note: 'afad.ci',
            full_name: 'Koné Vérifié',
            position_label: 'Milieu',
            season_verified: true,
            detected_season: '2026-2027',
            quarantine_reason: null,
          },
          {
            id: 'p-asec-unverified',
            source: 'asec',
            url: 'https://www.asec.ci/season/team',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'player:2026-2027:asec-mimosas:folly',
            club_slug: 'asec-mimosas',
            club_name: 'ASEC Mimosas',
            club_ownership_verified: true,
            ownership_note: 'asec.ci/season/team',
            full_name: 'Ayayi Charles Folly',
            position_label: 'Gardien',
            season_verified: false,
            detected_season: null,
            quarantine_reason: null,
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_standings')) {
      return new Response(
        JSON.stringify([
          {
            id: 'st1',
            source: '10namic',
            season: '2026-2027',
            validation_status: 'pending',
            season_verified: true,
            detected_season: '2026-2027',
            quarantine_reason: null,
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_discrepancies')) {
      return new Response(
        JSON.stringify([
          {
            dedupe_key: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
            entity_type: 'match',
            field_name: 'away_score',
            primary_source: '10namic',
            primary_value: '1',
            secondary_source: 'afad',
            secondary_value: '2',
            resolution_status: 'open',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_runs')) {
      return new Response(
        JSON.stringify([
          {
            id: 'run-329',
            source: '10namic,afad,asec',
            season: '2026-2027',
            provider_mode: 'scraper',
            status: 'completed_with_warnings',
            started_at: '2026-12-22T07:59:00Z',
            finished_at: '2026-12-22T08:00:05Z',
            raw_snapshots_count: 5,
            staged_records_count: 5,
            discrepancies_count: 1,
            errors_count: 2,
            metadata: {
              anomalies_count: 4,
              season_summary: {
                collected_count: 5,
                normalized_count: 5,
                rejected_count: 0,
                verified: 3,
                inferred: 1,
                unknown: 1,
                conflicting: 0,
              },
              source_outcomes: {
                asec: {
                  status: 'partial',
                  collected_count: 2,
                  normalized_count: 2,
                  unverified_count: 2,
                  season_governance_status: 'unknown',
                },
              },
            },
          },
        ]),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(STAGING_ENV, { fetchImpl: fetchMock })
  const state = await getAdminGovernanceStateWithRepo(repo)

  // Ensure SQL select queries actually ask for real season_verified, detected_season, quarantine_reason
  assert.ok(requestedUrls.some((u) => u.includes('ingest_staging_matches') && u.includes('season_verified')))
  assert.ok(requestedUrls.some((u) => u.includes('ingest_staging_players') && u.includes('season_verified')))
  assert.ok(requestedUrls.some((u) => u.includes('ingest_staging_standings') && u.includes('season_verified')))

  // Player with club_ownership_verified=true and validation_status='pending' STILL has seasonVerified=false when SQL says false!
  const asecPlayer = state.players.find((p) => p.fullName === 'Ayayi Charles Folly')
  assert.equal(asecPlayer?.clubOwnershipVerified, true)
  assert.equal(asecPlayer?.seasonVerified, false)
  assert.match(asecPlayer?.quarantineReason ?? '', /saison/i)

  assert.equal(state.summary.collectedRecordsCount, 5)
  assert.equal(state.summary.normalizedRecordsCount, 5)
  assert.equal(state.summary.unverifiedSeasonCount, 2) // 1 inferred ASEC match + 1 unknown ASEC player
  assert.equal(state.summary.openDiscrepanciesCount, 1)
  assert.equal(state.recentRuns?.[0]?.anomaliesCount, 4)

  const asecSource = state.sources.find((s) => s.source === 'asec')
  assert.equal(asecSource?.unverifiedSeasonCount, 2)
  assert.equal(asecSource?.seasonGovernanceStatus, 'unknown')
})

test('Phase 3.29 supervision UI exposes season/normalization/discrepancy telemetry without regressions', () => {
  const srcPath = path.resolve(process.cwd(), 'src/components/admin/anomalies-players-sources-audit.tsx')
  const src = fs.readFileSync(srcPath, 'utf-8')
  assert.ok(src.includes('Collectés / Normalisés'))
  assert.ok(src.includes('Saison non confirmée'))
  assert.ok(src.includes('Divergences multi-sources'))
  assert.ok(src.includes('Attente arbitrage humain'))
  assert.ok(src.includes('src.unverifiedSeasonCount'))
  assert.ok(src.includes('run.anomaliesCount'))
  assert.equal(/border-l-4/.test(src), false)
  assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(src), false)
})
