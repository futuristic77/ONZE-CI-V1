import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { EXPECTED_STAGING_PROJECT_REF } from '../../src/lib/server/admin-auth.ts'
import {
  executeAdminGovernanceActionWithRepo,
  getAdminGovernanceStateWithRepo,
} from '../../src/lib/server/governance/governance-service.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'

const STAGING_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging_service_key_test_330',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging_pub_key_test_330',
  ONZE_ADMIN_USE_ATOMIC_RPCS: '1',
}

test('Phase 3.30 governance lifecycle summary computes real eligibility and blocking reasons without auto-promoting', async () => {
  const fetchMock = async (url) => {
    if (url.includes('admin_club_aliases')) {
      return new Response(
        JSON.stringify([
          {
            id: 'al-sol-3',
            canonical_slug: 'sol-fc',
            raw_alias: "Stars Olympic Football Club d'Abobo",
            normalized_alias: 'stars olympic football club dabobo',
            provenance: 'afad',
            source_sample: 'afad.ci',
            validation_status: 'proposed',
            confidence: 0.96,
            created_at: '2026-12-22T08:00:00Z',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_matches')) {
      return new Response(
        JSON.stringify([
          {
            id: 'm-j2',
            source: '10namic',
            url: 'https://10namic.ci/',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'validated',
            dedupe_key: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
            matchday: 2,
            home_club_slug: 'asec-mimosas',
            home_club_name: 'ASEC Mimosas',
            away_club_slug: 'stella-club',
            away_club_name: 'Stella Club',
            status: 'finished',
            home_score: 0,
            away_score: 0,
            season_verified: true,
            detected_season: '2026-2027',
          },
          {
            id: 'm-j5',
            source: '10namic',
            url: 'https://10namic.ci/',
            collected_at: '2026-12-22T08:00:00Z',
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
            detected_season: '2026-2027',
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_players')) {
      return new Response(
        JSON.stringify([
          {
            id: 'p-old',
            source: 'afad',
            url: 'https://afad.ci/equipe/',
            season: '2026-2027',
            validation_status: 'rejected',
            dedupe_key: 'player:2026-2027:afad-plateau:old',
            club_slug: 'afad-plateau',
            club_name: 'AFAD Plateau',
            club_ownership_verified: true,
            ownership_note: 'afad.ci',
            full_name: 'Joueur Ancien',
            position_label: 'Milieu',
            season_verified: false,
            detected_season: '2024-2025',
            quarantine_reason: "Player card tagged only for season(s) ['2024-2025'], not requested '2026-2027'",
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('ingest_staging_standings')) {
      return new Response(
        JSON.stringify([
          { id: 'st1', source: '10namic', season: '2026-2027', validation_status: 'validated', season_verified: true },
          { id: 'st2', source: 'afad', season: '2026-2027', validation_status: 'pending', season_verified: true },
        ]),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(STAGING_ENV, { fetchImpl: fetchMock })
  const state = await getAdminGovernanceStateWithRepo(repo)

  assert.ok(state.lifecycle)
  assert.equal(state.lifecycle.collected, 5)
  assert.equal(state.lifecycle.normalized, 4) // 1 rejected player excluded
  assert.equal(state.lifecycle.validated, 2) // 1 match (J2) + 1 standing
  assert.equal(state.lifecycle.pending, 2) // 1 match (J5) + 1 standing
  assert.equal(state.lifecycle.rejected, 1)
  assert.equal(state.lifecycle.publishEligible, 2) // J2 match + 1 validated standing
  assert.equal(state.lifecycle.blocked, 3)

  const j2 = state.matches.find((m) => m.id === 'm-j2')
  const j5 = state.matches.find((m) => m.id === 'm-j5')
  assert.equal(j2?.publishEligible, true)
  assert.equal(j2?.blockingReasons?.length, 0)
  assert.equal(j5?.publishEligible, false)
  assert.ok(j5?.blockingReasons?.some((r) => /validation éditoriale/i.test(r)))
  assert.ok(j5?.blockingReasons?.some((r) => /alias/i.test(r)))

  const codes = state.lifecycle.blockingReasons.map((b) => b.code)
  assert.ok(codes.includes('QUARANTINED_RECORD'))
  assert.ok(codes.includes('SEASON_CONFLICTING'))
  assert.ok(codes.includes('PENDING_CLUB_ALIAS'))
  assert.ok(codes.includes('NOT_VALIDATED_PENDING'))
})

test('Phase 3.30 arbitrate_match persists source_observations and refuses validating finished match without scores', async () => {
  let capturedPayload = null
  const fetchMock = async (url, init) => {
    if (url.includes('ingest_staging_matches')) {
      return new Response(
        JSON.stringify([
          {
            id: 'm-j8',
            source: '10namic',
            url: 'https://10namic.ci/',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'divergent',
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-racing-club',
            matchday: 8,
            home_club_slug: 'co-korhogo',
            home_club_name: 'CO Korhogo',
            away_club_slug: 'racing-club',
            away_club_name: 'Racing Club',
            status: 'finished',
            home_score: 2,
            away_score: 1,
            season_verified: true,
          },
          {
            id: 'm-j8-afad',
            source: 'afad',
            url: 'https://afad.ci/',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'divergent',
            dedupe_key: 'match:2026-2027:j8:co-korhogo-vs-racing-club',
            matchday: 8,
            home_club_slug: 'co-korhogo',
            home_club_name: 'CO Korhogo',
            away_club_slug: 'racing-club',
            away_club_name: 'Racing Club',
            status: 'finished',
            home_score: 1,
            away_score: 1,
            season_verified: true,
          },
          {
            id: 'm-j9-noscore',
            source: '10namic',
            url: 'https://10namic.ci/',
            collected_at: '2026-12-22T08:00:00Z',
            season: '2026-2027',
            validation_status: 'pending',
            dedupe_key: 'match:2026-2027:j9:stade-abidjan-vs-sca',
            matchday: 9,
            home_club_slug: 'stade-abidjan',
            home_club_name: 'Stade d’Abidjan',
            away_club_slug: 'sca',
            away_club_name: 'SC Adjamé',
            status: 'finished',
            home_score: null,
            away_score: null,
            season_verified: true,
          },
        ]),
        { status: 200 },
      )
    }
    if (url.includes('rpc/admin_rpc_record_match_arbitration')) {
      capturedPayload = JSON.parse(String(init?.body ?? '{}')).p_payload
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    return new Response(JSON.stringify([]), { status: 200 })
  }

  const repo = new StagingSupabaseGovernanceRepository(STAGING_ENV, { fetchImpl: fetchMock })
  const actor = { id: 'admin-1', email: 'admin@onze-ci.local', role: 'admin' }

  await assert.rejects(
    () =>
      executeAdminGovernanceActionWithRepo(
        repo,
        {
          action: 'arbitrate_match',
          matchId: 'm-j9-noscore',
          arbitrationAction: 'accept_source',
          selectedSource: '10namic',
          justification: 'Validation invalide sans score',
        },
        actor,
        STAGING_ENV,
      ),
    /sans scores valides/i,
  )

  const res = await executeAdminGovernanceActionWithRepo(
    repo,
    {
      action: 'arbitrate_match',
      matchId: 'm-j8',
      arbitrationAction: 'accept_source',
      selectedSource: '10namic',
      justification: 'Feuille officielle confirme 2-1 pour CO Korhogo',
    },
    actor,
    STAGING_ENV,
  )
  assert.equal(res.ok, true)
  assert.ok(Array.isArray(capturedPayload?.provenance_notes?.source_observations))
  assert.equal(capturedPayload.provenance_notes.source_observations.length, 2)
})

test('Phase 3.30 admin UI components render lifecycle funnel and blocking reasons cleanly without anti-slop regressions', () => {
  const overviewPath = path.resolve(process.cwd(), 'src/components/admin/anomalies-players-sources-audit.tsx')
  const matchesPath = path.resolve(process.cwd(), 'src/components/admin/arbitration-matches-panel.tsx')
  const overviewSrc = fs.readFileSync(overviewPath, 'utf-8')
  const matchesSrc = fs.readFileSync(matchesPath, 'utf-8')

  assert.ok(overviewSrc.includes('CYCLE DE VIE &amp; PRÉVALIDATION PUBLICATION'))
  assert.ok(overviewSrc.includes('Éligibles publication'))
  assert.ok(overviewSrc.includes('Motifs de blocage'))
  assert.ok(overviewSrc.includes('Prévalidation publication'))
  assert.ok(matchesSrc.includes('Prévalidation publication (Simulation)'))
  assert.equal(/border-l-4/.test(overviewSrc), false)
  assert.equal(/border-l-4/.test(matchesSrc), false)
  assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(overviewSrc), false)
  assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(matchesSrc), false)
})
