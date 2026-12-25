import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  buildPublishedPublicSnapshot,
  isStandingMathValid,
  promoteValidatedGovernanceToOverlay,
} from '../../src/lib/server/publication-engine.ts'
import {
  createEmptyEditorialOverlay,
  loadEditorialOverlay,
} from '../../src/lib/server/editorial-store.ts'
import {
  executeEditorialAction,
} from '../../src/lib/server/editorial-actions.ts'
import {
  executeAdminGovernanceActionWithRepo,
} from '../../src/lib/server/admin-governance.ts'
import {
  SandboxGovernanceRepository,
} from '../../src/lib/server/governance/sandbox-repository.ts'
import {
  handlePublicDataStatusGet,
} from '../../src/routes/api.public-data-status.ts'
import {
  getMergedClubs,
  getMergedFixtures,
  resolveMergedClub,
  resolveMergedMatch,
} from '../../src/lib/published-merge.ts'

function createIsolatedEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-ci-phase334-test-'))
  return {
    dir,
    env: {
      NODE_ENV: 'test',
      ONZE_ADMIN_STORE_MODE: 'sandbox',
      ONZE_ADMIN_GOVERNANCE_PATH: path.join(dir, 'admin-store.json'),
      ONZE_EDITORIAL_STORE_PATH: path.join(dir, 'editorial-overlay.json'),
      ONZE_MEDIA_STORE_DIR: path.join(dir, 'media'),
    },
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true })
    },
  }
}

