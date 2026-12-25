import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  executeAdminGovernanceActionWithRepo,
  getAdminGovernanceStateWithRepo,
} from '../../src/lib/server/admin-governance.ts'
import { createEmptyEditorialOverlay } from '../../src/lib/server/editorial-store.ts'
import { SandboxGovernanceRepository } from '../../src/lib/server/governance/sandbox-repository.ts'
import {
  buildPublishedPublicSnapshot,
  promoteValidatedGovernanceToOverlay,
} from '../../src/lib/server/publication-engine.ts'
import { applyEditorialEnrichment } from '../../src/lib/server/editorial-actions.ts'
import {
  adaptPublishedPlayerToClubSquadProfile,
  adaptPublishedPlayerToPublicRecord,
} from '../../src/lib/published-merge.ts'

function createIsolatedEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-ci-phase335-test-'))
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

describe('Phase 3.35 — Players, Squads, Arbitration & Zero-Fabrication Pipeline', () => {
  it('detects cross-source corroboration and cross-club duplicates without auto-merging, and records player arbitration + transfer cleanly', async () => {
    const iso = createIsolatedEnv()
    try {
      const repo = new SandboxGovernanceRepository(iso.env)
      const store = await repo.loadStore()
      store.players = [
        {
          id: 'ply-asec-ben',
          season: '2026-2027',
          dedupeKey: 'player:2026-2027:asec-mimosas:kouyate-ben-guel',
          fullName: 'KOUYATÉ Ben Guel',
          shirtNumber: 12,
          clubSlug: 'asec-mimosas',
          clubName: 'ASEC Mimosas',
          positionCode: 'ATT',
          positionLabel: 'Attaquant',
          nationality: 'Côte d’Ivoire',
          dateOfBirth: '2001-05-10',
          age: 25,
          portraitUrl: null,
          source: 'asec',
          sourceUrl: 'https://www.asec.ci/season/team',
          clubOwnershipVerified: true,
          seasonVerified: true,
          seasonStatus: 'verified',
          validationStatus: 'pending',
          quarantineReason: null,
          seasonStats: null,
        },
        {
          id: 'ply-gsa-ben',
          season: '2026-2027',
          dedupeKey: 'player:2026-2027:asec-mimosas:ben-guel-kouyate',
          fullName: 'Ben Guel Kouyaté',
          shirtNumber: null,
          clubSlug: 'asec-mimosas',
          clubName: 'ASEC Mimosas',
          positionCode: 'ATT',
          positionLabel: 'Attaquant',
          nationality: 'Côte d’Ivoire',
          dateOfBirth: null,
          age: 25,
          portraitUrl: null,
          source: 'gsa',
          sourceUrl: 'https://globalsportsarchive.com/en/soccer/athlete/ben-guel-kouyate/1',
          clubOwnershipVerified: false,
          seasonVerified: true,
          seasonStatus: 'verified',
          validationStatus: 'rejected',
          quarantineReason: 'Vérification officielle club requise avant publication joueur.',
          seasonStats: { goals: 3, assists: null, minutes: null, appearances: null },
        },
        {
          id: 'ply-stade-ben',
          season: '2026-2027',
          dedupeKey: 'player:2026-2027:stade-abidjan:ben-guel-kouyate',
          fullName: 'Ben Guel Kouyaté',
          shirtNumber: 12,
          clubSlug: 'stade-abidjan',
          clubName: 'Stade d’Abidjan',
          positionCode: 'ATT',
          positionLabel: 'Attaquant',
          nationality: null,
          dateOfBirth: null,
          age: null,
          portraitUrl: null,
          source: 'club_site:stade-abidjan',
          sourceUrl: 'https://stadedabidjan.ci/equipes/equipe-senior',
          clubOwnershipVerified: true,
          seasonVerified: false,
          seasonStatus: 'unknown',
          validationStatus: 'pending',
          quarantineReason: null,
          seasonStats: null,
        },
      ]
      fs.writeFileSync(iso.env.ONZE_ADMIN_GOVERNANCE_PATH, JSON.stringify(store), 'utf-8')

      const state = await getAdminGovernanceStateWithRepo(repo, iso.env)
      const asecBen = state.players.find((p) => p.id === 'ply-asec-ben')
      assert.ok(asecBen, 'ASEC Ben Guel should be present')
      assert.ok(
        (asecBen.crossSourceCorroboration?.length ?? 0) === 1,
        'Season-verified GSA record should corroborate official ASEC record',
      )
      assert.equal(asecBen.crossSourceCorroboration?.[0]?.goals, 3)
      assert.ok(
        (asecBen.duplicateCandidates?.length ?? 0) === 1 &&
          asecBen.duplicateCandidates?.[0]?.clubSlug === 'stade-abidjan',
        'Cross-club duplicate on Stade d’Abidjan must be surfaced without auto-merge',
      )

      const actor = { id: 'admin-1', email: 'admin@onze.ci', role: 'admin' }
      // Arbitrate ASEC Ben Guel with GSA verified goals & record transfer
      await executeAdminGovernanceActionWithRepo(
        repo,
        {
          action: 'arbitrate_player',
          playerId: 'ply-asec-ben',
          arbitrationAction: 'accept_source',
          clubOwnershipVerified: true,
          seasonVerified: true,
          duplicateResolution: 'transfer_recorded',
          transferNote: 'Confirmé à ASEC Mimosas pour 2026-2027 (asec.ci + GSA).',
          seasonStats: { goals: 3 },
          justification: 'Validation ASEC + GSA 2026-2027 avec transfert depuis Stade.',
        },
        actor,
        iso.env,
      )
      // Quarantine stale Stade d'Abidjan record
      await executeAdminGovernanceActionWithRepo(
        repo,
        {
          action: 'arbitrate_player',
          playerId: 'ply-stade-ben',
          arbitrationAction: 'reject_proposal',
          duplicateResolution: 'quarantined_duplicate',
          justification: 'Ancien effectif Stade d’Abidjan, confirmé à l’ASEC en 2026-2027.',
        },
        actor,
        iso.env,
      )

      const updatedStore = await repo.loadStore()
      const overlay = createEmptyEditorialOverlay('2026-2027')
      // Seed an existing Phase 3.34 stat entry under a legacy stat-xxx id for the same player
      overlay.statsEntries.push({
        id: 'stat-legacy-ben',
        season: '2026-2027',
        category: 'scorer',
        entityType: 'player',
        entityId: 'legacy-uuid',
        entityName: 'KOUYATÉ Ben Guel',
        clubSlug: 'asec-mimosas',
        metricLabel: 'Buts',
        metricValue: 2,
        verified: true,
        source: 'gsa',
        publicationStatus: 'published',
        updatedAt: '2026-12-23T00:00:00Z',
      })

      const promo = promoteValidatedGovernanceToOverlay({
        store: updatedStore,
        overlay,
        actor,
        season: '2026-2027',
      })
      assert.equal(promo.promotedCounts.players, 1, 'Only validated non-quarantined ASEC player promoted')
      assert.equal(overlay.players.length, 1)
      assert.equal(overlay.players[0].seasonStats?.goals, 3)
      assert.equal(overlay.players[0].seasonStats?.assists, null, 'Missing assists must remain null, never 0')
      assert.equal(overlay.players[0].seasonStats?.minutes, null, 'Missing minutes must remain null, never 0')
      assert.equal(overlay.statsEntries.length, 1, 'Must update legacy scorer stat instead of duplicating')
      assert.equal(overlay.statsEntries[0].metricValue, 3)

      // Publish and test applyEditorialEnrichment anti-duplication when staging IDs shift
      overlay.players[0].publicationStatus = 'published'
      const snap = buildPublishedPublicSnapshot(overlay, updatedStore)
      assert.equal(snap.players.length, 1)

      const shiftedBaseState = await getAdminGovernanceStateWithRepo(repo, iso.env)
      shiftedBaseState.players[0].id = 'ply-asec-ben-new-version'
      const enriched = applyEditorialEnrichment(shiftedBaseState, updatedStore, overlay)
      const benRows = enriched.players.filter(
        (p) =>
          p.slug === 'kouyate-ben-guel' ||
          p.dedupeKey === 'player:2026-2027:asec-mimosas:kouyate-ben-guel',
      )
      assert.equal(benRows.length, 1, 'Versioned staging ID must not duplicate overlay player row')
    } finally {
      iso.cleanup()
    }
  })

  it('published-merge preserves null for unavailable shirtNumber, age, rating, and stats instead of coercing to 0', () => {
    const pubPlayer = {
      id: 'ply-gk-test',
      slug: 'ruben-yelo',
      season: '2026-2027',
      fullName: 'Ruben Yelo',
      clubSlug: 'asec-mimosas',
      clubName: 'ASEC Mimosas',
      positionGroup: 'Gardiens',
      positionCode: 'GB',
      shirtNumber: null,
      nationality: 'Côte d’Ivoire',
      dateOfBirth: null,
      age: null,
      height: null,
      weight: null,
      biography: null,
      portraitUrl: null,
      photoVersion: 1,
      photoCrop: null,
      source: 'asec',
      seasonStats: {
        appearances: null,
        starts: null,
        minutes: null,
        goals: null,
        assists: null,
        yellowCards: null,
        redCards: null,
        saves: null,
        goalsConceded: null,
        cleanSheets: null,
        shotsOnTargetFaced: null,
      },
      verifiedStats: false,
    }

    const publicRec = adaptPublishedPlayerToPublicRecord(pubPlayer, null)
    assert.equal(publicRec.shirtNumber, null)
    assert.equal(publicRec.age, null)
    assert.equal(publicRec.evaluation.overall, null)
    assert.equal(publicRec.seasonStats.appearances, null)
    assert.equal(publicRec.seasonStats.assists, null)
    assert.equal(publicRec.seasonStats.saves, null)
    assert.equal(publicRec.seasonStats.cleanSheets, null)

    const squadProfile = adaptPublishedPlayerToClubSquadProfile(pubPlayer, null)
    assert.equal(squadProfile.shirtNumber, null)
    assert.equal(squadProfile.age, null)
    assert.equal(squadProfile.rating, null)
    assert.equal(squadProfile.seasonStats.appearances, null)
    assert.equal(squadProfile.seasonStats.goals, null)
    assert.equal(squadProfile.seasonStats.assists, null)
    assert.equal(squadProfile.seasonStats.minutes, null)
  })
})
