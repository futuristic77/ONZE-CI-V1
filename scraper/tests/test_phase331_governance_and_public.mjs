import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF, FORBIDDEN_PRODUCTION_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import {
  PUBLIC_DATA_STATUS_LABELS,
  getPublicDataStatusMeta,
} from '../../src/lib/data-status.ts'
import {
  DEFAULT_CADENCE_POLICIES,
  executeAdminGovernanceActionWithRepo,
  getAdminGovernanceState,
  getAdminGovernanceStateWithRepo,
} from '../../src/lib/server/governance/governance-service.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'
import { assertBridgeStagingIsolation } from '../../src/lib/server/python-scraper-bridge.ts'

const STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging_service_key_test_331',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging_pub_key_test_331',
  ONZE_ADMIN_USE_ATOMIC_RPCS: '1',
}

test('Phase 3.31 public data status definitions expose all 5 required French statuses cleanly', () => {
  assert.deepEqual(Object.keys(PUBLIC_DATA_STATUS_LABELS), [
    'official_verified',
    'external_unconfirmed',
    'historical',
    'demo',
    'unavailable',
  ])
  assert.equal(PUBLIC_DATA_STATUS_LABELS.official_verified, 'Donnée officielle vérifiée')
  assert.equal(
    PUBLIC_DATA_STATUS_LABELS.external_unconfirmed,
    "Donnée issue d'une source externe non encore confirmée",
  )
  assert.equal(PUBLIC_DATA_STATUS_LABELS.historical, 'Donnée historique')
  assert.equal(PUBLIC_DATA_STATUS_LABELS.demo, 'Donnée de démonstration')
  assert.equal(PUBLIC_DATA_STATUS_LABELS.unavailable, 'Donnée indisponible')

  const demoMeta = getPublicDataStatusMeta('demo')
  assert.equal(demoMeta.status, 'demo')
  assert.equal(demoMeta.bannerVariant, 'is-demo')

  const validatedMeta = getPublicDataStatusMeta('official_verified')
  assert.equal(validatedMeta.status, 'official_verified')
  assert.equal(validatedMeta.bannerVariant, 'is-validated')

  const unavailMeta = getPublicDataStatusMeta('unavailable')
  assert.equal(unavailMeta.status, 'unavailable')
  assert.equal(unavailMeta.bannerVariant, 'is-unavailable')
})

test('Phase 3.31 public components and /api/public-data-status strictly separate demo vs validated data without anti-slop regressions', () => {
  const filesToCheck = [
    'src/components/data-status-notice.tsx',
    'src/components/home-dashboard.tsx',
    'src/components/views/matches-view.tsx',
    'src/components/views/competition-view.tsx',
    'src/components/views/club-profile-view.tsx',
    'src/components/views/directory-views.tsx',
    'src/components/views/players-hub-view.tsx',
    'src/components/views/player-profile-view.tsx',
    'src/components/views/players-watchlist-view.tsx',
  ]

  for (const relPath of filesToCheck) {
    const absPath = path.resolve(process.cwd(), relPath)
    const content = fs.readFileSync(absPath, 'utf-8')
    assert.ok(content.includes('DataStatusNotice'), `${relPath} must render DataStatusNotice`)
    assert.equal(/\bborder-l-4\b/.test(content), false, `${relPath} must not use border-l-4`)
    assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(content), false, `${relPath} must not use window alerts`)
  }

  const noticeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/data-status-notice.tsx'), 'utf-8')
  assert.equal(/\brounded-full\b/.test(noticeSrc), false, 'DataStatusNotice must not use rounded-full pills')

  const apiRouteSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/routes/api.public-data-status.ts'), 'utf-8')
  assert.ok(apiRouteSrc.includes('PUBLIC_DATA_STATUS_LABELS'))
  assert.ok(apiRouteSrc.includes('createGovernanceRepository'))
  assert.ok(apiRouteSrc.includes('resolveActivatedStagingRuntimeEnv'))
  assert.ok(apiRouteSrc.includes('api/public-data-status'))
})

test('Phase 3.31 sandbox & /administration 5 centers expose cadencePolicies, live_match disabled, unlockConditions, and authorityRecommendation', async () => {
  const state = getAdminGovernanceState({})
  assert.ok(Array.isArray(state.cadencePolicies))
  const livePolicy = state.cadencePolicies.find((p) => p.scope === 'live_match')
  assert.ok(livePolicy)
  assert.equal(livePolicy.enabled, false)
  assert.equal(livePolicy.supportsLiveFeed, false)
  assert.equal(livePolicy.mode, 'disabled_no_realtime_source')

  assert.ok(state.freshnessSummary)
  assert.ok(Array.isArray(state.sourceAlerts))
  assert.ok(state.lifecycle)
  for (const reason of state.lifecycle.blockingReasons) {
    assert.ok(reason.unlockCondition && reason.unlockCondition.length > 10)
  }

  const j5 = state.matches.find((m) => m.dedupeKey === 'match:2026-2027:j5:sol-fc-vs-es-agboville')
  assert.ok(j5?.authorityRecommendation)
  assert.equal(j5.authorityRecommendation.recommendedSource, '10namic')
  assert.equal(j5.authorityRecommendation.rule, 'authority_hierarchy_advisory_never_newest_wins')

  const overviewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/anomalies-players-sources-audit.tsx'),
    'utf-8',
  )
  const arbitrationSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/arbitration-matches-panel.tsx'),
    'utf-8',
  )
  assert.ok(overviewSrc.includes('CENTRE DE PUBLICATION'))
  assert.ok(overviewSrc.includes('Condition de déblocage'))
  assert.ok(overviewSrc.includes('CADENCE ADAPTATIVE &amp; FRAÎCHEUR'))
  assert.ok(arbitrationSrc.includes("Politique d&apos;autorité"))
  assert.equal(/\brounded-full\b/.test(overviewSrc), false)
  assert.equal(/\brounded-full\b/.test(arbitrationSrc), false)
})

