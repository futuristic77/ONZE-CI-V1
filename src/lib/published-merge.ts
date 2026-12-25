import {
  CLUBS,
  FIXTURES,
  getClubBySlug,
  type ClubProfile,
  type FixtureItem,
  type MatchUiStatus,
  type PlayerProfile,
} from '@/lib/onze-data'
import type { PublishedFreshnessMeta } from '@/lib/admin-types'
import { computePlayerEvaluation, type PlayerPositionGroup } from '@/lib/player-rating'
import type { PublicPlayerRecord } from '@/lib/player-analytics'
import type {
  PublishedClubEntry,
  PublishedMatchEntry,
  PublishedPlayerEntry,
  PublishedPublicSnapshotClient,
} from '@/lib/published-context'

export interface MergedClubProfile extends ClubProfile {
  coverUrl?: string | null
  logoUrl?: string | null
  description?: string | null
  isPublished?: boolean
  hasPublishedStanding?: boolean
}

export function formatFreshnessTimestampFr(iso: string | null | undefined): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatFreshnessSummaryFr(freshness: PublishedFreshnessMeta | undefined): string {
  if (!freshness) return ''
  const parts: string[] = []
  if (freshness.season) parts.push(`Saison ${freshness.season}`)
  if (freshness.publishedAt) parts.push(`Publié le ${formatFreshnessTimestampFr(freshness.publishedAt)}`)
  else if (freshness.lastCollectedAt) parts.push(`Collecté le ${formatFreshnessTimestampFr(freshness.lastCollectedAt)}`)
  if (freshness.activeSources && freshness.activeSources.length > 0) {
    parts.push(`Sources : ${freshness.activeSources.map((s) => s.toUpperCase()).join(', ')}`)
  }
  return parts.join(' · ')
}

function asMatchUiStatus(raw: string, fallback: MatchUiStatus): MatchUiStatus {
  if (
    raw === 'live' ||
    raw === 'scheduled' ||
    raw === 'finished' ||
    raw === 'postponed' ||
    raw === 'cancelled' ||
    raw === 'suspended'
  ) {
    return raw
  }
  return fallback
}

function createClubFromPublished(
  entry: PublishedClubEntry,
  snapshot: PublishedPublicSnapshotClient | null,
): MergedClubProfile {
  const standing = snapshot?.standings.find((s) => s.clubSlug === entry.slug) ?? null
  const coverMedia = snapshot?.mediaByEntity[`club_cover:${entry.slug}`]?.url ?? entry.coverUrl ?? null
  const logoMedia = snapshot?.mediaByEntity[`club_logo:${entry.slug}`]?.url ?? entry.logoUrl ?? null
  return {
    id: entry.slug,
    slug: entry.slug,
    name: entry.name,
    shortName: entry.shortName || entry.name.slice(0, 6).toUpperCase(),
    city: entry.city || 'Côte d’Ivoire',
    stadium: entry.stadium || 'Stade officiel non renseigné',
    capacity: 'N/C',
    founded: 0,
    coach: 'Donnée indisponible',
    rank: standing?.rank ?? 0,
    points: standing?.points ?? 0,
    played: standing?.played ?? 0,
    wins: standing?.won ?? 0,
    draws: standing?.drawn ?? 0,
    losses: standing?.lost ?? 0,
    goalsFor: standing?.goalsFor ?? 0,
    goalsAgainst: standing?.goalsAgainst ?? 0,
    homeRecord: 'Indisp.',
    awayRecord: 'Indisp.',
    form: [],
    primaryColor: entry.primaryColor || '#0EA652',
    secondaryColor: entry.secondaryColor || '#141715',
    kitPrimary: entry.primaryColor || '#0EA652',
    kitSecondary: entry.secondaryColor || '#141715',
    tone: 'green',
    honors: [],
    historyTimeline: [],
    coverUrl: coverMedia,
    logoUrl: logoMedia,
    description: entry.description || null,
    isPublished: true,
    hasPublishedStanding: Boolean(standing),
  }
}