describe('Phase 3.34 — Real Data to PWA Pipeline', () => {
  it('promotes strictly validated, verified, non-discrepant records and excludes J5 pending & unverified players', async () => {
    const iso = createIsolatedEnv()
    try {
      const repo = new SandboxGovernanceRepository(iso.env)
      const store = await repo.loadStore()
      const overlay = createEmptyEditorialOverlay('2026-2027')

      store.standings = [
        {
          id: 'st-2026-2027-soa',
          dedupeKey: 'standing:2026-2027:soa',
          season: '2026-2027',
          clubSlug: 'soa',
          clubName: 'SOA',
          rank: 1,
          played: 10,
          won: 5,
          drawn: 2,
          lost: 3,
          goalsFor: 11,
          goalsAgainst: 8,
          goalDiff: 3,
          points: 17,
          source: '10namic',
          validationStatus: 'validated',
          publicationStatus: 'validated',
          seasonVerified: true,
          hasDiscrepancy: false,
          discrepancySummary: null,
          updatedAt: '2026-12-24T00:00:00Z',
        },
        {
          id: 'st-2026-2027-bad-math',
          dedupeKey: 'standing:2026-2027:bad-math',
          season: '2026-2027',
          clubSlug: 'bad-math',
          clubName: 'Bad Math FC',
          rank: 2,
          played: 10,
          won: 5,
          drawn: 2,
          lost: 3,
          goalsFor: 11,
          goalsAgainst: 8,
          goalDiff: 3,
          points: 99,
          source: '10namic',
          validationStatus: 'validated',
          publicationStatus: 'validated',
          seasonVerified: true,
          hasDiscrepancy: false,
          discrepancySummary: null,
          updatedAt: '2026-12-24T00:00:00Z',
        },
        {
          id: 'st-2026-2027-disc',
          dedupeKey: 'standing:2026-2027:disc',
          season: '2026-2027',
          clubSlug: 'disc',
          clubName: 'Disc FC',
          rank: 3,
          played: 10,
          won: 4,
          drawn: 2,
          lost: 4,
          goalsFor: 9,
          goalsAgainst: 9,
          goalDiff: 0,
          points: 14,
          source: '10namic',
          validationStatus: 'validated',
          publicationStatus: 'validated',
          seasonVerified: true,
          hasDiscrepancy: true,
          discrepancySummary: 'open conflict',
          updatedAt: '2026-12-24T00:00:00Z',
        },
      ]

      // Explicitly mark J2 as seasonVerified (as STAGING stores validated rows) and add an unverified match to assert strict exclusion
      const j2Match = store.matches.find((m) => m.dedupeKey.includes('j2:asec-mimosas-vs-stella-club'))
      assert.ok(j2Match, 'Sandbox fixture should contain J2 match')
      j2Match.seasonVerified = true
      store.matches.push({
        ...j2Match,
        id: 'm-unverified-season-test',
        dedupeKey: 'match:2026-2027:j99:unverified-season-test',
        seasonVerified: false,
        validationStatus: 'validated',
      })

      assert.equal(isStandingMathValid(store.standings[0]), true)
      assert.equal(isStandingMathValid(store.standings[1]), false)

      const result = promoteValidatedGovernanceToOverlay({
        store,
        overlay,
        actor: { id: 'admin-1', email: 'admin@test.local', role: 'admin' },
        season: '2026-2027',
      })

      assert.equal(
        result.promotedCounts.standings,
        1,
        'Only math-valid non-discrepant validated standing should be promoted',
      )
      assert.equal(result.skippedCounts.standings, 2)
      assert.ok(overlay.standings.some((s) => s.clubSlug === 'soa'))
      assert.ok(!overlay.standings.some((s) => s.clubSlug === 'bad-math'))
      assert.ok(!overlay.standings.some((s) => s.clubSlug === 'disc'))

      assert.ok(
        !overlay.matches.some((m) => m.dedupeKey.includes('j5:sol-fc-vs-es-agboville')),
        'J5 pending match must never be promoted',
      )
      assert.ok(
        overlay.matches.some(
          (m) =>
            m.dedupeKey.includes('j2:asec-mimosas-vs-stella-club') &&
            m.homeScore === 0 &&
            m.awayScore === 0,
        ),
        'J2 ASEC-Stella 0-0 validated must be preserved',
      )
      assert.ok(
        !overlay.matches.some((m) => m.id === 'm-unverified-season-test'),
        'Match with seasonVerified=false must NOT be promoted',
      )

      for (const p of overlay.players) {
        const srcPlayer = store.players.find((sp) => sp.id === p.id)
        assert.equal(srcPlayer?.validationStatus, 'validated')
        assert.equal(srcPlayer?.clubOwnershipVerified, true)
        assert.equal(srcPlayer?.seasonVerified, true)
      }

      const snap = buildPublishedPublicSnapshot(overlay, store)
      assert.equal(snap.freshness?.season, '2026-2027')
      assert.equal(snap.freshness?.liveMatchEnabled, false)
      assert.equal(snap.freshness?.autoPublishEnabled, false)
    } finally {
      iso.cleanup()
    }
  })

  it('publishes promoted overlay via editorial actions and exposes freshness metadata cleanly', async () => {
    const iso = createIsolatedEnv()
    try {
      const repo = new SandboxGovernanceRepository(iso.env)
      const store = await repo.loadStore()
      const j2Match = store.matches.find((m) => m.dedupeKey.includes('j2:asec-mimosas-vs-stella-club'))
      if (j2Match) j2Match.seasonVerified = true
      const actor = { id: 'admin-1', email: 'admin@test.local', role: 'admin' }

      const promo = executeEditorialAction({
        payload: { action: 'promote_validated_staging', season: '2026-2027' },
        actor,
        store,
        environmentMode: 'local_sandbox_non_destructive',
        sourceEnv: iso.env,
      })
      assert.ok(promo.message.length > 0)

      const pub = executeEditorialAction({
        payload: {
          action: 'publish_to_onze_ci',
          confirmed: true,
          justification: 'Test Phase 3.34 controlled publication',
        },
        actor,
        store,
        environmentMode: 'local_sandbox_non_destructive',
        sourceEnv: iso.env,
      })
      assert.ok(pub.message.length > 0)

      const overlay = loadEditorialOverlay(iso.env)
      assert.ok(overlay.publications.length >= 1)

      const snap = buildPublishedPublicSnapshot(overlay, store)
      assert.ok(snap.clubs.length > 0)
      assert.ok(snap.matches.some((m) => m.dedupeKey.includes('j2:asec-mimosas-vs-stella-club')))
      assert.ok(!snap.matches.some((m) => m.dedupeKey.includes('j5:sol-fc-vs-es-agboville')))
      assert.equal(snap.freshness?.liveMatchEnabled, false)
      assert.equal(snap.freshness?.autoPublishEnabled, false)
    } finally {
      iso.cleanup()
    }
  })

  it('published-merge returns pure published datasets without mixing demo live fixtures or fake stats', () => {
    const snap = {
      ok: true,
      cacheVersion: 3,
      cacheTags: {},
      updatedAt: '2026-12-24T10:00:00Z',
      freshness: {
        season: '2026-2027',
        lastCollectedAt: '2026-12-23T20:00:00Z',
        lastVerifiedAt: '2026-12-24T10:00:00Z',
        publishedAt: '2026-12-24T10:00:00Z',
        activeSources: ['10namic', 'gsa'],
        liveMatchEnabled: false,
        autoPublishEnabled: false,
      },
      clubs: [
        {
          slug: 'soa',
          name: 'SOA',
          shortName: 'SOA',
          city: 'Yamoussoukro',
          stadium: 'Stade Charles Konan Banny',
          primaryColor: '#0EA652',
          secondaryColor: '#FFFFFF',
          logoUrl: null,
          logoVersion: 1,
          coverUrl: null,
          description: '',
        },
      ],
      players: [],
      matches: [
        {
          id: 'match-j2-real',
          season: '2026-2027',
          matchday: 2,
          dedupeKey: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
          homeSlug: 'asec-mimosas',
          homeName: 'ASEC Mimosas',
          awaySlug: 'stella-club',
          awayName: 'Stella Club',
          kickoffLabel: '',
          venue: '',
          status: 'finished',
          homeScore: 0,
          awayScore: 0,
          statsJson: null,
          source: '10namic',
        },
      ],
      standings: [
        {
          id: 'st-2026-2027-soa',
          season: '2026-2027',
          clubSlug: 'soa',
          clubName: 'SOA',
          rank: 1,
          played: 10,
          won: 5,
          drawn: 2,
          lost: 3,
          goalsFor: 11,
          goalsAgainst: 8,
          points: 17,
          source: '10namic',
          validationStatus: 'validated',
          publicationStatus: 'published',
          updatedAt: '2026-12-24T10:00:00Z',
        },
      ],
      statsEntries: [],
      mediaByEntity: {},
    }

    const clubs = getMergedClubs(snap)
    assert.equal(clubs.length, 1)
    assert.equal(clubs[0].slug, 'soa')
    assert.equal(clubs[0].founded, 0, 'Must not fabricate founding year')
    assert.equal(clubs[0].homeRecord, 'Indisp.')

    const fixtures = getMergedFixtures(snap)
    assert.equal(fixtures.length, 1, 'Must NOT mix demo fixtures into published dataset')
    assert.equal(fixtures[0].id, 'match-j2-real')
    assert.equal(fixtures[0].status, 'finished')

    assert.equal(
      resolveMergedMatch('asec-afad-j12', snap),
      null,
      'Demo live match must not resolve when real matches are published',
    )
    const resolvedClub = resolveMergedClub('soa', snap)
    assert.equal(resolvedClub.points, 17)
    assert.equal(resolvedClub.coach, 'Donnée indisponible')
  })

  it('rejects arbitrate_standing when math is inconsistent and keeps /api/public-data-status honest', async () => {
    const iso = createIsolatedEnv()
    try {
      const repo = new SandboxGovernanceRepository(iso.env)
      const store = await repo.loadStore()
      store.standings = [
        {
          id: 'st-test-soa',
          dedupeKey: 'standing:2026-2027:soa',
          season: '2026-2027',
          clubSlug: 'soa',
          clubName: 'SOA',
          rank: 1,
          played: 10,
          won: 5,
          drawn: 2,
          lost: 3,
          goalsFor: 11,
          goalsAgainst: 8,
          goalDiff: 3,
          points: 17,
          source: '10namic',
          validationStatus: 'pending',
          publicationStatus: 'pending',
          seasonVerified: true,
          hasDiscrepancy: false,
          discrepancySummary: null,
          updatedAt: '2026-12-24T00:00:00Z',
        },
      ]
      fs.writeFileSync(iso.env.ONZE_ADMIN_GOVERNANCE_PATH, JSON.stringify(store), 'utf-8')

      await assert.rejects(
        () =>
          executeAdminGovernanceActionWithRepo(
            repo,
            {
              action: 'arbitrate_standing',
              standingId: 'st-test-soa',
              arbitrationAction: 'accept_source',
              played: 10,
              won: 5,
              drawn: 2,
              lost: 3,
              goalsFor: 11,
              goalsAgainst: 8,
              points: 20,
              justification: 'Test math guard on standings',
            },
            { id: 'admin-1', email: 'admin@test.local', role: 'admin' },
            iso.env,
          ),
        /arithmétique|points|incohéren/i,
      )

      const res = await handlePublicDataStatusGet(
        new Request('http://127.0.0.1:3000/api/public-data-status'),
        iso.env,
      )
      assert.equal(res.status, 200)
      const json = await res.json()
      assert.equal(json.ok, true)
      assert.equal(json.freshness.liveMatchEnabled, false)
      assert.equal(json.freshness.autoPublishEnabled, false)
    } finally {
      iso.cleanup()
    }
  })
})
