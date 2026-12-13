import type { FixtureItem, MatchLineupData, MatchStarter } from '@/lib/onze-data'

export type DemoRatingTier = 'elite' | 'excellent' | 'good' | 'steady' | 'low' | 'poor'

export interface DemoPlayerPerformance {
  playerId: string
  playerName: string
  position: string
  rating: number
  finalRating: number
  ratingHistory: Array<{ minute: number; rating: number }>
  stats: {
    completedPasses: number
    attemptedPasses: number
    passAccuracy: number
    shots: number
    shotsOnTarget: number
    goals: number
    tackles: number
    duelsWon: number
    saves: number
  }
  isFictionalDemo: true
}

export interface MatchDemoPerformance {
  source: 'fictional-demo'
  disclosure: 'Données fictives de démonstration — non officielles'
  isFinal: boolean
  home: DemoPlayerPerformance[]
  away: DemoPlayerPerformance[]
  playersById: Record<string, DemoPlayerPerformance>
}

export interface MatchPerformanceProvider {
  getPerformance(match: FixtureItem, lineup: MatchLineupData): MatchDemoPerformance
}

const RATING_MILESTONES = [15, 30, 45, 60, 75, 90]

function hashText(value: string): number {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function roundRating(value: number): number {
  return Math.round(Math.max(3.5, Math.min(10, value)) * 10) / 10
}

function claimUniqueRating(candidate: number, usedRatings: Set<number>): number {
  const roundedCandidate = roundRating(candidate)
  if (!usedRatings.has(roundedCandidate)) {
    usedRatings.add(roundedCandidate)
    return roundedCandidate
  }

  for (let offset = 0.1; offset <= 6.5; offset += 0.1) {
    const higher = roundRating(roundedCandidate + offset)
    if (!usedRatings.has(higher)) {
      usedRatings.add(higher)
      return higher
    }
    const lower = roundRating(roundedCandidate - offset)
    if (!usedRatings.has(lower)) {
      usedRatings.add(lower)
      return lower
    }
  }

  return roundedCandidate
}

function getMatchMinute(match: FixtureItem): number {
  if (match.status === 'finished') return 90
  if (match.status !== 'live') return 0
  const minute = Number.parseInt(match.minuteOrTime, 10)
  return Number.isFinite(minute) ? Math.max(0, Math.min(90, minute)) : 60
}

function getRoleAdjustment(position: string): number {
  const role = position.toUpperCase()
  if (role === 'GB') return 0.05
  if (['DC', 'DG', 'DD'].includes(role)) return -0.1
  if (['MC', 'MDC', 'MOC', 'MG', 'MD'].includes(role)) return 0.12
  if (['BU', 'AT', 'AG', 'AD'].includes(role)) return 0.18
  return 0
}

function scoreAt(finalRating: number, seed: number, minute: number): number {
  if (minute >= 90) return finalRating
  const progress = minute / 90
  const swing = Math.sin(seed * 0.0001 + progress * Math.PI * 2) * (0.12 + progress * 0.22)
  return roundRating(finalRating + swing)
}

function createPlayerPerformance(
  match: FixtureItem,
  player: MatchStarter,
  side: 'home' | 'away',
  minute: number,
  usedFinalRatings: Set<number>,
  usedCurrentRatings: Set<number>,
): DemoPlayerPerformance {
  const seed = hashText(`${match.id}:${player.id}:${player.position}`)
  const roleAdjustment = getRoleAdjustment(player.position)
  const homeGoals = match.homeScore ?? 0
  const awayGoals = match.awayScore ?? 0
  const outcomeAdjustment = match.homeScore === null || match.awayScore === null
    ? 0
    : side === 'home'
      ? Math.sign(homeGoals - awayGoals) * 0.18
      : Math.sign(awayGoals - homeGoals) * 0.18
  const effectiveMinute = match.status === 'finished' ? 90 : minute
  const goals = (match.events ?? []).filter((event) => {
    const eventMinute = Number.parseInt(event.minute, 10)
    if (event.team !== side || event.kind !== 'goal' || eventMinute > effectiveMinute) return false
    const eventText = `${event.title} ${event.detail}`.toLocaleLowerCase()
    return eventText.includes(player.fullName.toLocaleLowerCase())
  }).length
  const finalRating = claimUniqueRating(
    4.65 + (seed % 47) * 0.1 + roleAdjustment + outcomeAdjustment + goals * 1.1,
    usedFinalRatings,
  )
  const rating = claimUniqueRating(
    match.status === 'finished' ? finalRating : scoreAt(finalRating, seed, effectiveMinute),
    usedCurrentRatings,
  )
  const ratingHistory = RATING_MILESTONES
    .filter((milestone) => milestone < effectiveMinute)
    .map((milestone) => ({
      minute: milestone,
      rating: scoreAt(finalRating, seed, milestone),
    }))
    .concat([{ minute: effectiveMinute, rating }])
  const role = player.position.toUpperCase()
  const isGoalkeeper = role === 'GB'
  const isAttacker = ['BU', 'AT', 'AG', 'AD'].includes(role)
  const isDefender = ['DC', 'DG', 'DD'].includes(role)
  const progress = match.status === 'finished' ? 1 : Math.max(0.2, effectiveMinute / 90)
  const attemptedPasses = Math.round((isGoalkeeper ? 12 : isDefender ? 22 : 17) + (seed % 18) * progress)
  const passAccuracy = 68 + (seed % 27)
  const shotProjection = isAttacker ? seed % 4 : role === 'MOC' ? seed % 3 : seed % 2
  const shots = Math.max(goals, Math.round(shotProjection * progress))
  const saves = isGoalkeeper
    ? Math.round(((seed % 4) + (side === 'away' ? homeGoals : awayGoals)) * progress)
    : 0

  return {
    playerId: player.id,
    playerName: player.fullName,
    position: player.position,
    rating,
    finalRating,
    ratingHistory,
    stats: {
      completedPasses: Math.round(attemptedPasses * passAccuracy / 100),
      attemptedPasses,
      passAccuracy,
      shots,
      shotsOnTarget: Math.max(goals, Math.min(shots, Math.floor(shots * ((seed % 55) + 30) / 100))),
      goals,
      tackles: isGoalkeeper ? 0 : Math.round(((isDefender ? 2 : 1) + (seed % 4)) * progress),
      duelsWon: Math.round((1 + (seed % 7)) * progress),
      saves,
    },
    isFictionalDemo: true,
  }
}

export const demoMatchPerformanceProvider: MatchPerformanceProvider = {
  getPerformance(match, lineup) {
    const minute = getMatchMinute(match)
    const usedFinalRatings = new Set<number>()
    const usedCurrentRatings = new Set<number>()
    const home = lineup.homeStarters.map((player) => createPlayerPerformance(match, player, 'home', minute, usedFinalRatings, usedCurrentRatings))
    const away = lineup.awayStarters.map((player) => createPlayerPerformance(match, player, 'away', minute, usedFinalRatings, usedCurrentRatings))

    return {
      source: 'fictional-demo',
      disclosure: 'Données fictives de démonstration — non officielles',
      isFinal: match.status === 'finished',
      home,
      away,
      playersById: Object.fromEntries([...home, ...away].map((player) => [player.playerId, player])),
    }
  },
}

export function getMatchDemoPerformance(
  match: FixtureItem,
  lineup: MatchLineupData,
  provider: MatchPerformanceProvider = demoMatchPerformanceProvider,
): MatchDemoPerformance {
  return provider.getPerformance(match, lineup)
}

export function getDemoRatingTier(rating: number): DemoRatingTier {
  if (rating >= 9) return 'elite'
  if (rating >= 8) return 'excellent'
  if (rating >= 7) return 'good'
  if (rating >= 6) return 'steady'
  if (rating >= 5) return 'low'
  return 'poor'
}
