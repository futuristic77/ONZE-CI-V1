import type { AdminPlayerGovernanceItem } from './admin-types.ts'
import {
  CLUBS,
  PLAYERS,
  getClubBySlug,
  getPlayerThumbnailUrl,
  type CardFamily,
  type ClubProfile,
  type PlayerCareerEntry,
  type PlayerCardVariant,
  type PlayerProfile,
} from './onze-data.ts'
import {
  computePlayerEvaluation,
  normalizePositionToGroup,
  type GoalkeeperRatings,
  type OutfieldRatings,
  type PlayerEvaluationHistoryEntry,
  type PlayerEvaluationResult,
  type PlayerPositionGroup,
} from './player-rating.ts'

export type PlayerDataOrigin = 'validated_governance' | 'demo_showcase'

export type AssistsAvailability = 'validated_decisive' | 'demo_illustrative' | 'unavailable'

export interface PublicPlayerSeasonStats {
  season: string
  appearances: number | null
  starts: number | null
  minutes: number | null
  goals: number | null
  assists: number | null
  assistsAvailability: AssistsAvailability
  yellowCards: number | null
  redCards: number | null
  // Spécifiques aux gardiens
  saves: number | null
  goalsConceded: number | null
  cleanSheets: number | null
  shotsOnTargetFaced: number | null
}

export interface PublicPlayerSeasonHistoryRow {
  season: string
  clubName: string
  clubSlug: string
  appearances: number | null
  goals: number | null
  assists: number | null
  cleanSheets: number | null
  overall: number | null
  evaluationStatus: PlayerEvaluationResult['status']
}

export interface PublicPlayerRecord {
  id: string
  slug: string
  name: string
  firstName: string
  lastName: string
  shirtNumber: number | null
  positionCode: string
  positionLabel: string
  positionGroup: PlayerPositionGroup
  clubSlug: string
  clubName: string
  clubShortName: string
  clubPrimaryColor: string
  clubSecondaryColor: string
  nationality: string | null
  age: number | null
  height: string | null
  foot: string | null
  international: string | null
  portraitUrl: string | null
  thumbnailUrl: string | null
  dataOrigin: PlayerDataOrigin
  sourceLabel: string
  sourceUrl: string | null
  season: string
  seasonStats: PublicPlayerSeasonStats
  evaluation: PlayerEvaluationResult
  strengths: string[]
  improvements: string[]
  career: PlayerCareerEntry[]
  awards: string[]
  cards: PlayerCardVariant[]
  seasonHistory: PublicPlayerSeasonHistoryRow[]
}

export interface RankedEntry<T = PublicPlayerRecord> {
  player: T
  rank: number
  displayRank: string
  isTied: boolean
  primaryValue: number
}

export interface GoalkeeperRankedEntry {
  player: PublicPlayerRecord
  rank: number
  displayRank: string
  isTied: boolean
  appearances: number | null
  saves: number | null
  goalsConceded: number | null
  cleanSheets: number | null
  savePercentage: number | null
  savePercentageReliable: boolean
  missingIndicators: string[]
}

export interface LeaderboardAvailability {
  available: boolean
  totalEligible: number
  unavailableCount: number
  reason: string | null
}

export type DirectorySortKey = 'overall' | 'goals' | 'assists' | 'decisive' | 'appearances' | 'name'

export const DEFAULT_SEASON = '2026-2027'

/**
 * Profils gardiens dédiés pour les joueurs de démonstration existants dans `onze-data.ts`.
 * Aucun attribut de champ (VIT/TIR/PAS/DRI/DEF/PHY) n'est appliqué aux gardiens.
 */
const DEMO_GOALKEEPER_PROFILES: Record<
  string,
  {
    attributes: GoalkeeperRatings
    gkStats: { saves: number | null; goalsConceded: number; cleanSheets: number; shotsOnTargetFaced: number | null }
  }
