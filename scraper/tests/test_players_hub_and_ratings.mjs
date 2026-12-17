import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  computePlayerEvaluation,
  GOALKEEPER_ATTRIBUTE_DEFINITIONS,
  OUTFIELD_ATTRIBUTE_DEFINITIONS,
} from '../../src/lib/player-rating.ts'
import {
  adaptValidatedGovernancePlayer,
  DEFAULT_SEASON,
  filterAndSortDirectory,
  getDemoPortraitForPositionGroup,
  getDemoPublicPlayers,
  groupPlayersByPosition,
  rankByOverallRating,
  rankGoalkeepers,
  rankMostDecisive,
  rankTopAssists,
  rankTopScorers,
} from '../../src/lib/player-analytics.ts'
import {
  buildWatchlistSections,
  WATCHLIST_EDITORIAL_CONFIG,
  YOUTH_MAX_AGE_VERIFIED,
} from '../../src/lib/player-spotlight.ts'
import { handleAdminGovernancePost } from '../../src/routes/api.admin.governance.ts'
import { handleAdminSessionPost } from '../../src/routes/api.admin.session.ts'
import { handlePublicPlayersGet } from '../../src/routes/api.players.ts'

function createCleanLocalEnv(storePath, extra = {}) {
  const env = { ...process.env }
  delete env.SUPABASE_URL
  delete env.SUPABASE_SERVICE_ROLE_KEY
  delete env.NEXT_PUBLIC_SUPABASE_URL
  delete env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  delete env.STAGING_PG_DSN
  delete env.ONZE_LOCAL_ADMIN_PASSCODE
  env.ONZE_ADMIN_GOVERNANCE_PATH = storePath
  env.ONZE_LOCAL_ADMIN_SESSION_SECRET = 'test-players-hub-hmac-secret'
  return { ...env, ...extra }
}

test('Rating model: separates outfield vs goalkeeper attributes and uses position weights instead of simple average', () => {
  assert.deepEqual(
    OUTFIELD_ATTRIBUTE_DEFINITIONS.map((d) => d.code),
    ['VIT', 'TIR', 'PAS', 'DRI', 'DEF', 'PHY'],
  )
  assert.deepEqual(
    GOALKEEPER_ATTRIBUTE_DEFINITIONS.map((d) => d.code),
    ['PLO', 'JPD', 'REF', 'PLA', 'PRB', 'PHY'],
  )

  // Striker (BU) with high shooting/pace/dribbling but low defense: weighted OVR > simple mean
  const strikerEval = computePlayerEvaluation({
    positionGroup: 'Attaquants',
    positionCode: 'BU',
    outfieldAttributes: { vit: 88, tir: 90, pas: 70, dri: 85, def: 32, phy: 80 },
  })
  const arithmeticMean = Math.round((88 + 90 + 70 + 85 + 32 + 80) / 6) // 74
  assert.equal(strikerEval.status, 'calculated')
  assert.equal(strikerEval.attributeSet, 'outfield')
  assert.ok(strikerEval.overall !== null && strikerEval.overall > arithmeticMean, 'Weighted BU rating must exceed arithmetic mean when DEF is low')
  assert.equal(strikerEval.overall, 84)

  // Goalkeeper MUST use GK attributes (PLO, JPD, REF, PLA, PRB, PHY), never outfield VIT/TIR/etc.
  const gkEval = computePlayerEvaluation({
    positionGroup: 'Gardiens',
    positionCode: 'GB',
    outfieldAttributes: { vit: 95, tir: 95, pas: 95, dri: 95, def: 95, phy: 95 },
    goalkeeperAttributes: { plo: 84, jpd: 78, ref: 88, pla: 85, prb: 82, phy: 81 },
  })
  assert.equal(gkEval.attributeSet, 'goalkeeper')
  assert.deepEqual(
    gkEval.attributes.map((a) => a.code),
    ['PLO', 'JPD', 'REF', 'PLA', 'PRB', 'PHY'],
  )
  assert.equal(gkEval.status, 'calculated')
  assert.equal(gkEval.overall, 84)

  // Missing attributes -> unavailable (no artificial rating invented)
  const missingEval = computePlayerEvaluation({
    positionGroup: 'Milieux',
    positionCode: 'MC',
    outfieldAttributes: { vit: 80, tir: null, pas: 82, dri: 79, def: 70, phy: 75 },
  })
  assert.equal(missingEval.status, 'unavailable')
  assert.equal(missingEval.overall, null)
  assert.equal(missingEval.statusLabel, 'Évaluation indisponible')

  // Manual validation preserves statusLabel distinction
  const manualEval = computePlayerEvaluation({
    positionGroup: 'Milieux',
    positionCode: 'MOC',
    outfieldAttributes: { vit: 80, tir: 78, pas: 85, dri: 86, def: 58, phy: 72 },
    manualOverride: {
      status: 'manual_validated',
      overall: 87,
      updatedBy: 'Comité éditorial ONZE CI',
      updatedAt: '2026-12-17T00:00:00Z',
      justification: 'Réévaluation mi-saison validée',
    },
  })
  assert.equal(manualEval.status, 'manual_validated')
  assert.equal(manualEval.overall, 87)
  assert.equal(manualEval.statusLabel, 'Validée manuellement')
})

