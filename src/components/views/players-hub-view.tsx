import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  ArrowUpDown,
  Award,
  Database,
  Filter,
  Goal,
  Hand,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { ClubCrestBadge } from '@/components/onze-visuals'
import { PlayerPortraitWithRating } from '@/components/player-rating-lockup'
import { CLUBS } from '@/lib/onze-data'
import { usePublishedOverlay } from '@/lib/published-context'
import { adaptPublishedPlayerToPublicRecord, resolveMergedClub } from '@/lib/published-merge'
import { computePlayerEvaluation } from '@/lib/player-rating'
import {
  DEFAULT_SEASON,
  filterAndSortDirectory,
  getDemoPublicPlayers,
  groupPlayersByPosition,
  rankByOverallRating,
  rankGoalkeepers,
  rankMostDecisive,
  rankTopAssists,
  rankTopScorers,
  type DirectorySortKey,
  type LeaderboardAvailability,
  type PublicPlayerRecord,
  type RankedEntry,
} from '@/lib/player-analytics'
import type { PlayerPositionGroup } from '@/lib/player-rating'

export type PlayersHubTab =
  | 'overview'
  | 'scorers'
  | 'assists'
  | 'decisive'
  | 'goalkeepers'
  | 'ratings'
  | 'directory'

type SourceDatasetMode = 'validated' | 'demo'

const HUB_TABS: readonly { id: PlayersHubTab; label: string }[] = [
  { id: 'overview', label: "Vue d'ensemble" },
  { id: 'scorers', label: 'Buteurs' },
  { id: 'assists', label: 'Passeurs' },
  { id: 'decisive', label: 'Joueurs décisifs' },
  { id: 'goalkeepers', label: 'Gardiens' },
  { id: 'ratings', label: 'Notes générales' },
  { id: 'directory', label: 'Tous les joueurs' },
]

const POSITION_GROUPS: readonly PlayerPositionGroup[] = [
  'Attaquants',
  'Milieux',
  'Défenseurs',
  'Gardiens',
]

function ClubBadgeMini({ player }: { player: PublicPlayerRecord }) {
  return (
    <span className="onze-player-club-inline">
      <ClubCrestBadge
        club={{
          slug: player.clubSlug,
          name: player.clubName,
          shortName: player.clubShortName,
          primaryColor: player.clubPrimaryColor,
          secondaryColor: player.clubSecondaryColor,
        }}
        size={18}
      />
      <span>{player.clubName}</span>
    </span>
  )
}

function UnavailableLeaderboardNotice({
  title,
  reason,
  extraNote,
}: {
  title: string
  reason: string
  extraNote?: string
}) {
  return (
    <div className="onze-empty-stat-state" role="status">
      <AlertCircle size={18} className="shrink-0 text-[#B45309]" />
      <div>
        <strong>{title}</strong>
        <p>{reason}</p>
        {extraNote && <small>{extraNote}</small>}
      </div>
    </div>
  )
}

function LeaderPodiumSpotlight({
  kicker,
  metricLabel,
  entry,
  secondaryEntries,
  accentTone = 'emerald',
  onViewAll,
  viewAllLabel,
  extraMetricText,
}: {
  kicker: string
  metricLabel: string
  entry: RankedEntry
  secondaryEntries: RankedEntry[]
  accentTone?: 'emerald' | 'orange'
  onViewAll?: () => void
  viewAllLabel?: string
  extraMetricText?: (item: RankedEntry) => string
}) {
  const { player } = entry
  const accentColor = accentTone === 'orange' ? '#F27D16' : '#0EA652'

  return (
    <article className="onze-podium-column">
      <div className="onze-section-head">
        <div>
          <span className="section-kicker" style={{ color: accentColor }}>
            {kicker}
          </span>
          <h2 className="onze-editorial-h2">
            {kicker === 'CLASSEMENT PRIORITAIRE' ? 'Meilleurs buteurs' : 'Meilleurs passeurs'}
          </h2>
        </div>
        {onViewAll && viewAllLabel && (
          <button type="button" onClick={onViewAll} className="onze-inline-action">
            <span>{viewAllLabel}</span>
            <ArrowRight size={14} />
          </button>
        )}
      </div>

      {/* N°1 Leader — Forte présence visuelle + portrait + note générale intégrée */}
      <Link
        to="/joueurs/$playerSlug"
        params={{ playerSlug: player.slug }}
        className="onze-leader-stage onze-lg-panel"
      >
        <div className="onze-leader-rank-col">
          <span className="onze-leader-rank tabular-nums" style={{ color: accentColor }}>
            {entry.displayRank}
          </span>
          <div className="onze-leader-metric tabular-nums">
            <strong style={{ color: accentColor }}>{entry.primaryValue}</strong>
            <span>{metricLabel}</span>
            {extraMetricText && <small>{extraMetricText(entry)}</small>}
          </div>
        </div>

        <div className="onze-leader-visual">
          <PlayerPortraitWithRating
            playerId={player.id}
            playerSlug={player.slug}
            name={player.name}
            firstName={player.firstName}
            lastName={player.lastName}
            portraitUrl={player.portraitUrl}
            overall={player.evaluation.overall}
            evaluationStatus={player.evaluation.status}
            clubPrimaryColor={player.clubPrimaryColor}
            size="podium"
          />
        </div>

        <div className="onze-leader-meta">
          <h3>{player.name}</h3>
          <div className="onze-leader-club-row">
            <ClubBadgeMini player={player} />
            <span className="onze-dot-sep" aria-hidden="true">·</span>
            <span>{player.positionLabel}</span>
          </div>
        </div>
      </Link>

      {/* Rangs 2 & 3 — Lignes ouvertes aérées (sans cartes lourdes) */}
      {secondaryEntries.length > 0 && (
        <div className="onze-open-rank-list">
          {secondaryEntries.map((item) => (
            <Link
              key={item.player.id}
              to="/joueurs/$playerSlug"
              params={{ playerSlug: item.player.slug }}
              className="onze-open-rank-row"
            >
              <span className="onze-rank-num tabular-nums">{item.displayRank}</span>
              <PlayerPortraitWithRating
                playerId={item.player.id}
                playerSlug={item.player.slug}
                name={item.player.name}
                firstName={item.player.firstName}
                lastName={item.player.lastName}
                portraitUrl={item.player.thumbnailUrl ?? item.player.portraitUrl}
                overall={item.player.evaluation.overall}
                evaluationStatus={item.player.evaluation.status}
                clubPrimaryColor={item.player.clubPrimaryColor}
                size="compact"
              />
              <div className="onze-rank-identity">
                <strong>{item.player.name}</strong>
                <span>
                  {item.player.clubShortName} · {item.player.positionCode}
                </span>
              </div>
              <div className="onze-rank-primary-stat tabular-nums">
                <strong style={{ color: accentColor }}>{item.primaryValue}</strong>
                <small>{metricLabel}</small>
                {extraMetricText && <em>{extraMetricText(item)}</em>}
              </div>
            </Link>
          ))}
        </div>
      )}
    </article>
  )
}