> = {
  'a-diallo': {
    attributes: { plo: 82, jpd: 79, ref: 86, pla: 83, prb: 80, phy: 84 },
    gkStats: { saves: 61, goalsConceded: 16, cleanSheets: 10, shotsOnTargetFaced: 77 },
  },
  'b-cisse': {
    attributes: { plo: 84, jpd: 78, ref: 85, pla: 84, prb: 82, phy: 83 },
    gkStats: { saves: 56, goalsConceded: 14, cleanSheets: 9, shotsOnTargetFaced: 70 },
  },
  'm-toure': {
    attributes: { plo: 78, jpd: 74, ref: 81, pla: 79, prb: 78, phy: 80 },
    gkStats: { saves: 47, goalsConceded: 16, cleanSheets: 7, shotsOnTargetFaced: 63 },
  },
  coulibaly: {
    attributes: { plo: 80, jpd: 76, ref: 84, pla: 82, prb: 79, phy: 85 },
    // Intentionnellement incomplet sur shotsOnTargetFaced / saves pour illustrer le garde-fou % arrêts
    gkStats: { saves: null, goalsConceded: 9, cleanSheets: 6, shotsOnTargetFaced: null },
  },
}

const DEMO_SEASON_HISTORY: Record<string, PublicPlayerSeasonHistoryRow[]> = {
  'koffi-yao': [
    {
      season: '2025-2026',
      clubName: 'ASEC Mimosas',
      clubSlug: 'asec-mimosas',
      appearances: 24,
      goals: 7,
      assists: 6,
      cleanSheets: null,
      overall: 84,
      evaluationStatus: 'calculated',
    },
    {
      season: '2024-2025',
      clubName: 'FC San Pedro',
      clubSlug: 'fc-san-pedro',
      appearances: 26,
      goals: 6,
      assists: 4,
      cleanSheets: null,
      overall: 80,
      evaluationStatus: 'calculated',
    },
  ],
  's-kone': [
    {
      season: '2025-2026',
      clubName: 'Stade d’Abidjan',
      clubSlug: 'stade-abidjan',
      appearances: 26,
      goals: 10,
      assists: 4,
      cleanSheets: null,
      overall: 82,
      evaluationStatus: 'calculated',
    },
  ],
  's-traore': [
    {
      season: '2025-2026',
      clubName: 'AFAD Plateau',
      clubSlug: 'afad-plateau',
      appearances: 22,
      goals: 10,
      assists: 3,
      cleanSheets: null,
      overall: 83,
      evaluationStatus: 'calculated',
    },
  ],
  'k-doumbia': [
    {
      season: '2025-2026',
      clubName: 'Stella Club',
      clubSlug: 'stella-club',
      appearances: 26,
      goals: 6,
      assists: 7,
      cleanSheets: null,
      overall: 81,
      evaluationStatus: 'calculated',
    },
  ],
  'a-diallo': [
    {
      season: '2025-2026',
      clubName: 'AFAD Plateau',
      clubSlug: 'afad-plateau',
      appearances: 22,
      goals: 0,
      assists: 0,
      cleanSheets: 9,
      overall: 81,
      evaluationStatus: 'calculated',
    },
  ],
  'b-cisse': [
    {
      season: '2025-2026',
      clubName: 'FC San Pedro',
      clubSlug: 'fc-san-pedro',
      appearances: 24,
      goals: 0,
      assists: 0,
      cleanSheets: 11,
      overall: 82,
      evaluationStatus: 'calculated',
    },
  ],
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { firstName: '', lastName: '' }
  if (parts.length === 1) return { firstName: '', lastName: parts[0] }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') }
}