test('Leaderboards: top scorers tie handling, strict assists rejection when unavailable, GK save% guard, and position grouping', () => {
  const demo = getDemoPublicPlayers(DEFAULT_SEASON)

  // 1. Scorers ranking & tie breaking (Koffi Yao & S. Traoré are tied at 12 goals in test data)
  assert.equal(demo.length, 16)
  const scorers = rankTopScorers(demo, { season: DEFAULT_SEASON })
  assert.equal(scorers.availability.available, true)
  assert.ok(scorers.entries.length >= 10)
  assert.equal(scorers.entries[0].primaryValue, 12)
  assert.equal(scorers.entries[0].displayRank, '1er ex æquo')
  assert.equal(scorers.entries[1].displayRank, '1er ex æquo')
  assert.ok(scorers.entries[0].primaryValue >= scorers.entries[1].primaryValue)

  // Artificial tie check
  const tiedPool = [
    { ...demo[0], id: 'p1', slug: 'p1', name: 'Joueur A', seasonStats: { ...demo[0].seasonStats, goals: 10, minutes: 900 } },
    { ...demo[1], id: 'p2', slug: 'p2', name: 'Joueur B', seasonStats: { ...demo[1].seasonStats, goals: 10, minutes: 850 } },
  ]
  const tiedRank = rankTopScorers(tiedPool, { season: DEFAULT_SEASON })
  assert.equal(tiedRank.entries[0].displayRank, '1er ex æquo')
  assert.equal(tiedRank.entries[1].displayRank, '1er ex æquo')
  assert.equal(tiedRank.entries[0].player.id, 'p2', 'Lower minutes breaks tie ordering while preserving rank 1er ex æquo')

  // 2. Assists unavailable guard: never fabricate from passes/crosses
  const noAssistsPool = demo.map((p) => ({
    ...p,
    seasonStats: { ...p.seasonStats, assists: null, assistsAvailability: 'unavailable' },
  }))
  const unavailableAssists = rankTopAssists(noAssistsPool, { season: DEFAULT_SEASON })
  assert.equal(unavailableAssists.availability.available, false)
  assert.equal(unavailableAssists.entries.length, 0)
  assert.match(unavailableAssists.availability.reason ?? '', /passes décisives/i)

  const unavailableDecisive = rankMostDecisive(noAssistsPool, { season: DEFAULT_SEASON })
  assert.equal(unavailableDecisive.availability.available, false)

  // 3. Goalkeeper ranking: save% only computed when saves & shotsOnTargetFaced (or goalsConceded+saves) are reliable
  const gkRank = rankGoalkeepers(demo, { season: DEFAULT_SEASON })
  assert.equal(gkRank.availability.available, true)
  assert.equal(gkRank.entries.length, 4)
  assert.equal(gkRank.hasIncompleteIndicators, true)
  const fullGk = gkRank.entries.find((e) => e.player.slug === 'a-diallo')
  const cisseGk = gkRank.entries.find((e) => e.player.slug === 'b-cisse')
  const incompleteGk = gkRank.entries.find((e) => e.player.slug === 'coulibaly')
  assert.equal(fullGk?.savePercentageReliable, true)
  assert.equal(fullGk?.savePercentage, 79.2)
  assert.equal(cisseGk?.savePercentageReliable, true)
  assert.equal(cisseGk?.savePercentage, 80)
  assert.equal(incompleteGk?.savePercentageReliable, false)
  assert.equal(incompleteGk?.savePercentage, null)

  // 4. Overall ratings & directory search/sort & position grouping
  const overallRank = rankByOverallRating(demo, { season: DEFAULT_SEASON })
  assert.equal(overallRank.availability.available, true)
  assert.ok(overallRank.entries[0].primaryValue >= overallRank.entries[1].primaryValue)

  const grouped = groupPlayersByPosition(demo)
  assert.equal(grouped.Gardiens.length, 4)
  assert.ok(grouped.Défenseurs.length >= 3)
  assert.ok(grouped.Milieux.length >= 4)
  assert.ok(grouped.Attaquants.length >= 5)

  const searchDir = filterAndSortDirectory(demo, { search: 'Diallo', sortBy: 'overall' })
  assert.equal(searchDir.length, 1)
  assert.equal(searchDir[0].slug, 'a-diallo')
})