export function resolveMergedClub(
  clubSlug: string,
  snapshot: PublishedPublicSnapshotClient | null,
): MergedClubProfile {
  const hasPublishedClubs = Boolean(snapshot && snapshot.clubs.length > 0)
  const base = CLUBS.find((c) => c.slug === clubSlug)
  const pubClub = snapshot?.clubs.find((c) => c.slug === clubSlug) ?? null
  const standing = snapshot?.standings.find((s) => s.clubSlug === clubSlug) ?? null
  const coverUrl = snapshot?.mediaByEntity[`club_cover:${clubSlug}`]?.url ?? pubClub?.coverUrl ?? null
  const logoUrl = snapshot?.mediaByEntity[`club_logo:${clubSlug}`]?.url ?? pubClub?.logoUrl ?? null

  if (pubClub) {
    // When published dataset is active, keep real standings & metadata without mixing demo stats
    return createClubFromPublished(pubClub, snapshot)
  }

  if (hasPublishedClubs && !base) {
    return {
      id: clubSlug,
      slug: clubSlug,
      name: clubSlug.replace(/-/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
      shortName: clubSlug.slice(0, 6).toUpperCase(),
      city: 'Côte d’Ivoire',
      stadium: 'Stade officiel non renseigné',
      capacity: 'N/C',
      founded: 0,
      coach: 'Donnée indisponible',
      rank: standing?.rank ?? 0,
      points: standing?.points ?? 0,
      played: standing?.played ?? 0,
      wins: standing?.won ?? 0,
      draws: standing?.drawn ?? 0,
      losses: standing?.lost ?? 0,
      goalsFor: standing?.goalsFor ?? 0,
      goalsAgainst: standing?.goalsAgainst ?? 0,
      homeRecord: 'Indisp.',
      awayRecord: 'Indisp.',
      form: [],
      primaryColor: '#0EA652',
      secondaryColor: '#141715',
      kitPrimary: '#0EA652',
      kitSecondary: '#141715',
      tone: 'green',
      honors: [],
      historyTimeline: [],
      coverUrl,
      logoUrl,
      description: null,
      isPublished: Boolean(standing || coverUrl || logoUrl),
      hasPublishedStanding: Boolean(standing),
    }
  }

  const resolvedBase = base ?? getClubBySlug(clubSlug)
  return {
    ...resolvedBase,
    name: resolvedBase.name,
    shortName: resolvedBase.shortName,
    city: resolvedBase.city,
    stadium: resolvedBase.stadium,
    primaryColor: resolvedBase.primaryColor,
    secondaryColor: resolvedBase.secondaryColor,
    rank: standing?.rank ?? resolvedBase.rank,
    points: standing?.points ?? resolvedBase.points,
    played: standing?.played ?? resolvedBase.played,
    wins: standing?.won ?? resolvedBase.wins,
    draws: standing?.drawn ?? resolvedBase.draws,
    losses: standing?.lost ?? resolvedBase.losses,
    goalsFor: standing?.goalsFor ?? resolvedBase.goalsFor,
    goalsAgainst: standing?.goalsAgainst ?? resolvedBase.goalsAgainst,
    coverUrl,
    logoUrl,
    description: null,
    isPublished: Boolean(standing || coverUrl || logoUrl),
    hasPublishedStanding: Boolean(standing),
  }
}

export function getMergedClubs(snapshot: PublishedPublicSnapshotClient | null): MergedClubProfile[] {
  if (snapshot && snapshot.clubs.length > 0) {
    return snapshot.clubs
      .map((c) => createClubFromPublished(c, snapshot))
      .sort((a, b) => {
        if (a.rank > 0 && b.rank > 0) return a.rank - b.rank
        if (a.rank > 0) return -1
        if (b.rank > 0) return 1
        return a.name.localeCompare(b.name, 'fr')
      })
  }
  return CLUBS.map((c) => resolveMergedClub(c.slug, snapshot))
}

function adaptPublishedMatch(
  ov: PublishedMatchEntry,
  snapshot: PublishedPublicSnapshotClient | null,
  base?: FixtureItem,
): FixtureItem {
  const homeClub = resolveMergedClub(ov.homeSlug, snapshot)
  const awayClub = resolveMergedClub(ov.awaySlug, snapshot)
  const status = asMatchUiStatus(ov.status, base?.status ?? 'scheduled')
  const statusLabel =
    status === 'live'
      ? 'EN DIRECT'
      : status === 'finished'
        ? 'Score final'
        : status === 'postponed'
          ? 'Reporté'
          : status === 'cancelled'
            ? 'Annulé'
            : status === 'suspended'
              ? 'Suspendu'
              : ov.kickoffLabel || 'À venir'

  return {
    id: ov.id,
    matchday: ov.matchday || 1,
    competition: 'Ligue 1 LONACI',
    season: ov.season || '2026-2027',
    homeSlug: ov.homeSlug || homeClub.slug,
    awaySlug: ov.awaySlug || awayClub.slug,
    homeName: ov.homeName || homeClub.name,
    awayName: ov.awayName || awayClub.name,
    homeShort: homeClub.shortName || ov.homeName.slice(0, 6).toUpperCase(),
    awayShort: awayClub.shortName || ov.awayName.slice(0, 6).toUpperCase(),
    homeScore: ov.homeScore !== undefined ? ov.homeScore : null,
    awayScore: ov.awayScore !== undefined ? ov.awayScore : null,
    status,
    statusLabel,
    minuteOrTime: status === 'finished' ? 'Terminé' : ov.kickoffLabel || 'Date à confirmer',
    dateLabel: ov.kickoffLabel || `Journée ${ov.matchday || 1} · Saison ${ov.season || '2026-2027'}`,
    venue: ov.venue || homeClub.stadium,
    featuredOrder: undefined,
  }
}

export function resolveMergedMatch(
  matchId: string,
  snapshot: PublishedPublicSnapshotClient | null,
): FixtureItem | null {
  if (snapshot && snapshot.matches.length > 0) {
    const ov = snapshot.matches.find((m) => m.id === matchId || m.dedupeKey === matchId)
    return ov ? adaptPublishedMatch(ov, snapshot) : null
  }
  const base = FIXTURES.find((m) => m.id === matchId)
  const ov = snapshot?.matches.find((m) => m.id === matchId || m.dedupeKey === matchId)
  if (ov) return adaptPublishedMatch(ov, snapshot, base)
  return base ?? null
}

export function getMergedFixtures(snapshot: PublishedPublicSnapshotClient | null): FixtureItem[] {
  if (snapshot && snapshot.matches.length > 0) {
    return snapshot.matches
      .map((m) => adaptPublishedMatch(m, snapshot))
      .sort((a, b) => {
        if (b.matchday !== a.matchday) return b.matchday - a.matchday
        return a.id.localeCompare(b.id)
      })
  }
  return FIXTURES
}

export interface PublishedClubSquadPlayer
  extends Omit<PlayerProfile, 'shirtNumber' | 'age' | 'rating' | 'seasonStats'> {
  shirtNumber: number | null
  age: number | null
  rating: number | null
  seasonStats: {
    appearances: number | null
    starts: number | null
    goals: number | null
    assists: number | null
    minutes: number | null
    yellowCards: number | null
  }
}

export function adaptPublishedPlayerToPublicRecord(
  pub: PublishedPlayerEntry,
  snapshot: PublishedPublicSnapshotClient | null,
): PublicPlayerRecord {
  const club = resolveMergedClub(pub.clubSlug, snapshot)
  const parts = pub.fullName.trim().split(/\s+/)
  const firstName = parts[0] ?? pub.fullName
  const lastName = parts.slice(1).join(' ') || firstName
  const photo =
    snapshot?.mediaByEntity[`player_photo:${pub.id}`]?.url ??
    snapshot?.mediaByEntity[`player_photo:${pub.slug}`]?.url ??
    pub.portraitUrl ??
    null
  const stats = pub.seasonStats ?? {}
  const numOrNull = (val: unknown): number | null => (typeof val === 'number' && Number.isFinite(val) ? val : null)
  const appearances = numOrNull(stats.appearances)
  const starts = numOrNull(stats.starts)
  const goals = numOrNull(stats.goals)
  const assists = numOrNull(stats.assists)
  const minutes = numOrNull(stats.minutes)
  const yellowCards = numOrNull(stats.yellowCards)
  const redCards = numOrNull(stats.redCards)
  const saves = numOrNull(stats.saves)
  const goalsConceded = numOrNull(stats.goalsConceded)
  const cleanSheets = numOrNull(stats.cleanSheets)
  const shotsOnTargetFaced = numOrNull(stats.shotsOnTargetFaced)
  const posGroup: PlayerPositionGroup = pub.positionGroup || 'Milieux'

  const evalResult = computePlayerEvaluation({
    positionGroup: posGroup,
    positionCode: pub.positionCode,
    unavailableReason: 'Évaluation détaillée indisponible sans attributs vérifiés.',
  })

  const transferCareer = (pub.clubTransferHistory ?? []).map((tr) => ({
    period: tr.season || pub.season || '2026-2027',
    club: tr.toClubName || club.name,
    clubSlug: tr.toClubSlug || club.slug,
    summary: tr.note || `Transfert depuis ${tr.fromClubName}`,
    highlight: tr.toClubSlug === club.slug,
  }))
  const career =
    transferCareer.length > 0
      ? transferCareer
      : [
          {
            period: pub.season || '2026-2027',
            club: club.name,
            clubSlug: club.slug,
            summary: `Effectif vérifié (${pub.source ? pub.source.toUpperCase() : 'ONZE CI'})`,
            highlight: true,
          },
        ]

  return {
    id: pub.id,
    slug: pub.slug,
    name: pub.fullName,
    firstName,
    lastName,
    shirtNumber: pub.shirtNumber ?? null,
    positionCode: pub.positionCode || posGroup.slice(0, 3).toUpperCase(),
    positionLabel: pub.positionGroup,
    positionGroup: posGroup,
    clubSlug: club.slug,
    clubName: club.name,
    clubShortName: club.shortName,
    clubPrimaryColor: club.primaryColor,
    clubSecondaryColor: club.secondaryColor,
    nationality: pub.nationality ?? null,
    age: typeof pub.age === 'number' && Number.isFinite(pub.age) ? pub.age : null,
    height: pub.height ?? null,
    foot: null,
    international: null,
    portraitUrl: photo,
    thumbnailUrl: photo,
    dataOrigin: 'validated_governance',
    sourceLabel: pub.source ? `Données validées (${pub.source.toUpperCase()})` : 'Données validées ONZE CI',
    sourceUrl: null,
    season: pub.season || '2026-2027',
    seasonStats: {
      season: pub.season || '2026-2027',
      appearances,
      starts,
      minutes,
      goals,
      assists,
      assistsAvailability: assists !== null ? 'validated_decisive' : 'unavailable',
      yellowCards,
      redCards,
      saves,
      goalsConceded,
      cleanSheets,
      shotsOnTargetFaced,
    },
    evaluation: evalResult,
    strengths: [],
    improvements: [],
    career,
    awards: [],
    cards: [],
    seasonHistory: [],
  }
}

export function adaptPublishedPlayerToClubSquadProfile(
  pub: PublishedPlayerEntry,
  snapshot: PublishedPublicSnapshotClient | null,
): PublishedClubSquadPlayer {
  const rec = adaptPublishedPlayerToPublicRecord(pub, snapshot)
  return {
    id: rec.id,
    slug: rec.slug,
    name: rec.name,
    firstName: rec.firstName,
    lastName: rec.lastName,
    shirtNumber: rec.shirtNumber ?? null,
    positionCode: rec.positionCode,
    positionLabel: rec.positionLabel,
    positionGroup: rec.positionGroup,
    clubSlug: rec.clubSlug,
    clubName: rec.clubName,
    nationality: rec.nationality ?? '—',
    age: rec.age ?? null,
    height: rec.height ?? '—',
    foot: rec.foot ?? '—',
    international: '',
    rating: rec.evaluation.overall ?? null,
    portraitUrl: rec.portraitUrl,
    radar: { vit: 0, tir: 0, pas: 0, dri: 0, def: 0, phy: 0 },
    strengths: [],
    improvements: [],
    seasonStats: {
      appearances: rec.seasonStats.appearances ?? null,
      starts: rec.seasonStats.starts ?? null,
      goals: rec.seasonStats.goals ?? null,
      assists: rec.seasonStats.assists ?? null,
      minutes: rec.seasonStats.minutes ?? null,
      yellowCards: rec.seasonStats.yellowCards ?? null,
    },
    career: rec.career,
    awards: [],
    cards: [],
  }
}