function slugifyPlayerName(fullName: string): string {
  return normalizeSearchText(fullName).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

function findClubMeta(clubSlug: string, fallbackName?: string): Pick<ClubProfile, 'slug' | 'name' | 'shortName' | 'primaryColor' | 'secondaryColor'> {
  const found = CLUBS.find((c) => c.slug === clubSlug)
  if (found) return found
  const label = fallbackName ?? clubSlug
  return {
    slug: clubSlug,
    name: label,
    shortName: label.split(/\s+/)[0]?.toUpperCase().slice(0, 8) || clubSlug.toUpperCase().slice(0, 8),
    primaryColor: '#0EA652',
    secondaryColor: '#F27D16',
  }
}

export function getDemoPortraitForPositionGroup(positionGroup: PlayerPositionGroup): string {
  switch (positionGroup) {
    case 'Gardiens':
      return '/players/demo-goalkeeper.png'
    case 'Défenseurs':
      return '/players/demo-defender.png'
    case 'Milieux':
      return '/players/demo-midfielder.png'
    case 'Attaquants':
    default:
      return '/players/demo-forward.png'
  }
}

export function adaptDemoPlayer(p: PlayerProfile, season = DEFAULT_SEASON): PublicPlayerRecord {
  const club = getClubBySlug(p.clubSlug)
  const isGk = p.positionGroup === 'Gardiens'
  const gkMeta = isGk ? DEMO_GOALKEEPER_PROFILES[p.slug] : undefined
  const resolvedDemoPortrait = p.portraitUrl ?? getDemoPortraitForPositionGroup(p.positionGroup)

  const evaluation = computePlayerEvaluation({
    positionGroup: p.positionGroup,
    positionCode: p.positionCode,
    outfieldAttributes: isGk ? null : (p.radar as OutfieldRatings),
    goalkeeperAttributes: isGk ? gkMeta?.attributes ?? null : null,
  })

  const currentSeasonRow: PublicPlayerSeasonHistoryRow = {
    season,
    clubName: p.clubName,
    clubSlug: p.clubSlug,
    appearances: p.seasonStats.appearances,
    goals: p.seasonStats.goals,
    assists: p.seasonStats.assists,
    cleanSheets: isGk ? (gkMeta?.gkStats.cleanSheets ?? null) : null,
    overall: evaluation.overall,
    evaluationStatus: evaluation.status,
  }

  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    firstName: p.firstName,
    lastName: p.lastName,
    shirtNumber: p.shirtNumber,
    positionCode: p.positionCode,
    positionLabel: p.positionLabel,
    positionGroup: p.positionGroup,
    clubSlug: p.clubSlug,
    clubName: p.clubName,
    clubShortName: club.shortName,
    clubPrimaryColor: club.primaryColor,
    clubSecondaryColor: club.secondaryColor,
    nationality: p.nationality,
    age: p.age,
    height: p.height,
    foot: p.foot,
    international: p.international,
    portraitUrl: resolvedDemoPortrait,
    thumbnailUrl: getPlayerThumbnailUrl(p.portraitUrl) ?? resolvedDemoPortrait,
    dataOrigin: 'demo_showcase',
    sourceLabel: 'Jeu éditorial de démonstration ONZE CI',
    sourceUrl: null,
    season,
    seasonStats: {
      season,
      appearances: p.seasonStats.appearances,
      starts: p.seasonStats.starts,
      minutes: p.seasonStats.minutes,
      goals: p.seasonStats.goals,
      assists: p.seasonStats.assists,
      assistsAvailability: 'demo_illustrative',
      yellowCards: p.seasonStats.yellowCards,
      redCards: null,
      saves: isGk ? (gkMeta?.gkStats.saves ?? null) : null,
      goalsConceded: isGk ? (gkMeta?.gkStats.goalsConceded ?? null) : null,
      cleanSheets: isGk ? (gkMeta?.gkStats.cleanSheets ?? null) : null,
      shotsOnTargetFaced: isGk ? (gkMeta?.gkStats.shotsOnTargetFaced ?? null) : null,
    },
    evaluation,
    strengths: p.strengths,
    improvements: p.improvements,
    career: p.career,
    awards: p.awards,
    cards: p.cards,
    seasonHistory: [currentSeasonRow, ...(DEMO_SEASON_HISTORY[p.slug] ?? [])],
  }
}

export function getDemoPublicPlayers(season = DEFAULT_SEASON): PublicPlayerRecord[] {
  return PLAYERS.map((p) => adaptDemoPlayer(p, season))
}

/**
 * Convertit uniquement les joueurs validés et vérifiés de la gouvernance serveur
 * (`validationStatus === 'validated' && clubOwnershipVerified && seasonVerified`).
 * Les joueurs en quarantaine ou rejetés ne sont JAMAIS exposés publiquement.
 */