test('Governance & /api/players: excludes quarantined/unverified players, strips admin email PII, enforces RBAC and GK/outfield constraints', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-players-gov-'))
  const env = createCleanLocalEnv(path.join(tmpDir, 'governance.json'))

  try {
    // 1. Public GET /api/players returns only validated players (Minoungou Benedict), excluding quarantined/rejected ones
    const initialRes = await handlePublicPlayersGet(new Request('http://localhost/api/players'), env)
    assert.equal(initialRes.status, 200)
    const initialData = await initialRes.json()
    assert.equal(initialData.ok, true)
    assert.equal(initialData.provenance.quarantinedExcluded, true)
    const names = initialData.players.map((p) => p.name)
    assert.ok(names.includes('Minoungou Benedict'), 'Validated player must appear')
    assert.ok(!names.includes('Ayayi Charles Folly'), 'Quarantined GK without season verification must NOT leak publicly')
    assert.ok(!names.includes('Entrée externe — AFAD Plateau'), 'Rejected foreign entry must NOT leak publicly')

    // Validated player without stats has unavailable evaluation & null stats
    const benedict = initialData.players.find((p) => p.name === 'Minoungou Benedict')
    assert.equal(benedict.evaluation.status, 'unavailable')
    assert.equal(benedict.evaluation.overall, null)
    assert.equal(benedict.seasonStats.goals, null)
    assert.equal(benedict.seasonStats.assistsAvailability, 'unavailable')

    // Ensure adaptValidatedGovernancePlayer directly drops non-validated players
    assert.equal(
      adaptValidatedGovernancePlayer({
        id: 'fake-q',
        dedupeKey: 'afad-plateau::fake-q::2026-2027',
        fullName: 'Quarantined Player',
        clubSlug: 'afad-plateau',
        clubName: 'AFAD Plateau',
        season: '2026-2027',
        positionLabel: 'Attaquant',
        sourceLabel: 'afad.ci',
        sourceUrl: 'https://afad.ci',
        validationStatus: 'quarantined',
        clubOwnershipVerified: true,
        seasonVerified: true,
        quarantineReason: 'Season unverified',
        createdAt: '2026-12-17T00:00:00Z',
        updatedAt: '2026-12-17T00:00:00Z',
      }),
      null,
    )

    // 2. Authenticate viewer vs admin
    const viewerSessionRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'viewer@onze-ci.local', role: 'viewer' }),
      }),
      env,
    )
    const viewerSession = await viewerSessionRes.json()

    const adminSessionRes = await handleAdminSessionPost(
      new Request('http://localhost/api/admin/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'secretaire.admin@onze-ci.local', role: 'admin' }),
      }),
      env,
    )
    const adminSession = await adminSessionRes.json()

    // 3. Viewer cannot mutate player evaluation (403)
    const viewerWriteRes = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${viewerSession.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'update_player_evaluation',
          playerId: 'pl-afad-1',
          mode: 'calculated',
          attributes: { vit: 80, tir: 78, pas: 75, dri: 81, def: 45, phy: 76 },
          justification: 'Tentative en lecture seule',
        }),
      }),
      env,
    )
    assert.equal(viewerWriteRes.status, 403)

    // 4. Admin cannot evaluate a quarantined/unverified player (403)
    const quarantinedWriteRes = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminSession.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'update_player_evaluation',
          playerId: 'pl-asec-1',
          mode: 'calculated',
          attributes: { plo: 80, jpd: 75, ref: 82, pla: 81, prb: 79, phy: 80 },
          justification: 'Tentative sur joueur non validé',
        }),
      }),
      env,
    )
    assert.equal(quarantinedWriteRes.status, 403)

    // 4b. Admin cannot pass goalkeeper attributes onto an outfield player (400)
    const mismatchAttrRes = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminSession.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'update_player_evaluation',
          playerId: 'pl-afad-1',
          mode: 'calculated',
          attributes: { plo: 80, jpd: 75, ref: 82, pla: 81, prb: 79, phy: 80 },
          justification: 'Test rejet attributs gardien sur attaquant',
        }),
      }),
      env,
    )
    assert.equal(mismatchAttrRes.status, 400)

    // 5. Admin updates validated outfield player with weighted calculation + validated stats
    const validUpdateRes = await handleAdminGovernancePost(
      new Request('http://localhost/api/admin/governance', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminSession.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          action: 'update_player_evaluation',
          playerId: 'pl-afad-1',
          mode: 'calculated',
          attributes: { vit: 84, tir: 80, pas: 74, dri: 83, def: 40, phy: 77 },
          seasonStats: { appearances: 14, goals: 6, assists: 3, minutes: 1180 },
          justification: 'Validation comité technique J14 avec statistiques vérifiées',
        }),
      }),
      env,
    )
    assert.equal(validUpdateRes.status, 200)
    const updateBody = await validUpdateRes.json()
    assert.equal(updateBody.ok, true)
    assert.ok(updateBody.extra.evaluation.overall >= 70)
    assert.equal(updateBody.extra.evaluation.history.length, 1)

    // 6. Re-query public /api/players -> updated rating & stats are exposed, admin email is sanitized!
    const refreshedRes = await handlePublicPlayersGet(new Request('http://localhost/api/players'), env)
    assert.equal(refreshedRes.status, 200)
    const refreshed = await refreshedRes.json()
    const updatedBenedict = refreshed.players.find((p) => p.name === 'Minoungou Benedict')
    assert.equal(updatedBenedict.evaluation.status, 'calculated')
    assert.equal(updatedBenedict.evaluation.overall, updateBody.extra.evaluation.overall)
    assert.equal(updatedBenedict.seasonStats.goals, 6)
    assert.equal(updatedBenedict.seasonStats.assists, 3)
    assert.equal(updatedBenedict.seasonStats.assistsAvailability, 'validated_decisive')
    assert.equal(updatedBenedict.evaluation.validatedBy, 'Comité éditorial ONZE CI')
    assert.ok(!JSON.stringify(refreshed).includes('secretaire.admin@onze-ci.local'), 'Public API must never leak admin emails')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Watchlist editorial (/joueurs-a-suivre): builds curated sections, enforces verified youth age <= 22, supports extensible config, and isolates portraits', () => {
  const demo = getDemoPublicPlayers(DEFAULT_SEASON)

  // 1. All 16 demo players resolve illustrative local /players/ portraits without touching validated governance
  for (const player of demo) {
    assert.ok(player.portraitUrl && player.portraitUrl.startsWith('/players/'), `Missing demo portrait for ${player.slug}`)
    const fallback = getDemoPortraitForPositionGroup(player.positionGroup)
    assert.ok(fallback.startsWith('/players/demo-'), `Expected local demo portrait fallback for ${player.positionGroup}`)
  }

  // Validated governance player without collected photo must stay null (never filled with illustrative demo photo)
  const validatedNoPhoto = adaptValidatedGovernancePlayer({
    id: 'val-no-photo',
    dedupeKey: 'asec-mimosas::joueur-valide::2026-2027',
    fullName: 'Joueur Validé Sans Photo',
    clubSlug: 'asec-mimosas',
    clubName: 'ASEC Mimosas',
    season: DEFAULT_SEASON,
    positionLabel: 'Milieu central',
    sourceLabel: 'asec.ci',
    sourceUrl: 'https://asec.ci',
    validationStatus: 'validated',
    clubOwnershipVerified: true,
    seasonVerified: true,
    createdAt: '2026-12-17T00:00:00Z',
    updatedAt: '2026-12-17T00:00:00Z',
  })
  assert.ok(validatedNoPhoto)
  assert.equal(validatedNoPhoto.portraitUrl, null)
  assert.equal(validatedNoPhoto.thumbnailUrl, null)

  // 2. Full demo watchlist includes headline + 5 editorial categories, and youth entries are strictly age <= 22
  const model = buildWatchlistSections(demo, { season: DEFAULT_SEASON })
  assert.ok(model.headline, 'Must elect a headline spotlight player')
  assert.ok(model.totalCurated >= 10)
  const sectionIds = model.sections.map((s) => s.id)
  assert.deepEqual(sectionIds, ['offensive', 'midfield', 'defense', 'goalkeeper', 'youth'])

  const youthSection = model.sections.find((s) => s.id === 'youth')
  assert.ok(youthSection && youthSection.items.length >= 2)
  for (const item of youthSection.items) {
    assert.ok(
      item.player.age !== null && item.player.age <= YOUTH_MAX_AGE_VERIFIED,
      `Youth entry ${item.player.name} must have known age <= ${YOUTH_MAX_AGE_VERIFIED}`,
    )
  }

  // 3. Strict guard: when validated players have age === null (or > 22), youth section must NEVER be fabricated
  const noAgePool = demo.slice(0, 4).map((p) => ({
    ...p,
    dataOrigin: 'validated_governance',
    age: null,
  }))
  const noAgeWatchlist = buildWatchlistSections(noAgePool, { season: DEFAULT_SEASON, config: [] })
  assert.equal(
    noAgeWatchlist.sections.some((s) => s.id === 'youth'),
    false,
    'Youth section must never be created when ages are unknown',
  )

  // Even if config explicitly targets 'youth', unknown/older age is filtered out
  const forcedYouth = buildWatchlistSections(
    [{ ...demo[0], age: null }, { ...demo[1], age: 27 }],
    {
      season: DEFAULT_SEASON,
      config: [
        {
          playerSlug: demo[0].slug,
          category: 'youth',
          editorialTag: 'TEST',
          headline: 'Ne doit pas passer',
          summary: 'Âge nul interdit.',
        },
        {
          playerSlug: demo[1].slug,
          category: 'youth',
          editorialTag: 'TEST',
          headline: 'Ne doit pas passer',
          summary: 'Âge > 22 interdit.',
        },
      ],
    },
  )
  assert.equal(forcedYouth.sections.some((s) => s.id === 'youth'), false)

  // 4. Config extensibility: custom config updates selection cleanly without touching components
  assert.ok(WATCHLIST_EDITORIAL_CONFIG.length >= 12)
  const customWatchlist = buildWatchlistSections(demo, {
    season: DEFAULT_SEASON,
    config: [
      {
        playerSlug: 'a-diallo',
        category: 'headline',
        editorialTag: 'UNE GARDIEN',
        headline: 'Gardien à la une',
        summary: 'Sélection modifiable par configuration.',
      },
      {
        playerSlug: 's-traore',
        category: 'offensive',
        editorialTag: 'ATTAQUE',
        headline: 'Finisseur suivi',
        summary: 'Uniquement les slots configurés.',
      },
    ],
  })
  assert.equal(customWatchlist.headline?.player.slug, 'a-diallo')
  assert.equal(customWatchlist.sections.length, 1)
  assert.equal(customWatchlist.sections[0].items[0].player.slug, 's-traore')
})