function FullRankedLeaderboard({
  title,
  kicker,
  metricLabel,
  entries,
  availability,
  accentTone = 'emerald',
  extraDetail,
  methodologyNote,
}: {
  title: string
  kicker: string
  metricLabel: string
  entries: RankedEntry[]
  availability: LeaderboardAvailability
  accentTone?: 'emerald' | 'orange'
  extraDetail?: (entry: RankedEntry) => string
  methodologyNote?: string
}) {
  const accentColor = accentTone === 'orange' ? '#F27D16' : '#0EA652'

  return (
    <section className="onze-section-band">
      <div className="onze-section-head">
        <div>
          <span className="section-kicker" style={{ color: accentColor }}>
            {kicker}
          </span>
          <h2 className="onze-editorial-h2">{title}</h2>
          {methodologyNote && <p className="onze-methodology-note">{methodologyNote}</p>}
        </div>
        {availability.unavailableCount > 0 && (
          <span className="onze-availability-meta tabular-nums">
            {availability.unavailableCount} joueur{availability.unavailableCount > 1 ? 's' : ''} sans statistique disponible
          </span>
        )}
      </div>

      {!availability.available || entries.length === 0 ? (
        <UnavailableLeaderboardNotice
          title="Classement indisponible pour cette sélection"
          reason={availability.reason ?? 'Aucune donnée statistique vérifiée disponible.'}
          extraNote="ONZE CI n'invente ni n'extrapole aucune statistique manquante."
        />
      ) : (
        <div className="onze-full-ranking-layout">
          {/* Top 1 mise en scène */}
          <LeaderPodiumSpotlight
            kicker="LEADER DU CLASSEMENT"
            metricLabel={metricLabel}
            entry={entries[0]}
            secondaryEntries={entries.slice(1, 3)}
            accentTone={accentTone}
            extraMetricText={extraDetail}
          />

          {/* Rangs suivants (à partir du 4e ou complet) */}
          {entries.length > 3 && (
            <div className="onze-open-rank-list is-extended">
              <div className="onze-rank-subhead">SUITE DU CLASSEMENT</div>
              {entries.slice(3).map((item) => (
                <Link
                  key={item.player.id}
                  to="/joueurs/$playerSlug"
                  params={{ playerSlug: item.player.slug }}
                  className="onze-open-rank-row"
                >
                  <span className="onze-rank-num tabular-nums">{item.displayRank}</span>
                  <PlayerPortraitWithRating
                    playerId={item.player.id}
                    playerSlug={item.player.slug}
                    name={item.player.name}
                    firstName={item.player.firstName}
                    lastName={item.player.lastName}
                    portraitUrl={item.player.thumbnailUrl ?? item.player.portraitUrl}
                    overall={item.player.evaluation.overall}
                    evaluationStatus={item.player.evaluation.status}
                    clubPrimaryColor={item.player.clubPrimaryColor}
                    size="row"
                  />
                  <div className="onze-rank-identity">
                    <strong>{item.player.name}</strong>
                    <span>
                      {item.player.clubName} · {item.player.positionLabel}
                    </span>
                  </div>
                  <div className="onze-rank-primary-stat tabular-nums">
                    <strong style={{ color: accentColor }}>{item.primaryValue}</strong>
                    <small>{metricLabel}</small>
                    {extraDetail && <em>{extraDetail(item)}</em>}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

const VALID_TABS = new Set<PlayersHubTab>([
  'overview',
  'scorers',
  'assists',
  'decisive',
  'goalkeepers',
  'ratings',
  'directory',
])

export function PlayersHubView({ initialTab = 'overview' }: { initialTab?: PlayersHubTab }) {
  const { snapshot } = usePublishedOverlay()
  const normalizedInitial: PlayersHubTab = VALID_TABS.has(initialTab) ? initialTab : 'overview'
  const [activeTab, setActiveTab] = useState<PlayersHubTab>(normalizedInitial)
  const [sourceMode, setSourceMode] = useState<SourceDatasetMode>('demo')
  const userPickedModeRef = useRef(false)

  useEffect(() => {
    setActiveTab(normalizedInitial)
  }, [normalizedInitial])

  useEffect(() => {
    if (userPickedModeRef.current || !snapshot) return
    const hasPublishedPlayersOrScorers =
      snapshot.players.length > 0 ||
      snapshot.statsEntries.some((st) => st.category === 'scorer' && st.verified === true)
    if (hasPublishedPlayersOrScorers) {
      setSourceMode('validated')
    }
  }, [snapshot])
  const [selectedSeason, setSelectedSeason] = useState<string>(DEFAULT_SEASON)
  const [selectedClub, setSelectedClub] = useState<string>('all')
  const [ratingsPosFilter, setRatingsPosFilter] = useState<PlayerPositionGroup | 'Tous'>('Tous')
  const [comparisonPos, setComparisonPos] = useState<PlayerPositionGroup>('Attaquants')

  // Filtres de l'annuaire complet
  const [searchQuery, setSearchQuery] = useState('')
  const [dirClubFilter, setDirClubFilter] = useState<string>('all')
  const [dirPosFilter, setDirPosFilter] = useState<PlayerPositionGroup | 'Tous'>('Tous')
  const [dirSort, setDirSort] = useState<DirectorySortKey>('overall')

  // État API /api/players (données validées)
  const [validatedPlayers, setValidatedPlayers] = useState<PublicPlayerRecord[]>([])
  const [availableSeasons, setAvailableSeasons] = useState<string[]>([DEFAULT_SEASON])
  const [loadingValidated, setLoadingValidated] = useState(true)
  const [apiError, setApiError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoadingValidated(true)
    setApiError(null)
    fetch(`/api/players?season=${encodeURIComponent(selectedSeason)}`)
      .then(async (res) => {
        const data = await res.json()
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Impossible de charger les joueurs validés.')
        }
        if (!cancelled) {
          setValidatedPlayers(Array.isArray(data.players) ? data.players : [])
          if (Array.isArray(data.availableSeasons) && data.availableSeasons.length > 0) {
            setAvailableSeasons(data.availableSeasons)
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setApiError(err instanceof Error ? err.message : 'Erreur réseau lors du chargement.')
          setValidatedPlayers([])
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingValidated(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedSeason])

  const demoPlayers = useMemo(() => getDemoPublicPlayers(selectedSeason), [selectedSeason])
  const publishedRecords = useMemo(() => {
    if (!snapshot || snapshot.players.length === 0) return []
    return snapshot.players
      .filter((p) => !p.season || p.season === selectedSeason)
      .map((p) => adaptPublishedPlayerToPublicRecord(p, snapshot))
  }, [snapshot, selectedSeason])

  const verifiedScorerStatPlayers = useMemo<PublicPlayerRecord[]>(() => {
    if (!snapshot) return []
    return snapshot.statsEntries
      .filter((st) => st.category === 'scorer' && st.verified === true && Number.isFinite(st.metricValue))
      .map((st) => {
        const club = resolveMergedClub(st.clubSlug ?? '', snapshot)
        const parts = st.entityName.trim().split(/\s+/)
        const firstName = parts[0] ?? st.entityName
        const lastName = parts.slice(1).join(' ') || firstName
        const slug = st.entityName
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
        return {
          id: st.entityId || st.id,
          slug,
          name: st.entityName,
          firstName,
          lastName,
          shirtNumber: null,
          positionCode: 'ATT',
          positionLabel: 'Buteur vérifié',
          positionGroup: 'Attaquants',
          clubSlug: club.slug,
          clubName: club.name,
          clubShortName: club.shortName,
          clubPrimaryColor: club.primaryColor,
          clubSecondaryColor: club.secondaryColor,
          nationality: null,
          age: null,
          height: null,
          foot: null,
          international: null,
          portraitUrl: null,
          thumbnailUrl: null,
          dataOrigin: 'validated_governance',
          sourceLabel: `${st.source.toUpperCase()} (statistique vérifiée)`,
          sourceUrl: null,
          season: st.season || selectedSeason,
          seasonStats: {
            season: st.season || selectedSeason,
            appearances: null,
            starts: null,
            minutes: null,
            goals: st.metricValue,
            assists: null,
            assistsAvailability: 'unavailable',
            yellowCards: null,
            redCards: null,
            saves: null,
            goalsConceded: null,
            cleanSheets: null,
            shotsOnTargetFaced: null,
          },
          evaluation: computePlayerEvaluation({
            positionGroup: 'Attaquants',
            unavailableReason: 'Évaluation détaillée indisponible sans attributs vérifiés.',
          }),
          strengths: [],
          improvements: [],
          career: [],
          awards: [],
          cards: [],
          seasonHistory: [],
        }
      })
  }, [snapshot, selectedSeason])

  const activePlayers = useMemo(() => {
    // Keep Demo and Validated datasets strictly separated
    if (sourceMode === 'demo') return demoPlayers
    const bySlug = new Map<string, PublicPlayerRecord>()
    for (const p of validatedPlayers) bySlug.set(p.slug, p)
    for (const p of publishedRecords) {
      const prev = bySlug.get(p.slug)
      if (!prev) {
        bySlug.set(p.slug, p)
      } else {
        bySlug.set(p.slug, {
          ...prev,
          name: p.name || prev.name,
          clubSlug: p.clubSlug || prev.clubSlug,
          clubName: p.clubName || prev.clubName,
          clubShortName: p.clubShortName || prev.clubShortName,
          age: p.age ?? prev.age,
          height: p.height ?? prev.height,
          portraitUrl: p.portraitUrl ?? prev.portraitUrl,
          thumbnailUrl: p.thumbnailUrl ?? prev.thumbnailUrl,
          career: p.career.length > 0 ? p.career : prev.career,
          seasonStats: {
            ...prev.seasonStats,
            appearances: p.seasonStats.appearances ?? prev.seasonStats.appearances,
            starts: p.seasonStats.starts ?? prev.seasonStats.starts,
            goals: p.seasonStats.goals ?? prev.seasonStats.goals,
            assists: p.seasonStats.assists ?? prev.seasonStats.assists,
            minutes: p.seasonStats.minutes ?? prev.seasonStats.minutes,
            yellowCards: p.seasonStats.yellowCards ?? prev.seasonStats.yellowCards,
            redCards: p.seasonStats.redCards ?? prev.seasonStats.redCards,
            saves: p.seasonStats.saves ?? prev.seasonStats.saves,
            goalsConceded: p.seasonStats.goalsConceded ?? prev.seasonStats.goalsConceded,
            cleanSheets: p.seasonStats.cleanSheets ?? prev.seasonStats.cleanSheets,
          },
        })
      }
    }
    return Array.from(bySlug.values())
  }, [sourceMode, validatedPlayers, publishedRecords, demoPlayers])

  const clubOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of CLUBS) map.set(c.slug, c.name)
    for (const p of activePlayers) map.set(p.clubSlug, p.clubName)
    return Array.from(map.entries())
      .map(([slug, name]) => ({ slug, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }, [activePlayers])

  const scorersPool = useMemo(() => {
    if (sourceMode !== 'validated' || verifiedScorerStatPlayers.length === 0) return activePlayers
    const coveredWithGoals = new Set(
      activePlayers
        .filter((p) => p.seasonStats.goals !== null)
        .map((p) => `${p.clubSlug}:${p.name.toLowerCase().trim()}`),
    )
    const missingScorerStats = verifiedScorerStatPlayers.filter(
      (s) => !coveredWithGoals.has(`${s.clubSlug}:${s.name.toLowerCase().trim()}`),
    )
    return [...activePlayers, ...missingScorerStats]
  }, [sourceMode, activePlayers, verifiedScorerStatPlayers])

  const scorersData = useMemo(
    () => rankTopScorers(scorersPool, { season: selectedSeason, clubSlug: selectedClub }),
    [scorersPool, selectedSeason, selectedClub],
  )
  const assistsData = useMemo(
    () => rankTopAssists(activePlayers, { season: selectedSeason, clubSlug: selectedClub }),
    [activePlayers, selectedSeason, selectedClub],
  )
  const decisiveData = useMemo(
    () => rankMostDecisive(activePlayers, { season: selectedSeason, clubSlug: selectedClub }),
    [activePlayers, selectedSeason, selectedClub],
  )
  const goalkeepersData = useMemo(
    () => rankGoalkeepers(activePlayers, { season: selectedSeason, clubSlug: selectedClub }),
    [activePlayers, selectedSeason, selectedClub],
  )
  const ratingsData = useMemo(
    () =>
      rankByOverallRating(activePlayers, {
        season: selectedSeason,
        clubSlug: selectedClub,
        positionGroup: ratingsPosFilter,
      }),
    [activePlayers, selectedSeason, selectedClub, ratingsPosFilter],
  )

  const groupedByPosition = useMemo(() => groupPlayersByPosition(activePlayers), [activePlayers])
  const positionSpotlightPlayers = useMemo(() => {
    const list = groupedByPosition[comparisonPos]
    return [...list].sort((a, b) => (b.evaluation.overall ?? -1) - (a.evaluation.overall ?? -1))
  }, [groupedByPosition, comparisonPos])

  const directoryResults = useMemo(
    () =>
      filterAndSortDirectory(activePlayers, {
        search: searchQuery,
        clubSlug: dirClubFilter !== 'all' ? dirClubFilter : selectedClub,
        positionGroup: dirPosFilter,
        season: selectedSeason,
        sortBy: dirSort,
      }),
    [activePlayers, searchQuery, dirClubFilter, selectedClub, dirPosFilter, selectedSeason, dirSort],
  )

  const renderDirectoryBlock = () => (
    <section className="onze-section-band" aria-labelledby="players-directory-heading">
      <div className="onze-section-head">
        <div>
          <span className="section-kicker">ANNUAIRE COMPLET · LIGUE 1 IVOIRIENNE</span>
          <h2 id="players-directory-heading" className="onze-editorial-h2">
            Tous les joueurs ({directoryResults.length})
          </h2>
        </div>
      </div>

      <div className="onze-directory-controls">
        <label className="onze-search-field">
          <Search size={15} aria-hidden="true" />
          <span className="sr-only">Rechercher un joueur par nom</span>
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher un joueur, un club, un poste…"
          />
        </label>

        <label className="onze-select-wrap">
          <Filter size={14} aria-hidden="true" />
          <span className="sr-only">Filtrer par club</span>
          <select
            value={dirClubFilter}
            onChange={(e) => setDirClubFilter(e.target.value)}
            aria-label="Filtrer par club"
          >
            <option value="all">Tous les clubs</option>
            {clubOptions.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="onze-select-wrap">
          <Users size={14} aria-hidden="true" />
          <span className="sr-only">Filtrer par poste</span>
          <select
            value={dirPosFilter}
            onChange={(e) => setDirPosFilter(e.target.value as PlayerPositionGroup | 'Tous')}
            aria-label="Filtrer par poste"
          >
            <option value="Tous">Tous les postes</option>
            {POSITION_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>

        <label className="onze-select-wrap">
          <ArrowUpDown size={14} aria-hidden="true" />
          <span className="sr-only">Trier les joueurs</span>
          <select
            value={dirSort}
            onChange={(e) => setDirSort(e.target.value as DirectorySortKey)}
            aria-label="Trier l'annuaire"
          >
            <option value="overall">Trier par note générale</option>
            <option value="goals">Trier par buts</option>
            <option value="assists">Trier par passes décisives</option>
            <option value="decisive">Trier par buts + passes D.</option>
            <option value="appearances">Trier par matchs joués</option>
            <option value="name">Trier par nom (A–Z)</option>
          </select>
        </label>
      </div>

      {directoryResults.length === 0 ? (
        <UnavailableLeaderboardNotice
          title="Aucun joueur ne correspond à ces critères"
          reason="Modifiez votre recherche ou élargissez les filtres de club et de poste."
        />
      ) : (
        <div className="onze-directory-list">
          {directoryResults.map((player) => (
            <Link
              key={player.id}
              to="/joueurs/$playerSlug"
              params={{ playerSlug: player.slug }}
              className="onze-directory-row"
            >
              <PlayerPortraitWithRating
                playerId={player.id}
                playerSlug={player.slug}
                name={player.name}
                firstName={player.firstName}
                lastName={player.lastName}
                portraitUrl={player.thumbnailUrl ?? player.portraitUrl}
                overall={player.evaluation.overall}
                evaluationStatus={player.evaluation.status}
                clubPrimaryColor={player.clubPrimaryColor}
                size="row"
              />

              <div className="onze-dir-identity">
                <strong>{player.name}</strong>
                <div className="onze-dir-sub">
                  <ClubBadgeMini player={player} />
                  <span aria-hidden="true">·</span>
                  <span>
                    {player.positionLabel} ({player.positionCode})
                  </span>
                </div>
              </div>

              <div className="onze-dir-stats tabular-nums">
                <div>
                  <strong>{player.seasonStats.goals !== null ? player.seasonStats.goals : '—'}</strong>
                  <small>Buts</small>
                </div>
                <div>
                  <strong>
                    {player.seasonStats.assists !== null && player.seasonStats.assistsAvailability !== 'unavailable'
                      ? player.seasonStats.assists
                      : '—'}
                  </strong>
                  <small>Passes D.</small>
                </div>
                <div>
                  <strong>{player.seasonStats.appearances !== null ? player.seasonStats.appearances : '—'}</strong>
                  <small>Matchs</small>
                </div>
              </div>

              <ArrowRight size={16} className="onze-dir-arrow" aria-hidden="true" />
            </Link>
          ))}
        </div>
      )}
    </section>
  )

  return (
    <div className="page-shell onze-players-hub">
      {/* En-tête éditorial ONZE CI — Liquid Glass 12 % maîtrisé */}
      <section className="onze-players-hero onze-lg-panel">
        <div className="onze-players-hero-main">
          <div>
            <span className="section-kicker">LIGUE 1 IVOIRIENNE · TALENTS &amp; PERFORMANCES</span>
            <h1 className="onze-players-title">Les joueurs du championnat</h1>
            <p className="onze-players-lead">
              Classements des buteurs, passeurs, joueurs décisifs, gardiens et notes générales ONZE CI.
            </p>
          </div>

          <div className="onze-hub-filters">
            <label className="onze-select-wrap">
              <span className="sr-only">Saison</span>
              <select
                value={selectedSeason}
                onChange={(e) => setSelectedSeason(e.target.value)}
                aria-label="Sélectionner la saison"
              >
                {availableSeasons.map((s) => (
                  <option key={s} value={s}>
                    Saison {s}
                  </option>
                ))}
              </select>
            </label>

            <label className="onze-select-wrap">
              <span className="sr-only">Filtrer par club</span>
              <select
                value={selectedClub}
                onChange={(e) => setSelectedClub(e.target.value)}
                aria-label="Filtrer les classements par club"
              >
                <option value="all">Tous les clubs</option>
                {clubOptions.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="onze-source-switch" role="group" aria-label="Origine des données affichées">
              <button
                type="button"
                className={sourceMode === 'demo' ? 'is-active' : ''}
                aria-pressed={sourceMode === 'demo'}
                onClick={() => {
                  userPickedModeRef.current = true
                  setSourceMode('demo')
                }}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>Jeu de test ({demoPlayers.length})</span>
              </button>
              <button
                type="button"
                className={sourceMode === 'validated' ? 'is-active' : ''}
                aria-pressed={sourceMode === 'validated'}
                onClick={() => {
                  userPickedModeRef.current = true
                  setSourceMode('validated')
                }}
              >
                <Database size={13} aria-hidden="true" />
                <span>Données validées ({Math.max(validatedPlayers.length, publishedRecords.length)})</span>
              </button>
            </div>
          </div>
        </div>

        {/* Bandeau de transparence sur la provenance des données */}
        {sourceMode === 'demo' ? (
          <DataStatusNotice
            status="demo"
            sectionLabel={`Hub Joueurs · ${demoPlayers.length} fiches`}
            detail="Ces fiches permettent d'explorer les classements (buteurs, passeurs, gardiens) et la note générale pondérée ; elles restent strictement séparées des statistiques officielles."
          />
        ) : (
          <DataStatusNotice
            status="official_verified"
            sectionLabel={`Hub Joueurs · ${validatedPlayers.length} fiche(s) validée(s)`}
            detail="Seuls les joueurs vérifiés (club + saison confirmés) sont publiés. Les statistiques ou notes absentes des sources sont indiquées « Donnée indisponible »."
          />
        )}
      </section>

      {/* Sous-navigation éditoriale — accessible mobile & clavier */}
      <nav className="onze-hub-subnav" aria-label="Rubriques statistiques joueurs">
        {HUB_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`onze-hub-tab${activeTab === tab.id ? ' is-active' : ''}`}
            aria-current={activeTab === tab.id ? 'page' : undefined}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* État de chargement / erreur sur les données validées */}
      {sourceMode === 'validated' && loadingValidated && (
        <div className="onze-loading-strip" role="status">
          Chargement des joueurs validés pour la saison {selectedSeason}…
        </div>
      )}
      {sourceMode === 'validated' && apiError && (
        <UnavailableLeaderboardNotice
          title="Erreur de lecture des données validées"
          reason={apiError}
          extraNote="Vous pouvez basculer sur l'aperçu démo ci-dessus ou réessayer dans un instant."
        />
      )}

      {/* VUE D'ENSEMBLE : HIÉRARCHIE STATISTIQUE PUIS ANNUAIRE */}
      {activeTab === 'overview' && (
        <>
          {/* 1. Podiums prioritaires : Meilleurs buteurs & Meilleurs passeurs */}
          <div className="onze-dual-podium-grid">
            {scorersData.availability.available && scorersData.entries.length > 0 ? (
              <LeaderPodiumSpotlight
                kicker="CLASSEMENT PRIORITAIRE"
                metricLabel="BUTS"
                entry={scorersData.entries[0]}
                secondaryEntries={scorersData.entries.slice(1, 3)}
                accentTone="emerald"
                onViewAll={() => setActiveTab('scorers')}
                viewAllLabel="Classement complet"
                extraMetricText={(item) =>
                  item.player.seasonStats.appearances !== null
                    ? `${item.player.seasonStats.appearances} m.`
                    : ''
                }
              />
            ) : (
              <section className="onze-podium-column">
                <div className="onze-section-head">
                  <div>
                    <span className="section-kicker" style={{ color: '#0EA652' }}>
                      CLASSEMENT PRIORITAIRE
                    </span>
                    <h2 className="onze-editorial-h2">Meilleurs buteurs</h2>
                  </div>
                  <button type="button" onClick={() => setActiveTab('scorers')} className="onze-inline-action">
                    <span>Ouvrir la rubrique</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
                <UnavailableLeaderboardNotice
                  title="Classement des buteurs indisponible"
                  reason={
                    scorersData.availability.reason ??
                    'Les sources collectées (afad.ci, asec.ci, 10namic.ci) ne fournissent pas encore le détail individuel des buts.'
                  }
                  extraNote="Aucune donnée fictive n'est injectée dans le classement officiel."
                />
              </section>
            )}

            {assistsData.availability.available && assistsData.entries.length > 0 ? (
              <LeaderPodiumSpotlight
                kicker="RUBRIQUE MAJEURE"
                metricLabel="PASSES D."
                entry={assistsData.entries[0]}
                secondaryEntries={assistsData.entries.slice(1, 3)}
                accentTone="orange"
                onViewAll={() => setActiveTab('assists')}
                viewAllLabel="Classement complet"
                extraMetricText={(item) =>
                  item.player.seasonStats.appearances !== null
                    ? `${item.player.seasonStats.appearances} m.`
                    : ''
                }
              />
            ) : (
              <section className="onze-podium-column">
                <div className="onze-section-head">
                  <div>
                    <span className="section-kicker" style={{ color: '#F27D16' }}>
                      RUBRIQUE MAJEURE
                    </span>
                    <h2 className="onze-editorial-h2">Meilleurs passeurs</h2>
                  </div>
                  <button type="button" onClick={() => setActiveTab('assists')} className="onze-inline-action">
                    <span>Ouvrir la rubrique</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
                <UnavailableLeaderboardNotice
                  title="Statistique des passes décisives indisponible"
                  reason={
                    assistsData.availability.reason ??
                    'La source ne fournit pas encore les passes décisives validées.'
                  }
                  extraNote="Les passes réussies ou centres ne sont jamais assimilés à des passes décisives."
                />
              </section>
            )}
          </div>

          {/* 2. Autres classements : Décisifs, Gardiens, Notes générales */}
          <div className="onze-trio-editorial-grid">
            {/* Joueurs les plus décisifs */}
            <section className="onze-trio-col">
              <div className="onze-section-head">
                <div>
                  <span className="section-kicker">BUTS + PASSES DÉCISIVES</span>
                  <h3 className="onze-editorial-h3">
                    <TrendingUp size={15} className="text-[#0EA652]" aria-hidden="true" />
                    <span>Joueurs décisifs</span>
                  </h3>
                </div>
                <button type="button" onClick={() => setActiveTab('decisive')} className="onze-inline-action">
                  <span>Voir</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              {decisiveData.availability.available ? (
                <div className="onze-open-rank-list">
                  {decisiveData.entries.slice(0, 4).map((item) => (
                    <Link
                      key={item.player.id}
                      to="/joueurs/$playerSlug"
                      params={{ playerSlug: item.player.slug }}
                      className="onze-open-rank-row"
                    >
                      <span className="onze-rank-num tabular-nums">{item.displayRank}</span>
                      <div className="onze-rank-identity">
                        <strong>{item.player.name}</strong>
                        <span>{item.player.clubShortName} · {item.player.positionCode}</span>
                      </div>
                      <div className="onze-rank-primary-stat tabular-nums">
                        <strong className="text-[#0EA652]">{item.primaryValue}</strong>
                        <small>
                          {item.player.seasonStats.goals}B + {item.player.seasonStats.assists}P
                        </small>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <UnavailableLeaderboardNotice
                  title="Indisponible"
                  reason={decisiveData.availability.reason ?? 'Buts et passes décisives requis.'}
                />
              )}
            </section>

            {/* Meilleurs gardiens */}
            <section className="onze-trio-col">
              <div className="onze-section-head">
                <div>
                  <span className="section-kicker">SPÉCIFIQUE POSTE</span>
                  <h3 className="onze-editorial-h3">
                    <Hand size={15} className="text-[#F27D16]" aria-hidden="true" />
                    <span>Meilleurs gardiens</span>
                  </h3>
                </div>
                <button type="button" onClick={() => setActiveTab('goalkeepers')} className="onze-inline-action">
                  <span>Détails</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              {goalkeepersData.availability.available ? (
                <>
                  {goalkeepersData.hasIncompleteIndicators && (
                    <p className="onze-inline-warning">
                      Indicateurs partiels : le % d&apos;arrêts n&apos;est calculé que si les tirs subis sont fiables.
                    </p>
                  )}
                  <div className="onze-open-rank-list">
                    {goalkeepersData.entries.slice(0, 4).map((gk) => (
                      <Link
                        key={gk.player.id}
                        to="/joueurs/$playerSlug"
                        params={{ playerSlug: gk.player.slug }}
                        className="onze-open-rank-row"
                      >
                        <span className="onze-rank-num tabular-nums">{gk.displayRank}</span>
                        <div className="onze-rank-identity">
                          <strong>{gk.player.name}</strong>
                          <span>{gk.player.clubShortName} · {gk.appearances ?? '—'} m.</span>
                        </div>
                        <div className="onze-rank-primary-stat tabular-nums">
                          <strong>{gk.cleanSheets !== null ? `${gk.cleanSheets} CS` : '—'}</strong>
                          <small>
                            {gk.savePercentageReliable && gk.savePercentage !== null
                              ? `${gk.savePercentage}% arrêts`
                              : `${gk.goalsConceded ?? '—'} enc.`}
                          </small>
                        </div>
                      </Link>
                    ))}
                  </div>
                </>
              ) : (
                <UnavailableLeaderboardNotice
                  title="Indicateurs gardiens indisponibles"
                  reason={goalkeepersData.incompleteWarning ?? 'Arrêts, buts encaissés et clean sheets non disponibles.'}
                />
              )}
            </section>

            {/* Meilleures notes générales */}
            <section className="onze-trio-col">
              <div className="onze-section-head">
                <div>
                  <span className="section-kicker">NOTE GÉNÉRALE /100</span>
                  <h3 className="onze-editorial-h3">
                    <Award size={15} className="text-[#0EA652]" aria-hidden="true" />
                    <span>Meilleures notes</span>
                  </h3>
                </div>
                <button type="button" onClick={() => setActiveTab('ratings')} className="onze-inline-action">
                  <span>Classement</span>
                  <ArrowRight size={13} />
                </button>
              </div>
              {ratingsData.availability.available ? (
                <div className="onze-open-rank-list">
                  {ratingsData.entries.slice(0, 4).map((item) => (
                    <Link
                      key={item.player.id}
                      to="/joueurs/$playerSlug"
                      params={{ playerSlug: item.player.slug }}
                      className="onze-open-rank-row"
                    >
                      <span className="onze-rank-num tabular-nums">{item.displayRank}</span>
                      <div className="onze-rank-identity">
                        <strong>{item.player.name}</strong>
                        <span>{item.player.clubShortName} · {item.player.positionCode}</span>
                      </div>
                      <div className="onze-rank-primary-stat tabular-nums">
                        <strong className="text-[#045D30]">{item.primaryValue}</strong>
                        <small>/100</small>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <UnavailableLeaderboardNotice
                  title="Évaluation indisponible"
                  reason={ratingsData.availability.reason ?? 'Aucune note générale calculée ou validée.'}
                />
              )}
            </section>
          </div>

          {/* 3. Comparaison par poste (référentiel canonique ONZE CI) */}
          <section className="onze-section-band" aria-labelledby="position-comparison-heading">
            <div className="onze-section-head">
              <div>
                <span className="section-kicker">COMPARAISON PAR POSTE · RÉFÉRENTIEL LIGUE 1</span>
                <h2 id="position-comparison-heading" className="onze-editorial-h2">
                  Joueurs par ligne
                </h2>
              </div>
              <div className="segmented-tabs" role="group" aria-label="Comparer par poste">
                {POSITION_GROUPS.map((group) => (
                  <button
                    key={group}
                    type="button"
                    className={`segmented-tab${comparisonPos === group ? ' is-active' : ''}`}
                    aria-pressed={comparisonPos === group}
                    onClick={() => setComparisonPos(group)}
                  >
                    {group} ({groupedByPosition[group].length})
                  </button>
                ))}
              </div>
            </div>

            {positionSpotlightPlayers.length === 0 ? (
              <UnavailableLeaderboardNotice
                title={`Aucun joueur validé au poste « ${comparisonPos} »`}
                reason="Les joueurs en attente de vérification de saison ou de club ne sont pas publiés."
              />
            ) : (
              <div className="onze-position-compare-grid">
                {positionSpotlightPlayers.map((player) => (
                  <Link
                    key={player.id}
                    to="/joueurs/$playerSlug"
                    params={{ playerSlug: player.slug }}
                    className="onze-position-compare-row"
                  >
                    <PlayerPortraitWithRating
                      playerId={player.id}
                      playerSlug={player.slug}
                      name={player.name}
                      firstName={player.firstName}
                      lastName={player.lastName}
                      portraitUrl={player.thumbnailUrl ?? player.portraitUrl}
                      overall={player.evaluation.overall}
                      evaluationStatus={player.evaluation.status}
                      clubPrimaryColor={player.clubPrimaryColor}
                      size="row"
                    />
                    <div className="onze-compare-meta">
                      <strong>{player.name}</strong>
                      <span>
                        {player.clubShortName} · {player.positionLabel} ({player.positionCode})
                      </span>
                      <div className="onze-compare-attrs tabular-nums">
                        {player.evaluation.attributes.slice(0, 4).map((a) => (
                          <span key={a.key}>
                            {a.code} <b>{a.value !== null ? a.value : '—'}</b>
                          </span>
                        ))}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* 4. Annuaire complet (secondaire après les classements) */}
          {renderDirectoryBlock()}
        </>
      )}

      {/* ONGLET BUTEURS COMPLET */}
      {activeTab === 'scorers' && (
        <FullRankedLeaderboard
          title="Meilleurs buteurs de Ligue 1"
          kicker={`SAISON ${selectedSeason} · CLASSEMENT OFFICIEL DES BUTEURS`}
          metricLabel="BUTS"
          entries={scorersData.entries}
          availability={scorersData.availability}
          accentTone="emerald"
          methodologyNote="Départage des égalités : minutes jouées les plus faibles, puis note générale ONZE CI."
          extraDetail={(item) =>
            item.player.seasonStats.minutes !== null
              ? `${item.player.seasonStats.appearances ?? '—'} m. · ${item.player.seasonStats.minutes}'`
              : item.player.seasonStats.appearances !== null
                ? `${item.player.seasonStats.appearances} m.`
                : ''
          }
        />
      )}

      {/* ONGLET PASSEURS COMPLET */}
      {activeTab === 'assists' && (
        <FullRankedLeaderboard
          title="Meilleurs passeurs décisifs"
          kicker={`SAISON ${selectedSeason} · PASSES DÉCISIVES VALIDÉES`}
          metricLabel="PASSES D."
          entries={assistsData.entries}
          availability={assistsData.availability}
          accentTone="orange"
          methodologyNote="Seules les passes décisives validées sont comptabilisées (jamais les passes réussies ni les centres)."
          extraDetail={(item) =>
            item.player.seasonStats.appearances !== null
              ? `${item.player.seasonStats.appearances} m.`
              : ''
          }
        />
      )}

      {/* ONGLET JOUEURS LES PLUS DÉCISIFS */}
      {activeTab === 'decisive' && (
        <FullRankedLeaderboard
          title="Joueurs les plus décisifs"
          kicker={`SAISON ${selectedSeason} · BUTS + PASSES DÉCISIVES`}
          metricLabel="ACTIONS DÉCISIVES"
          entries={decisiveData.entries}
          availability={decisiveData.availability}
          accentTone="emerald"
          methodologyNote="Total calculé à partir des buts et passes décisives validés ; les deux valeurs sont affichées séparément pour transparence."
          extraDetail={(item) =>
            `${item.player.seasonStats.goals ?? '—'} buts + ${item.player.seasonStats.assists ?? '—'} passes d.`
          }
        />
      )}

      {/* ONGLET MEILLEURS GARDIENS */}
      {activeTab === 'goalkeepers' && (
        <section className="onze-section-band">
          <div className="onze-section-head">
            <div>
              <span className="section-kicker" style={{ color: '#F27D16' }}>
                SAISON {selectedSeason} · CLASSEMENT DES GARDIENS
              </span>
              <h2 className="onze-editorial-h2">Meilleurs gardiens</h2>
              <p className="onze-methodology-note">
                Évaluation basée sur les matchs disputés, arrêts, buts encaissés, clean sheets et pourcentage d&apos;arrêts
                lorsque les données de tirs cadrés sont fiables.
              </p>
            </div>
          </div>

          {goalkeepersData.incompleteWarning && (
            <div className="onze-provenance-banner is-demo" style={{ marginBottom: 14 }} role="note">
              <AlertCircle size={15} className="shrink-0" />
              <span>{goalkeepersData.incompleteWarning}</span>
            </div>
          )}

          {!goalkeepersData.availability.available ? (
            <UnavailableLeaderboardNotice
              title="Classement des gardiens indisponible"
              reason={goalkeepersData.availability.reason ?? 'Indicateurs gardiens manquants.'}
            />
          ) : (
            <div className="onze-gk-table-wrap">
              <table className="onze-gk-table tabular-nums">
                <thead>
                  <tr>
                    <th>Rang</th>
                    <th>Gardien</th>
                    <th>Matchs</th>
                    <th>Clean sheets</th>
                    <th>Arrêts</th>
                    <th>Buts enc.</th>
                    <th>% Arrêts</th>
                    <th>Note ONZE CI</th>
                  </tr>
                </thead>
                <tbody>
                  {goalkeepersData.entries.map((gk) => (
                    <tr key={gk.player.id}>
                      <td className="font-bold">{gk.displayRank}</td>
                      <td>
                        <Link
                          to="/joueurs/$playerSlug"
                          params={{ playerSlug: gk.player.slug }}
                          className="onze-gk-player-link"
                        >
                          <PlayerPortraitWithRating
                            playerId={gk.player.id}
                            playerSlug={gk.player.slug}
                            name={gk.player.name}
                            firstName={gk.player.firstName}
                            lastName={gk.player.lastName}
                            portraitUrl={gk.player.thumbnailUrl ?? gk.player.portraitUrl}
                            overall={gk.player.evaluation.overall}
                            clubPrimaryColor={gk.player.clubPrimaryColor}
                            size="compact"
                            hideRating
                          />
                          <div>
                            <strong>{gk.player.name}</strong>
                            <small>{gk.player.clubName}</small>
                          </div>
                        </Link>
                      </td>
                      <td>{gk.appearances !== null ? gk.appearances : 'Indisp.'}</td>
                      <td className="font-bold text-[#045D30]">
                        {gk.cleanSheets !== null ? gk.cleanSheets : 'Indisp.'}
                      </td>
                      <td>{gk.saves !== null ? gk.saves : 'Indisp.'}</td>
                      <td>{gk.goalsConceded !== null ? gk.goalsConceded : 'Indisp.'}</td>
                      <td>
                        {gk.savePercentageReliable && gk.savePercentage !== null
                          ? `${gk.savePercentage}%`
                          : 'Indisponible'}
                      </td>
                      <td className="font-bold">
                        {gk.player.evaluation.overall !== null
                          ? `${gk.player.evaluation.overall}/100`
                          : 'Éval. indisponible'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ONGLET MEILLEURES NOTES GÉNÉRALES */}
      {activeTab === 'ratings' && (
        <section className="onze-section-band">
          <div className="onze-section-head">
            <div>
              <span className="section-kicker">MODÈLE PONDÉRÉ PAR POSTE · DISTINCT DES NOTES DE MATCH</span>
              <h2 className="onze-editorial-h2">Meilleures notes générales ONZE CI</h2>
            </div>

            <div className="segmented-tabs" role="group" aria-label="Filtrer les notes par poste">
              {(['Tous', ...POSITION_GROUPS] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  className={`segmented-tab${ratingsPosFilter === pos ? ' is-active' : ''}`}
                  aria-pressed={ratingsPosFilter === pos}
                  onClick={() => setRatingsPosFilter(pos)}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <FullRankedLeaderboard
            title={
              ratingsPosFilter === 'Tous'
                ? 'Classement général (/100)'
                : `Notes générales — ${ratingsPosFilter}`
            }
            kicker="ÉVALUATION GLOBALE ONZE CI"
            metricLabel="/ 100"
            entries={ratingsData.entries}
            availability={ratingsData.availability}
            accentTone="emerald"
            extraDetail={(item) =>
              item.player.evaluation.status === 'manual_validated' ? 'Validée manuellement' : 'Calculée'
            }
          />
        </section>
      )}

      {/* ONGLET ANNUAIRE COMPLET */}
      {activeTab === 'directory' && renderDirectoryBlock()}
    </div>
  )
}