export function adaptValidatedGovernancePlayer(item: AdminPlayerGovernanceItem): PublicPlayerRecord | null {
  if (item.validationStatus !== 'validated' || !item.clubOwnershipVerified || !item.seasonVerified) {
    return null
  }

  const club = findClubMeta(item.clubSlug, item.clubName)
  const { firstName, lastName } = splitName(item.fullName)
  const positionGroup = normalizePositionToGroup(item.positionCode, item.positionLabel)
  const positionCode =
    item.positionCode ??
    (positionGroup === 'Gardiens'
      ? 'GB'
      : positionGroup === 'Défenseurs'
        ? 'DEF'
        : positionGroup === 'Milieux'
          ? 'MC'
          : 'ATT')

  const rawStats = item.seasonStats ?? null
  const isGk = positionGroup === 'Gardiens'

  const evalRecord = item.evaluation ?? null
  const evaluation = computePlayerEvaluation({
    positionGroup,
    positionCode,
    outfieldAttributes:
      !isGk && evalRecord?.attributes ? (evalRecord.attributes as Partial<Record<keyof OutfieldRatings, number | null>>) : null,
    goalkeeperAttributes:
      isGk && evalRecord?.attributes ? (evalRecord.attributes as Partial<Record<keyof GoalkeeperRatings, number | null>>) : null,
    manualOverride:
      evalRecord && evalRecord.status !== 'unavailable'
        ? {
            status: evalRecord.status,
            overall: evalRecord.overall,
            attributes: evalRecord.attributes,
            method: evalRecord.method,
            updatedBy: evalRecord.updatedBy,
            updatedAt: evalRecord.updatedAt,
            justification: evalRecord.justification,
            history: evalRecord.history as PlayerEvaluationHistoryEntry[] | undefined,
          }
        : null,
    unavailableReason:
      'Aucune source active ne fournit encore de métriques individuelles validées pour ce joueur ; évaluation en attente de validation éditoriale.',
  })

  const hasAssists = typeof rawStats?.assists === 'number'
  const slug = item.slug || slugifyPlayerName(item.fullName)

  return {
    id: item.id,
    slug,
    name: item.fullName,
    firstName,
    lastName,
    shirtNumber: typeof item.shirtNumber === 'number' ? item.shirtNumber : null,
    positionCode,
    positionLabel: item.positionLabel,
    positionGroup,
    clubSlug: item.clubSlug,
    clubName: item.clubName,
    clubShortName: club.shortName,
    clubPrimaryColor: club.primaryColor,
    clubSecondaryColor: club.secondaryColor,
    nationality: item.nationality ?? null,
    age: typeof item.age === 'number' ? item.age : null,
    height: item.height ?? null,
    foot: item.preferredFoot ?? null,
    international: null,
    portraitUrl: item.portraitUrl ?? null,
    thumbnailUrl: getPlayerThumbnailUrl(item.portraitUrl ?? null),
    dataOrigin: 'validated_governance',
    sourceLabel: `Source validée · ${item.source}`,
    sourceUrl: item.sourceUrl || null,
    season: item.season,
    seasonStats: {
      season: item.season,
      appearances: typeof rawStats?.appearances === 'number' ? rawStats.appearances : null,
      starts: typeof rawStats?.starts === 'number' ? rawStats.starts : null,
      minutes: typeof rawStats?.minutes === 'number' ? rawStats.minutes : null,
      goals: typeof rawStats?.goals === 'number' ? rawStats.goals : null,
      assists: hasAssists ? (rawStats?.assists as number) : null,
      assistsAvailability: hasAssists ? 'validated_decisive' : 'unavailable',
      yellowCards: typeof rawStats?.yellowCards === 'number' ? rawStats.yellowCards : null,
      redCards: typeof rawStats?.redCards === 'number' ? rawStats.redCards : null,
      saves: isGk && typeof rawStats?.saves === 'number' ? rawStats.saves : null,
      goalsConceded: isGk && typeof rawStats?.goalsConceded === 'number' ? rawStats.goalsConceded : null,
      cleanSheets: isGk && typeof rawStats?.cleanSheets === 'number' ? rawStats.cleanSheets : null,
      shotsOnTargetFaced:
        isGk && typeof rawStats?.shotsOnTargetFaced === 'number' ? rawStats.shotsOnTargetFaced : null,
    },
    evaluation,
    strengths: [],
    improvements: [],
    career: [
      ...(item.clubTransferHistory ?? []).map((tr) => ({
        period: tr.season,
        club: `${tr.fromClubName} → ${tr.toClubName}`,
        clubSlug: tr.toClubSlug,
        summary: tr.note || 'Mouvement de club validé éditorialement',
        highlight: false,
      })),
      {
        period: item.season,
        club: item.clubName,
        clubSlug: item.clubSlug,
        summary: `Source vérifiée (${item.source})`,
        highlight: true,
      },
    ],
    awards: [],
    cards: [],
    seasonHistory: [],
  }
}