test('Homepage showcases & routing: Top 3 Scorers/Assists ordering and /joueurs-a-suivre route wiring', () => {
  const demo = getDemoPublicPlayers(DEFAULT_SEASON)
  const top3Scorers = rankTopScorers(demo, { season: DEFAULT_SEASON }).entries.slice(0, 3)
  const top3Assists = rankTopAssists(demo, { season: DEFAULT_SEASON }).entries.slice(0, 3)

  assert.equal(top3Scorers.length, 3)
  assert.equal(top3Scorers[0].displayRank, '1er ex æquo')
  assert.equal(top3Scorers[0].primaryValue, 12)
  assert.equal(top3Scorers[1].displayRank, '1er ex æquo')
  assert.equal(top3Scorers[1].primaryValue, 12)
  assert.ok(top3Scorers[2].primaryValue <= 12)

  assert.equal(top3Assists.length, 3)
  assert.equal(top3Assists[0].player.slug, 'k-doumbia')
  assert.equal(top3Assists[0].primaryValue, 10)
  assert.equal(top3Assists[0].displayRank, '1er')

  const repoRoot = path.resolve(import.meta.dirname, '..', '..')
  const routeTree = fs.readFileSync(path.join(repoRoot, 'src/routeTree.gen.ts'), 'utf8')
  assert.ok(routeTree.includes("'/joueurs-a-suivre'"), 'Generated route tree must expose /joueurs-a-suivre')

  const homeDashboard = fs.readFileSync(path.join(repoRoot, 'src/components/home-dashboard.tsx'), 'utf8')
  assert.ok(homeDashboard.includes('to="/joueurs-a-suivre"'), 'Homepage Joueurs à suivre must link to /joueurs-a-suivre')
  assert.ok(homeDashboard.includes("search={{ tab: 'scorers' }}"), 'Homepage scorers must link to /joueurs?tab=scorers')
  assert.ok(homeDashboard.includes("search={{ tab: 'assists' }}"), 'Homepage assists must link to /joueurs?tab=assists')
  assert.ok(homeDashboard.includes('MEILLEURS BUTEURS'))
  assert.ok(homeDashboard.includes('MEILLEURS PASSEURS'))
})