test('Phase 3.31 StagingSupabaseGovernanceRepository parses metadata freshness, cadence, alerts, and resolution_notes without touching Production', async () => {
  const fetchMock = async (url) => {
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
            resolution_notes: JSON.stringify({
              authority_advisory: {
                recommended_source: '10namic',
                primary_weight: 0.9,
                secondary_weight: 0.8,
                rule: 'authority_hierarchy_advisory_never_newest_wins',
                auto_resolved: false,
              },
            }),
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_matches')) {
      return new Response(
        JSON.stringify([
          {
            id: 'm-j5',
            source: '10namic',
            url: 'https://10namic.ci/',
            collected_at: '2026-12-22T09:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
            matchday: 5,
            home_club_slug: 'sol-fc',
            home_club_name: 'SOL FC',
            away_club_slug: 'es-agboville',
            away_club_name: 'ES Agboville',
            status: 'finished',
            home_score: 1,
            away_score: 1,
            season_verified: true,
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_runs')) {
      return new Response(
        JSON.stringify([
          {
            id: 'run-331',
            source: '10namic,afad,asec',
            season: '2026-2027',
            provider_mode: 'scraper',
            status: 'completed_with_warnings',
            started_at: '2026-12-22T09:00:00Z',
            finished_at: '2026-12-22T09:00:12Z',
            raw_snapshots_count: 14,
            staged_records_count: 20,
            discrepancies_count: 1,
            errors_count: 0,
            metadata: {
              source_outcomes: {
                '10namic': {
                  status: 'success',
                  http_status: 200,
                  robots_allowed: true,
                  retry_count: 1,
                  freshness_status: 'fresh',
                  consecutive_failures: 0,
                  last_success_at: '2026-12-22T09:00:12Z',
                  stale_after_seconds: 21600,
                },
              },
              freshness_summary: {
                sources_by_freshness: { fresh: 3, aging: 0, stale: 0, unknown: 0 },
                sources_total: 3,
                matchday_window_active: false,
              },
              cadence_summary: {
                matchday_active: false,
                policies: Object.fromEntries(
                  DEFAULT_CADENCE_POLICIES.map((p) => [
                    p.scope,
                    {
                      scope: p.scope,
                      label_fr: p.labelFr,
                      enabled: p.enabled,
                      mode: p.mode,
                      normal_interval_seconds: p.normalIntervalSeconds,
                      matchday_interval_seconds: p.matchdayIntervalSeconds,
                      stale_after_seconds: p.staleAfterSeconds,
                      supports_live_feed: p.supportsLiveFeed,
                      note_fr: p.noteFr,
                    },
                  ]),
                ),
              },
              alerts: [
                {
                  source: 'fifciv',
                  scope: 'results',
                  consecutive_failures: 3,
                  last_error: 'HTTP403',
                  last_success_at: null,
                  last_run_at: '2026-12-22T09:00:00Z',
                  alert_level: 'warning',
                  message_fr: "Source 'fifciv' (results) en échec prolongé : 3 échec(s) consécutif(s).",
                },
              ],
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

  const tenSrc = state.sources.find((s) => s.source === '10namic')
  assert.equal(tenSrc?.retryCount, 1)
  assert.equal(tenSrc?.freshnessStatus, 'fresh')
  assert.equal(tenSrc?.authorityWeight, 0.9)
  assert.equal(state.sourceAlerts?.length, 1)
  assert.equal(state.freshnessSummary?.sourcesTotal, 3)

  const j5 = state.matches.find((m) => m.id === 'm-j5')
  assert.equal(j5?.authorityRecommendation?.recommendedSource, '10namic')
})

test('Phase 3.31 strictly refuses Production project ref in staging isolation bridge', () => {
  const badEnv = {
    ...STAGING_ENV,
    STAGING_SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
    SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
  }
  const check = assertBridgeStagingIsolation(badEnv)
  assert.equal(check.ok, false)
  assert.ok(check.errors.some((e) => /Production/i.test(e)))
})

test('Phase 3.31 admin sandbox reject action on arbitrate_match protects Phase 3.17 invariants J2 & J5', async () => {
  const { SandboxGovernanceRepository } = await import('../../src/lib/server/governance/sandbox-repository.ts')
  const tmpFile = `/tmp/onze-ci-phase331-sandbox-${process.pid}.json`
  try {
    const repo = new SandboxGovernanceRepository({ ONZE_ADMIN_GOVERNANCE_PATH: tmpFile })
    await assert.rejects(
      () =>
        executeAdminGovernanceActionWithRepo(
          repo,
          {
            action: 'arbitrate_match',
            matchId: 'm-j2-asec-stella',
            arbitrationAction: 'correct_score',
            homeScore: 2,
            awayScore: 1,
            justification: 'Tentative de modification interdite sur J2',
          },
          { id: 'admin-1', email: 'admin@onze-ci.local', role: 'admin' },
          {},
        ),
      /Invariant Phase 3\.16B \/ 3\.17/i,
    )
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile)
  }
})