export function formatOrdinalRank(rank: number, isTied: boolean): string {
  const base = rank === 1 ? '1er' : `${rank}e`
  return isTied ? `${base} ex æquo` : base
}

function assignTieRanks<T>(
  sorted: T[],
  getScore: (item: T) => number,
): Array<{ item: T; rank: number; displayRank: string; isTied: boolean; primaryValue: number }> {
  const valueCounts = new Map<number, number>()
  for (const item of sorted) {
    const val = getScore(item)
    valueCounts.set(val, (valueCounts.get(val) ?? 0) + 1)
  }

  let lastValue: number | null = null
  let currentRank = 0
  return sorted.map((item, idx) => {
    const val = getScore(item)
    if (lastValue === null || val !== lastValue) {
      currentRank = idx + 1
      lastValue = val
    }
    const isTied = (valueCounts.get(val) ?? 0) > 1
    return {
      item,
      rank: currentRank,
      displayRank: formatOrdinalRank(currentRank, isTied),
      isTied,
      primaryValue: val,
    }
  })
}

export interface RankingFilterOptions {
  season?: string
  clubSlug?: string | 'all'
  positionGroup?: PlayerPositionGroup | 'Tous'
}

function applyCommonFilters(
  players: readonly PublicPlayerRecord[],
  options: RankingFilterOptions = {},
): PublicPlayerRecord[] {
  return players.filter((p) => {
    if (options.season && p.season !== options.season) return false
    if (options.clubSlug && options.clubSlug !== 'all' && p.clubSlug !== options.clubSlug) return false
    if (options.positionGroup && options.positionGroup !== 'Tous' && p.positionGroup !== options.positionGroup) {
      return false
    }
    return true
  })
}

export function rankTopScorers(
  players: readonly PublicPlayerRecord[],
  options: RankingFilterOptions = {},
): { entries: RankedEntry[]; availability: LeaderboardAvailability } {
  const scoped = applyCommonFilters(players, options)
  const eligible = scoped.filter((p) => p.seasonStats.goals !== null && p.seasonStats.goals > 0)
  const unavailableCount = scoped.filter((p) => p.seasonStats.goals === null).length

  if (eligible.length === 0) {
    return {
      entries: [],
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount,
        reason:
          unavailableCount > 0
            ? 'Les buts individuels ne sont pas encore disponibles dans les données validées de cette sélection.'
            : 'Aucun buteur recensé pour cette sélection.',
      },
    }
  }

  const sorted = [...eligible].sort((a, b) => {
    const gDiff = (b.seasonStats.goals ?? 0) - (a.seasonStats.goals ?? 0)
    if (gDiff !== 0) return gDiff
    // À égalité de buts : moins de minutes jouées ou moins de matchs = meilleur ratio
    const mA = a.seasonStats.minutes ?? Number.MAX_SAFE_INTEGER
    const mB = b.seasonStats.minutes ?? Number.MAX_SAFE_INTEGER
    if (mA !== mB) return mA - mB
    const ovrDiff = (b.evaluation.overall ?? -1) - (a.evaluation.overall ?? -1)
    if (ovrDiff !== 0) return ovrDiff
    return a.name.localeCompare(b.name, 'fr')
  })

  const ranked = assignTieRanks(sorted, (p) => p.seasonStats.goals ?? 0).map((r) => ({
    player: r.item,
    rank: r.rank,
    displayRank: r.displayRank,
    isTied: r.isTied,
    primaryValue: r.primaryValue,
  }))

  return {
    entries: ranked,
    availability: {
      available: true,
      totalEligible: ranked.length,
      unavailableCount,
      reason: null,
    },
  }
}

export function rankTopAssists(
  players: readonly PublicPlayerRecord[],
  options: RankingFilterOptions = {},
): { entries: RankedEntry[]; availability: LeaderboardAvailability } {
  const scoped = applyCommonFilters(players, options)
  const eligible = scoped.filter(
    (p) =>
      p.seasonStats.assists !== null &&
      p.seasonStats.assists > 0 &&
      p.seasonStats.assistsAvailability !== 'unavailable',
  )
  const unavailableCount = scoped.filter(
    (p) => p.seasonStats.assists === null || p.seasonStats.assistsAvailability === 'unavailable',
  ).length

  if (eligible.length === 0) {
    return {
      entries: [],
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount,
        reason:
          'Statistique indisponible : les sources actuelles ne fournissent pas encore les passes décisives validées (jamais déduites des passes réussies ou centres).',
      },
    }
  }

  const sorted = [...eligible].sort((a, b) => {
    const aDiff = (b.seasonStats.assists ?? 0) - (a.seasonStats.assists ?? 0)
    if (aDiff !== 0) return aDiff
    const mA = a.seasonStats.minutes ?? Number.MAX_SAFE_INTEGER
    const mB = b.seasonStats.minutes ?? Number.MAX_SAFE_INTEGER
    if (mA !== mB) return mA - mB
    const ovrDiff = (b.evaluation.overall ?? -1) - (a.evaluation.overall ?? -1)
    if (ovrDiff !== 0) return ovrDiff
    return a.name.localeCompare(b.name, 'fr')
  })

  const ranked = assignTieRanks(sorted, (p) => p.seasonStats.assists ?? 0).map((r) => ({
    player: r.item,
    rank: r.rank,
    displayRank: r.displayRank,
    isTied: r.isTied,
    primaryValue: r.primaryValue,
  }))

  return {
    entries: ranked,
    availability: {
      available: true,
      totalEligible: ranked.length,
      unavailableCount,
      reason: null,
    },
  }
}

export function rankMostDecisive(
  players: readonly PublicPlayerRecord[],
  options: RankingFilterOptions = {},
): { entries: RankedEntry[]; availability: LeaderboardAvailability } {
  const scoped = applyCommonFilters(players, options)
  const eligible = scoped.filter(
    (p) =>
      p.seasonStats.goals !== null &&
      p.seasonStats.assists !== null &&
      p.seasonStats.assistsAvailability !== 'unavailable' &&
      p.seasonStats.goals + p.seasonStats.assists > 0,
  )
  const unavailableCount = scoped.length - eligible.length

  if (eligible.length === 0) {
    return {
      entries: [],
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount,
        reason:
          'Classement indisponible : le calcul buts + passes décisives exige des données validées pour les deux indicateurs.',
      },
    }
  }

  const sorted = [...eligible].sort((a, b) => {
    const totA = (a.seasonStats.goals ?? 0) + (a.seasonStats.assists ?? 0)
    const totB = (b.seasonStats.goals ?? 0) + (b.seasonStats.assists ?? 0)
    if (totB !== totA) return totB - totA
    const gDiff = (b.seasonStats.goals ?? 0) - (a.seasonStats.goals ?? 0)
    if (gDiff !== 0) return gDiff
    return a.name.localeCompare(b.name, 'fr')
  })

  const ranked = assignTieRanks(
    sorted,
    (p) => (p.seasonStats.goals ?? 0) + (p.seasonStats.assists ?? 0),
  ).map((r) => ({
    player: r.item,
    rank: r.rank,
    displayRank: r.displayRank,
    isTied: r.isTied,
    primaryValue: r.primaryValue,
  }))

  return {
    entries: ranked,
    availability: {
      available: true,
      totalEligible: ranked.length,
      unavailableCount,
      reason: null,
    },
  }
}

export function rankGoalkeepers(
  players: readonly PublicPlayerRecord[],
  options: Omit<RankingFilterOptions, 'positionGroup'> = {},
): {
  entries: GoalkeeperRankedEntry[]
  hasIncompleteIndicators: boolean
  incompleteWarning: string | null
  availability: LeaderboardAvailability
} {
  const scoped = applyCommonFilters(players, { ...options, positionGroup: 'Gardiens' })
  if (scoped.length === 0) {
    return {
      entries: [],
      hasIncompleteIndicators: false,
      incompleteWarning: null,
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount: 0,
        reason: 'Aucun gardien disponible dans cette sélection.',
      },
    }
  }

  // Vérifier si au moins un indicateur statistique gardien est présent
  const measurable = scoped.filter(
    (p) =>
      p.seasonStats.appearances !== null ||
      p.seasonStats.cleanSheets !== null ||
      p.seasonStats.saves !== null ||
      p.seasonStats.goalsConceded !== null,
  )

  if (measurable.length === 0) {
    return {
      entries: scoped.map((p, idx) => ({
        player: p,
        rank: idx + 1,
        displayRank: 'Non classé',
        isTied: false,
        appearances: null,
        saves: null,
        goalsConceded: null,
        cleanSheets: null,
        savePercentage: null,
        savePercentageReliable: false,
        missingIndicators: ['Matchs', 'Arrêts', 'Buts encaissés', 'Clean sheets', "% d'arrêts"],
      })),
      hasIncompleteIndicators: true,
      incompleteWarning:
        'Indicateurs gardiens indisponibles dans les sources validées actuelles : classement statistique non établi afin d’éviter tout tri artificiel.',
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount: scoped.length,
        reason: 'Statistiques de gardiens indisponibles (matchs, arrêts, buts encaissés, clean sheets).',
      },
    }
  }

  const enriched = scoped.map((p) => {
    const s = p.seasonStats
    const missing: string[] = []
    if (s.appearances === null) missing.push('Matchs')
    if (s.saves === null) missing.push('Arrêts')
    if (s.goalsConceded === null) missing.push('Buts encaissés')
    if (s.cleanSheets === null) missing.push('Clean sheets')

    // % d'arrêts calculé UNIQUEMENT si arrêts et tirs cadrés subis (ou arrêts + buts encaissés) sont fiables
    let savePct: number | null = null
    let saveReliable = false
    if (s.saves !== null && s.shotsOnTargetFaced !== null && s.shotsOnTargetFaced > 0) {
      savePct = Number(((s.saves / s.shotsOnTargetFaced) * 100).toFixed(1))
      saveReliable = true
    } else if (s.saves !== null && s.goalsConceded !== null && s.saves + s.goalsConceded > 0) {
      savePct = Number(((s.saves / (s.saves + s.goalsConceded)) * 100).toFixed(1))
      saveReliable = true
    } else {
      missing.push("% d'arrêts")
    }

    return {
      player: p,
      appearances: s.appearances,
      saves: s.saves,
      goalsConceded: s.goalsConceded,
      cleanSheets: s.cleanSheets,
      savePercentage: savePct,
      savePercentageReliable: saveReliable,
      missingIndicators: missing,
    }
  })

  const sorted = [...enriched].sort((a, b) => {
    const csDiff = (b.cleanSheets ?? -1) - (a.cleanSheets ?? -1)
    if (csDiff !== 0) return csDiff
    const svDiff = (b.savePercentage ?? -1) - (a.savePercentage ?? -1)
    if (svDiff !== 0) return svDiff
    const gaA = a.goalsConceded ?? Number.MAX_SAFE_INTEGER
    const gaB = b.goalsConceded ?? Number.MAX_SAFE_INTEGER
    if (gaA !== gaB) return gaA - gaB
    return a.player.name.localeCompare(b.player.name, 'fr')
  })

  const anyMissing = sorted.some((e) => e.missingIndicators.length > 0)
  const ranked = assignTieRanks(sorted, (e) => e.cleanSheets ?? -1).map((r) => ({
    ...r.item,
    rank: r.item.cleanSheets === null ? 0 : r.rank,
    displayRank: r.item.cleanSheets === null ? 'Incomplet' : r.displayRank,
    isTied: r.item.cleanSheets === null ? false : r.isTied,
  }))

  return {
    entries: ranked,
    hasIncompleteIndicators: anyMissing,
    incompleteWarning: anyMissing
      ? 'Certains gardiens disposent d’indicateurs partiels (ex. arrêts ou tirs cadrés subis absents) : le pourcentage d’arrêts n’est affiché que lorsqu’il est calculable à partir de données fiables.'
      : null,
    availability: {
      available: true,
      totalEligible: measurable.length,
      unavailableCount: scoped.length - measurable.length,
      reason: null,
    },
  }
}

export function rankByOverallRating(
  players: readonly PublicPlayerRecord[],
  options: RankingFilterOptions = {},
): { entries: RankedEntry[]; availability: LeaderboardAvailability } {
  const scoped = applyCommonFilters(players, options)
  const eligible = scoped.filter((p) => p.evaluation.overall !== null)
  const unavailableCount = scoped.length - eligible.length

  if (eligible.length === 0) {
    return {
      entries: [],
      availability: {
        available: false,
        totalEligible: 0,
        unavailableCount,
        reason:
          'Évaluation indisponible : aucune note générale n’est encore calculée ou validée pour cette sélection.',
      },
    }
  }

  const sorted = [...eligible].sort((a, b) => {
    const ovrDiff = (b.evaluation.overall ?? 0) - (a.evaluation.overall ?? 0)
    if (ovrDiff !== 0) return ovrDiff
    const appDiff = (b.seasonStats.appearances ?? 0) - (a.seasonStats.appearances ?? 0)
    if (appDiff !== 0) return appDiff
    return a.name.localeCompare(b.name, 'fr')
  })

  const ranked = assignTieRanks(sorted, (p) => p.evaluation.overall ?? 0).map((r) => ({
    player: r.item,
    rank: r.rank,
    displayRank: r.displayRank,
    isTied: r.isTied,
    primaryValue: r.primaryValue,
  }))

  return {
    entries: ranked,
    availability: {
      available: true,
      totalEligible: ranked.length,
      unavailableCount,
      reason: null,
    },
  }
}

export interface DirectoryQueryOptions {
  search?: string
  clubSlug?: string | 'all'
  positionGroup?: PlayerPositionGroup | 'Tous'
  season?: string
  sortBy?: DirectorySortKey
}

export function filterAndSortDirectory(
  players: readonly PublicPlayerRecord[],
  options: DirectoryQueryOptions = {},
): PublicPlayerRecord[] {
  const q = normalizeSearchText(options.search ?? '')
  const filtered = players.filter((p) => {
    if (options.season && p.season !== options.season) return false
    if (options.clubSlug && options.clubSlug !== 'all' && p.clubSlug !== options.clubSlug) return false
    if (options.positionGroup && options.positionGroup !== 'Tous' && p.positionGroup !== options.positionGroup) {
      return false
    }
    if (q) {
      const hay = normalizeSearchText(
        `${p.name} ${p.clubName} ${p.clubShortName} ${p.positionLabel} ${p.positionCode}`,
      )
      if (!hay.includes(q)) return false
    }
    return true
  })

  const sortBy = options.sortBy ?? 'overall'
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'goals': {
        const diff = (b.seasonStats.goals ?? -1) - (a.seasonStats.goals ?? -1)
        if (diff !== 0) return diff
        break
      }
      case 'assists': {
        const diff = (b.seasonStats.assists ?? -1) - (a.seasonStats.assists ?? -1)
        if (diff !== 0) return diff
        break
      }
      case 'decisive': {
        const dA =
          a.seasonStats.goals !== null && a.seasonStats.assists !== null
            ? a.seasonStats.goals + a.seasonStats.assists
            : -1
        const dB =
          b.seasonStats.goals !== null && b.seasonStats.assists !== null
            ? b.seasonStats.goals + b.seasonStats.assists
            : -1
        if (dB !== dA) return dB - dA
        break
      }
      case 'appearances': {
        const diff = (b.seasonStats.appearances ?? -1) - (a.seasonStats.appearances ?? -1)
        if (diff !== 0) return diff
        break
      }
      case 'name':
        return a.name.localeCompare(b.name, 'fr')
      case 'overall':
      default: {
        const diff = (b.evaluation.overall ?? -1) - (a.evaluation.overall ?? -1)
        if (diff !== 0) return diff
        break
      }
    }
    return a.name.localeCompare(b.name, 'fr')
  })
}

export function groupPlayersByPosition(
  players: readonly PublicPlayerRecord[],
): Record<PlayerPositionGroup, PublicPlayerRecord[]> {
  const groups: Record<PlayerPositionGroup, PublicPlayerRecord[]> = {
    Gardiens: [],
    Défenseurs: [],
    Milieux: [],
    Attaquants: [],
  }
  for (const p of players) {
    groups[p.positionGroup].push(p)
  }
  return groups
}
