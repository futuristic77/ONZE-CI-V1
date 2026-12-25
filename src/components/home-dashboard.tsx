import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, MapPin } from 'lucide-react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { AnimatedNumber, RevealSection, staggerStyle } from '@/components/motion-primitives'
import { ClubCrestBadge, StadiumOutlineIcon } from '@/components/onze-visuals'
import { PlayerPortraitWithRating } from '@/components/player-rating-lockup'
import { CLUBS, FIXTURES, NEWS_ITEMS, STANDINGS_BY_MODE } from '@/lib/onze-data'
import {
  DEFAULT_SEASON,
  getDemoPublicPlayers,
  rankTopAssists,
  rankTopScorers,
  type RankedEntry,
} from '@/lib/player-analytics'
import { computePlayerEvaluation } from '@/lib/player-rating'
import { usePublishedOverlay } from '@/lib/published-context'
import {
  adaptPublishedPlayerToPublicRecord,
  formatFreshnessSummaryFr,
  getMergedClubs,
  getMergedFixtures,
  resolveMergedClub,
} from '@/lib/published-merge'

function slugifyLeaderName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function HomeDashboard() {
  const { snapshot, getPlayerPhoto } = usePublishedOverlay()
  const hasPublishedMatches = Boolean(snapshot && snapshot.matches.length > 0)
  const hasPublishedStandings = Boolean(snapshot && snapshot.standings.length > 0)
  const hasPublishedClubs = Boolean(snapshot && snapshot.clubs.length > 0)
  const hasPublishedPlayers = Boolean(snapshot && snapshot.players.length > 0)
  const hasPublishedData = Boolean(
    snapshot &&
      (hasPublishedClubs ||
        hasPublishedPlayers ||
        hasPublishedMatches ||
        hasPublishedStandings ||
        snapshot.statsEntries.length > 0 ||
        Object.keys(snapshot.mediaByEntity).length > 0),
  )

  const freshnessSummary = formatFreshnessSummaryFr(snapshot?.freshness)
  const mergedFixtures = getMergedFixtures(snapshot)
  const featuredMatches = hasPublishedMatches
    ? [...mergedFixtures]
        .sort((a, b) => {
          const scoreA = a.status === 'finished' ? 0 : a.status === 'scheduled' ? 1 : 2
          const scoreB = b.status === 'finished' ? 0 : b.status === 'scheduled' ? 1 : 2
          if (b.matchday !== a.matchday) return b.matchday - a.matchday
          if (scoreA !== scoreB) return scoreA - scoreB
          return a.id.localeCompare(b.id)
        })
        .slice(0, 4)
    : mergedFixtures
        .filter((match) => match.featuredOrder !== undefined)
        .sort((a, b) => a.featuredOrder! - b.featuredOrder!)
        .slice(0, 4)
  const leadMatch = featuredMatches[0] ?? mergedFixtures[0] ?? FIXTURES[0]
  const leadHome = resolveMergedClub(leadMatch.homeSlug, snapshot)
  const leadAway = resolveMergedClub(leadMatch.awaySlug, snapshot)

  const leadNews = NEWS_ITEMS[0]
  const secondaryNews = NEWS_ITEMS.slice(1, 3)
  const compactStandings = hasPublishedStandings
    ? [...snapshot!.standings]
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 5)
        .map((row) => {
          const diffVal = row.goalsFor - row.goalsAgainst
          return {
            rank: row.rank,
            clubSlug: row.clubSlug,
            clubName: row.clubName,
            played: row.played,
            diff: diffVal > 0 ? `+${diffVal}` : String(diffVal),
            points: row.points,
          }
        })
    : STANDINGS_BY_MODE.general.slice(0, 5)
  const discoverClubs = getMergedClubs(snapshot).filter((c) => c.slug !== 'demo-abidjan').slice(0, 5)

  const demoPlayers = getDemoPublicPlayers(DEFAULT_SEASON)
  const publishedPlayerRecords = (snapshot?.players ?? []).map((p) =>
    adaptPublishedPlayerToPublicRecord(p, snapshot),
  )
  const featuredPlayers = hasPublishedPlayers ? publishedPlayerRecords.slice(0, 4) : demoPlayers.slice(0, 4)

  const verifiedScorerRows = (snapshot?.statsEntries ?? [])
    .filter((st) => st.category === 'scorer' && st.verified === true && Number.isFinite(st.metricValue))
    .sort((a, b) => b.metricValue - a.metricValue)

  const verifiedScorerEntries: RankedEntry[] = verifiedScorerRows.map((st, idx, arr) => {
    const club = resolveMergedClub(st.clubSlug ?? '', snapshot)
    const parts = st.entityName.trim().split(/\s+/)
    const firstName = parts[0] ?? st.entityName
    const lastName = parts.slice(1).join(' ') || firstName
    const isTied = arr.filter((r) => r.metricValue === st.metricValue).length > 1
    const firstIdx = arr.findIndex((r) => r.metricValue === st.metricValue)
    const rankNum = firstIdx + 1
    return {
      rank: rankNum,
      isTied,
      displayRank: isTied ? `${rankNum}e ex æquo` : String(rankNum).padStart(2, '0'),
      primaryValue: st.metricValue,
        player: {
          id: st.entityId || st.id,
          slug: slugifyLeaderName(st.entityName),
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
          sourceLabel: st.source.toUpperCase(),
          sourceUrl: null,
          season: st.season || snapshot?.freshness?.season || DEFAULT_SEASON,
          seasonStats: {
            season: st.season || snapshot?.freshness?.season || DEFAULT_SEASON,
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
        },
      }
    })

  const verifiedAssistRows = (snapshot?.statsEntries ?? [])
    .filter((st) => st.category === 'assist' && st.verified === true && Number.isFinite(st.metricValue))
    .sort((a, b) => b.metricValue - a.metricValue)

  const verifiedAssistEntries: RankedEntry[] = verifiedAssistRows.map((st, idx, arr) => {
    const club = resolveMergedClub(st.clubSlug ?? '', snapshot)
    const parts = st.entityName.trim().split(/\s+/)
    const firstName = parts[0] ?? st.entityName
    const lastName = parts.slice(1).join(' ') || firstName
    const isTied = arr.filter((r) => r.metricValue === st.metricValue).length > 1
    const firstIdx = arr.findIndex((r) => r.metricValue === st.metricValue)
    const rankNum = firstIdx + 1
    return {
      rank: rankNum,
      isTied,
      displayRank: isTied ? `${rankNum}e ex æquo` : String(rankNum).padStart(2, '0'),
      primaryValue: st.metricValue,
        player: {
          id: st.entityId || st.id,
          slug: slugifyLeaderName(st.entityName),
          name: st.entityName,
          firstName,
          lastName,
          shirtNumber: null,
          positionCode: 'MIL',
          positionLabel: 'Passeur vérifié',
          positionGroup: 'Milieux',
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
          sourceLabel: st.source.toUpperCase(),
          sourceUrl: null,
          season: st.season || snapshot?.freshness?.season || DEFAULT_SEASON,
          seasonStats: {
            season: st.season || snapshot?.freshness?.season || DEFAULT_SEASON,
            appearances: null,
            starts: null,
            minutes: null,
            goals: null,
            assists: st.metricValue,
            assistsAvailability: 'validated_decisive',
            yellowCards: null,
            redCards: null,
            saves: null,
            goalsConceded: null,
            cleanSheets: null,
            shotsOnTargetFaced: null,
          },
          evaluation: computePlayerEvaluation({
            positionGroup: 'Milieux',
            unavailableReason: 'Évaluation détaillée indisponible sans attributs vérifiés.',
          }),
          strengths: [],
          improvements: [],
          career: [],
          awards: [],
          cards: [],
          seasonHistory: [],
        },
      }
    })

  const playerScorers = hasPublishedData
    ? rankTopScorers(publishedPlayerRecords, { season: DEFAULT_SEASON }).entries
    : []
  const coveredScorerKeys = new Set(
    playerScorers.map((e) => `${e.player.clubSlug}:${e.player.name.toLowerCase().trim()}`),
  )
  const combinedPublishedScorers = [
    ...playerScorers,
    ...verifiedScorerEntries.filter(
      (e) => !coveredScorerKeys.has(`${e.player.clubSlug}:${e.player.name.toLowerCase().trim()}`),
    ),
  ].sort((a, b) => b.primaryValue - a.primaryValue)

  const topScorers = hasPublishedData
    ? combinedPublishedScorers.slice(0, 3)
    : rankTopScorers(demoPlayers, { season: DEFAULT_SEASON }).entries.slice(0, 3)

  const topAssists = hasPublishedData
    ? verifiedAssistEntries.length > 0
      ? verifiedAssistEntries.slice(0, 3)
      : rankTopAssists(publishedPlayerRecords, { season: DEFAULT_SEASON }).entries.slice(0, 3)
    : rankTopAssists(demoPlayers, { season: DEFAULT_SEASON }).entries.slice(0, 3)

  const leadScorer = topScorers[0] ?? null
  const scorerRunners = topScorers.slice(1, 3)
  const leadAssister = topAssists[0] ?? null
  const assisterRunners = topAssists.slice(1, 3)

  const leadChipClass =
    leadMatch.status === 'live' ? 'live' : leadMatch.status === 'scheduled' ? 'upcoming' : 'finished'
  const leadStatusText =
    leadMatch.status === 'live'
      ? `EN DIRECT - ${leadMatch.minuteOrTime}`
      : leadMatch.status === 'finished'
        ? `TERMINÉ · J${leadMatch.matchday}`
        : leadMatch.status === 'postponed'
          ? 'REPORTÉ'
          : leadMatch.status === 'cancelled'
            ? 'ANNULÉ'
            : leadMatch.dateLabel

  return (
    <div className="page-shell">
      <DataStatusNotice
        status={hasPublishedData ? 'official_verified' : 'demo'}
        sectionLabel={`Accueil · Ligue 1 ${snapshot?.freshness?.season ?? '2026-2027'}`}
        detail={
          hasPublishedData
            ? `${freshnessSummary ? `${freshnessSummary} · ` : ''}Données officielles validées publiées depuis /administration (cache #${snapshot?.cacheVersion ?? 1}). Les indicateurs sans source vérifiée (passes décisives, possession, xG) sont affichés « Donnée indisponible ».`
            : "Les rencontres, classements et classements individuels de l'accueil utilisent le jeu de démonstration séparé ; les données collectées en STAGING ne sont jamais publiées sans validation éditoriale."
        }
        compact
      />

      {/* SCREEN 1 MATCHS À LA UNE (1000103116.jpg exact fidelity) */}
      <section className="home-matches-strip" aria-labelledby="home-matches-title">
        <div className="section-header-row">
          <h2 id="home-matches-title" className="section-title">
            MATCHS À LA UNE
          </h2>
          <Link to="/matchs" className="section-more-link">
            <span>Tous les matchs</span>
            <ChevronRight size={15} />
          </Link>
        </div>

        {/* Mobile Primary Featured Card matching 1000103116.jpg */}
        <div className="mobile-featured-match-only">
          <article className="featured-mobile-glass-card is-interactive-card">
            <Link
              to="/matchs/$matchId"
              params={{ matchId: leadMatch.id }}
              className="match-card-overlay-link"
              aria-label={`Voir le match ${leadHome.name} contre ${leadAway.name}`}
            />
            <svg
              className="featured-mobile-glass-ribbons"
              viewBox="0 0 360 230"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="lg-tl-green" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#0EA652" stopOpacity="0.92" />
                  <stop offset="65%" stopColor="#0EA652" stopOpacity="0.58" />
                  <stop offset="100%" stopColor="#0EA652" stopOpacity="0.06" />
                </linearGradient>
                <linearGradient id="lg-tl-orange" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#F27D16" stopOpacity="0.88" />
                  <stop offset="100%" stopColor="#F27D16" stopOpacity="0.1" />
                </linearGradient>
                <linearGradient id="lg-br-green" x1="100%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#0EA652" stopOpacity="0.16" />
                  <stop offset="50%" stopColor="#0EA652" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#0EA652" stopOpacity="0.96" />
                </linearGradient>
                <linearGradient id="lg-br-orange" x1="100%" y1="20%" x2="10%" y2="100%">
                  <stop offset="0%" stopColor="#F27D16" stopOpacity="0.22" />
                  <stop offset="55%" stopColor="#F27D16" stopOpacity="0.78" />
                  <stop offset="100%" stopColor="#F27D16" stopOpacity="0.94" />
                </linearGradient>
                <linearGradient id="lg-glass-sheen" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.86" />
                  <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.48" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.12" />
                </linearGradient>
              </defs>

              {/* Top-left emerald + subtle orange + frosted white glass wave */}
              <path d="M0 0 H88 C62 34 30 68 0 116 Z" fill="url(#lg-tl-green)" />
              <path d="M0 64 C22 46 42 28 60 12 C42 46 20 82 0 118 Z" fill="url(#lg-tl-orange)" />
              <path d="M0 44 C34 18 68 4 108 0 H84 C48 22 22 50 0 88 Z" fill="url(#lg-glass-sheen)" />
              <path d="M0 98 C28 58 64 26 112 0 L126 0 C82 32 42 74 0 132 Z" fill="rgba(255,255,255,0.62)" />
              <path d="M0 100 C30 58 66 25 114 0" fill="none" stroke="rgba(255,255,255,0.94)" strokeWidth="1.6" />

              {/* Bottom-right emerald + vibrant orange + frosted white glass wave */}
              <path d="M360 94 C332 132 296 178 242 230 H360 Z" fill="url(#lg-br-green)" />
              <path d="M360 144 C332 168 290 198 226 230 H292 C322 212 345 190 360 172 Z" fill="url(#lg-br-orange)" />
              <path d="M360 66 C322 108 278 168 202 230 H242 C298 182 336 138 360 104 Z" fill="rgba(255,255,255,0.64)" />
              <path d="M360 118 C326 154 274 198 214 230 H232 C288 198 332 164 360 134 Z" fill="rgba(255,255,255,0.78)" />
              <path d="M360 120 C324 156 274 198 214 230" fill="none" stroke="rgba(255,255,255,0.95)" strokeWidth="1.5" />
            </svg>

            <div className="featured-mobile-glass-top">
              <span className={`status-chip ${leadChipClass}`}>
                {leadMatch.status === 'live' && (
                  <span className="dot" style={{ width: 6.5, height: 6.5, borderRadius: 99, background: 'currentColor' }} />
                )}
                <span>{leadStatusText}</span>
              </span>
            </div>

            <div className="featured-mobile-glass-score">
              <Link to="/clubs/$clubSlug" params={{ clubSlug: leadHome.slug }} className="home-match-side">
                <ClubCrestBadge club={leadHome} size={46} asecSubtitle="MIMOSAE" />
                <strong>{leadMatch.homeShort}</strong>
              </Link>

              <div className="home-match-center tabular-nums">
                {leadMatch.homeScore !== null && leadMatch.awayScore !== null ? (
                  <>
                    <b>
                      {leadMatch.homeScore} – {leadMatch.awayScore}
                    </b>
                    <small>{leadMatch.status === 'live' ? leadMatch.minuteOrTime : 'Score final'}</small>
                  </>
                ) : (
                  <>
                    <b style={{ fontSize: 22, color: '#5C645E' }}>VS</b>
                    <small>{leadMatch.minuteOrTime}</small>
                  </>
                )}
              </div>

              <Link to="/clubs/$clubSlug" params={{ clubSlug: leadAway.slug }} className="home-match-side">
                <ClubCrestBadge club={leadAway} size={46} />
                <strong>{leadMatch.awayShort}</strong>
              </Link>
            </div>

            <div className="featured-mobile-glass-venue">
              <StadiumOutlineIcon size={22} />
              <span>{leadMatch.venue}</span>
            </div>

            <span className="featured-mobile-glass-cta is-cue" aria-hidden="true">
              <span>Voir le match</span>
              <ChevronRight size={16} strokeWidth={2.3} />
            </span>
          </article>
        </div>

        {/* Desktop 3-Card Row */}
        <div className="home-matches-cards">
          {featuredMatches.map((match, idx) => {
            const homeClub = resolveMergedClub(match.homeSlug, snapshot)
            const awayClub = resolveMergedClub(match.awaySlug, snapshot)
            const chipClass =
              match.status === 'live'
                ? 'live'
                : match.status === 'scheduled'
                  ? 'upcoming'
                  : 'finished'

            return (
              <Link
                key={match.id}
                to="/matchs/$matchId"
                params={{ matchId: match.id }}
                className="home-match-tile liquid-glass onze-stagger-item"
                style={staggerStyle(idx, 38, 6)}
              >
                <div className="home-match-tile-top">
                  <span className={`status-chip ${chipClass}`}>
                    {match.status === 'live' && <span className="dot" style={{ width: 6, height: 6, borderRadius: 99, background: 'currentColor' }} />}
                    {match.status === 'live'
                      ? `EN DIRECT - ${match.minuteOrTime}`
                      : match.status === 'scheduled'
                        ? match.dateLabel
                        : match.statusLabel}
                  </span>
                </div>

                <div className="home-match-tile-body">
                  <div className="home-match-side">
                    <ClubCrestBadge club={homeClub} size={38} />
                    <strong>{match.homeShort}</strong>
                  </div>

                  <div className="home-match-center tabular-nums">
                    {match.homeScore !== null && match.awayScore !== null ? (
                      <>
                        <b>
                          {match.homeScore} – {match.awayScore}
                        </b>
                        <small>{match.status === 'live' ? match.minuteOrTime : 'Score final'}</small>
                      </>
                    ) : (
                      <>
                        <b style={{ fontSize: 20, color: '#5C645E' }}>VS</b>
                        <small>{match.minuteOrTime}</small>
                      </>
                    )}
                  </div>

                  <div className="home-match-side">
                    <ClubCrestBadge club={awayClub} size={38} />
                    <strong>{match.awayShort}</strong>
                  </div>
                </div>

                <div className="home-match-venue">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <MapPin size={12} /> {match.venue}
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      <section className="home-main-grid" aria-label="Classement, clubs, joueurs et actualités">
        <div className="home-col-stack">
          <article className="section-card home-section-news">
            <div className="section-header-row">
              <h2 className="section-title">ÉDITORIAL &amp; ACTUALITÉS</h2>
              <Link to="/matchs" className="section-more-link">
                Toute l&apos;actu <ChevronRight size={15} />
              </Link>
            </div>

            <div className="editorial-grid">
              <Link to="/matchs/$matchId" params={{ matchId: leadMatch.id }} className="editorial-feature-card">
                <img src={leadNews.imageUrl} alt={leadNews.title} loading="lazy" />
                <div className="editorial-feature-body">
                  <span className="hero-badge-green">{leadNews.category}</span>
                  <h3>{leadNews.title}</h3>
                  <p>{leadNews.excerpt}</p>
                </div>
              </Link>

              <div className="editorial-secondary-stack">
                {secondaryNews.map((item) => (
                  <Link
                    key={item.id}
                    to="/clubs/$clubSlug"
                    params={{ clubSlug: item.clubSlug ?? 'asec-mimosas' }}
                    className="editorial-mini-card"
                  >
                    <div className="editorial-mini-thumb">
                      <img src={item.imageUrl} alt={item.title} loading="lazy" />
                    </div>
                    <div>
                      <span className="section-kicker" style={{ fontSize: 9.5, marginBottom: 3 }}>
                        {item.category}
                      </span>
                      <h4>{item.title}</h4>
                      <p>
                        {item.publishedAgo} · {item.readTime}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </article>

          <article className="section-card home-section-players">
            <div className="section-header-row">
              <Link to="/joueurs-a-suivre" className="section-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>JOUEURS À SUIVRE</span>
              </Link>
              <Link to="/joueurs-a-suivre" className="section-more-link">
                <span>Découvrir la sélection</span>
                <ChevronRight size={15} />
              </Link>
            </div>

            <div className="players-watch-grid">
              {featuredPlayers.map((player, idx) => {
                const publishedPhoto = getPlayerPhoto(player.id) ?? getPlayerPhoto(player.slug)
                const thumbSrc = publishedPhoto?.url ?? player.thumbnailUrl ?? player.portraitUrl
                return (
                  <Link
                    key={player.id}
                    to="/joueurs/$playerSlug"
                    params={{ playerSlug: player.slug }}
                    className="player-watch-card onze-stagger-item"
                    style={staggerStyle(idx, 40, 6)}
                  >
                    <div className="player-watch-media onze-portrait-reveal">
                      {thumbSrc ? (
                        <img
                          src={thumbSrc}
                          alt={player.name}
                          width={120}
                          height={122}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
                          style={
                            publishedPhoto?.cropHint
                              ? {
                                  objectPosition: `${publishedPhoto.cropHint.x}% ${publishedPhoto.cropHint.y}%`,
                                }
                              : undefined
                          }
                        />
                      ) : (
                        <div
                          style={{
                            width: '100%',
                            height: '100%',
                            display: 'grid',
                            placeItems: 'center',
                            fontFamily: 'Montserrat, sans-serif',
                            fontSize: 32,
                            fontWeight: 700,
                            color: '#0B4F32',
                          }}
                        >
                          {player.firstName[0]}
                          {player.lastName[0]}
                        </div>
                      )}
                      {player.evaluation.overall !== null && (
                        <span className="player-watch-tag green tabular-nums">
                          {player.evaluation.overall}/100 · {player.positionCode}
                        </span>
                      )}
                    </div>
                    <div className="player-watch-info">
                      <strong>{player.name}</strong>
                      <small>
                        {player.clubName} · {player.positionCode}
                      </small>
                    </div>
                  </Link>
                )
              })}
            </div>
          </article>
        </div>

        <div className="home-col-stack">
          <article className="section-card liquid-glass home-section-standings">
            <div className="section-header-row">
              <h2 className="section-title">CLASSEMENT EN BREF</h2>
              <Link to="/competition" className="section-more-link">
                {hasPublishedStandings ? `Saison ${snapshot?.freshness?.season ?? '2026-2027'}` : 'Journée 12'}
              </Link>
            </div>

            <table className="compact-standings-table tabular-nums" aria-label="Classement en bref Ligue 1 LONACI">
              <thead>
                <tr>
                  <th>Pos</th>
                  <th>Club</th>
                  <th>J</th>
                  <th>Diff</th>
                  <th>Pts</th>
                </tr>
              </thead>
              <tbody>
                {compactStandings.map((row) => {
                  const club = resolveMergedClub(row.clubSlug, snapshot)
                  return (
                    <tr key={row.clubSlug} className={row.rank === 1 ? 'is-leader' : undefined}>
                      <td>{row.rank}</td>
                      <td>
                        <Link to="/clubs/$clubSlug" params={{ clubSlug: row.clubSlug }} className="compact-standings-club">
                          <ClubCrestBadge club={club} size={22} />
                          <span>{row.clubName}</span>
                        </Link>
                      </td>
                      <td>{row.played}</td>
                      <td>{row.diff}</td>
                      <td>
                        <strong>
                          <AnimatedNumber value={row.points} duration={360} startRatio={0.5} />
                        </strong>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            <div style={{ marginTop: 12, textAlign: 'center', borderTop: '1px solid rgba(20,23,21,0.07)', paddingTop: 12 }}>
              <Link to="/competition" className="section-more-link" style={{ justifyContent: 'center' }}>
                Classement complet <ArrowRight size={14} />
              </Link>
            </div>
          </article>

          <article className="section-card home-section-clubs">
            <div className="section-header-row">
              <h2 className="section-title">CLUBS À DÉCOUVRIR</h2>
              <Link to="/clubs" className="section-more-link">
                Voir tous <ChevronRight size={15} />
              </Link>
            </div>

            <div className="clubs-discover-strip">
              {discoverClubs.map((club) => (
                <Link key={club.id} to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="club-discover-tile">
                  <ClubCrestBadge club={club} size={38} />
                  <span>{club.shortName}</span>
                </Link>
              ))}
            </div>
          </article>
        </div>
      </section>

      {/* MISES EN AVANT ACCUEIL : MEILLEURS BUTEURS & MEILLEURS PASSEURS */}
      <RevealSection as="section" className="onze-home-leaders-band">
        {/* Colonne 1 : MEILLEURS BUTEURS */}
        <article className="onze-home-leader-col" aria-labelledby="home-top-scorers-title">
          <div className="onze-section-head">
            <div>
              <span className="section-kicker" style={{ color: '#0EA652' }}>
                {hasPublishedData ? 'LIGUE 1 IVOIRIENNE · DONNÉES VÉRIFIÉES' : 'LIGUE 1 IVOIRIENNE · DONNÉES DE DÉMONSTRATION'}
              </span>
              <h2 id="home-top-scorers-title" className="onze-editorial-h2">
                MEILLEURS BUTEURS
              </h2>
            </div>
            <Link to="/joueurs" search={{ tab: 'scorers' }} className="onze-inline-action">
              <span>Voir le classement complet</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {!leadScorer && hasPublishedData && (
            <div className="onze-empty-stat-state" role="status">
              <div>
                <strong>Donnée indisponible</strong>
                <p>Aucun classement vérifié des buteurs n&apos;est encore publié pour la saison en cours.</p>
              </div>
            </div>
          )}

          {leadScorer && (
            <Link
              to="/joueurs/$playerSlug"
              params={{ playerSlug: leadScorer.player.slug }}
              className="onze-leader-stage onze-lg-panel"
            >
              <div className="onze-leader-rank-col">
                <span className="onze-leader-rank tabular-nums" style={{ color: '#0EA652' }}>
                  {leadScorer.displayRank}
                </span>
                <div className="onze-leader-metric tabular-nums">
                  <strong style={{ color: '#0EA652' }}>
                    <AnimatedNumber value={leadScorer.primaryValue} duration={460} startRatio={0.35} />
                  </strong>
                  <span>BUTS</span>
                </div>
              </div>

              <div className="onze-leader-visual onze-portrait-reveal">
                <PlayerPortraitWithRating
                  playerId={leadScorer.player.id}
                  playerSlug={leadScorer.player.slug}
                  name={leadScorer.player.name}
                  firstName={leadScorer.player.firstName}
                  lastName={leadScorer.player.lastName}
                  portraitUrl={leadScorer.player.portraitUrl}
                  overall={leadScorer.player.evaluation.overall}
                  evaluationStatus={leadScorer.player.evaluation.status}
                  clubPrimaryColor={leadScorer.player.clubPrimaryColor}
                  size="podium"
                />
              </div>

              <div className="onze-leader-meta">
                <h3>{leadScorer.player.name}</h3>
                <div className="onze-leader-club-row">
                  <span className="onze-player-club-inline">
                    <ClubCrestBadge
                      club={{
                        slug: leadScorer.player.clubSlug,
                        name: leadScorer.player.clubName,
                        shortName: leadScorer.player.clubShortName,
                        primaryColor: leadScorer.player.clubPrimaryColor,
                        secondaryColor: leadScorer.player.clubSecondaryColor,
                      }}
                      size={18}
                    />
                    <span>{leadScorer.player.clubName}</span>
                  </span>
                  <span className="onze-dot-sep" aria-hidden="true">·</span>
                  <span>{leadScorer.player.positionCode}</span>
                </div>
              </div>
            </Link>
          )}

          {scorerRunners.length > 0 && (
            <div className="onze-open-rank-list">
              {scorerRunners.map((item) => (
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
                    <span className="onze-player-club-inline">
                      <ClubCrestBadge
                        club={{
                          slug: item.player.clubSlug,
                          name: item.player.clubName,
                          shortName: item.player.clubShortName,
                          primaryColor: item.player.clubPrimaryColor,
                          secondaryColor: item.player.clubSecondaryColor,
                        }}
                        size={15}
                      />
                      <span>{item.player.clubName}</span>
                    </span>
                  </div>
                  <div className="onze-rank-primary-stat tabular-nums">
                    <strong style={{ color: '#0EA652' }}>
                      <AnimatedNumber value={item.primaryValue} duration={420} startRatio={0.4} />
                    </strong>
                    <small>BUTS</small>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </article>

        {/* Colonne 2 : MEILLEURS PASSEURS */}
        <article className="onze-home-leader-col" aria-labelledby="home-top-assists-title">
          <div className="onze-section-head">
            <div>
              <span className="section-kicker" style={{ color: '#F27D16' }}>
                {hasPublishedData ? 'PASSES DÉCISIVES · SOURCE VÉRIFIÉE REQUISE' : 'PASSES DÉCISIVES · DONNÉES DE DÉMONSTRATION'}
              </span>
              <h2 id="home-top-assists-title" className="onze-editorial-h2">
                MEILLEURS PASSEURS
              </h2>
            </div>
            <Link to="/joueurs" search={{ tab: 'assists' }} className="onze-inline-action">
              <span>Voir le classement complet</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          {!leadAssister && hasPublishedData && (
            <div className="onze-empty-stat-state" role="status">
              <div>
                <strong>Donnée indisponible</strong>
                <p>
                  Aucune source publique vérifiée (y compris Global Sports Archive) ne publie actuellement les passes
                  décisives de Ligue 1 LONACI 2026-2027.
                </p>
              </div>
            </div>
          )}

          {leadAssister && (
            <Link
              to="/joueurs/$playerSlug"
              params={{ playerSlug: leadAssister.player.slug }}
              className="onze-leader-stage onze-lg-panel"
            >
              <div className="onze-leader-rank-col">
                <span className="onze-leader-rank tabular-nums" style={{ color: '#F27D16' }}>
                  {leadAssister.displayRank}
                </span>
                <div className="onze-leader-metric tabular-nums">
                  <strong style={{ color: '#F27D16' }}>
                    <AnimatedNumber value={leadAssister.primaryValue} duration={460} startRatio={0.35} />
                  </strong>
                  <span>PASSES D.</span>
                </div>
              </div>

              <div className="onze-leader-visual onze-portrait-reveal">
                <PlayerPortraitWithRating
                  playerId={leadAssister.player.id}
                  playerSlug={leadAssister.player.slug}
                  name={leadAssister.player.name}
                  firstName={leadAssister.player.firstName}
                  lastName={leadAssister.player.lastName}
                  portraitUrl={leadAssister.player.portraitUrl}
                  overall={leadAssister.player.evaluation.overall}
                  evaluationStatus={leadAssister.player.evaluation.status}
                  clubPrimaryColor={leadAssister.player.clubPrimaryColor}
                  size="podium"
                />
              </div>

              <div className="onze-leader-meta">
                <h3>{leadAssister.player.name}</h3>
                <div className="onze-leader-club-row">
                  <span className="onze-player-club-inline">
                    <ClubCrestBadge
                      club={{
                        slug: leadAssister.player.clubSlug,
                        name: leadAssister.player.clubName,
                        shortName: leadAssister.player.clubShortName,
                        primaryColor: leadAssister.player.clubPrimaryColor,
                        secondaryColor: leadAssister.player.clubSecondaryColor,
                      }}
                      size={18}
                    />
                    <span>{leadAssister.player.clubName}</span>
                  </span>
                  <span className="onze-dot-sep" aria-hidden="true">·</span>
                  <span>{leadAssister.player.positionCode}</span>
                </div>
              </div>
            </Link>
          )}

          {assisterRunners.length > 0 && (
            <div className="onze-open-rank-list">
              {assisterRunners.map((item) => (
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
                    <span className="onze-player-club-inline">
                      <ClubCrestBadge
                        club={{
                          slug: item.player.clubSlug,
                          name: item.player.clubName,
                          shortName: item.player.clubShortName,
                          primaryColor: item.player.clubPrimaryColor,
                          secondaryColor: item.player.clubSecondaryColor,
                        }}
                        size={15}
                      />
                      <span>{item.player.clubName}</span>
                    </span>
                  </div>
                  <div className="onze-rank-primary-stat tabular-nums">
                    <strong style={{ color: '#F27D16' }}>
                      <AnimatedNumber value={item.primaryValue} duration={420} startRatio={0.4} />
                    </strong>
                    <small>PASSES D.</small>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </article>
      </RevealSection>

      <section className="manifesto-banner" aria-label="Manifeste ONZE CI">
        <strong>SUIVRE · COMPRENDRE · VIBRER</strong>
        <span>
          {hasPublishedData
            ? `L'esprit du football ivoirien — ${freshnessSummary || 'Données officielles validées'}`
            : "L'esprit du football ivoirien — Données de démonstration fictives"}
        </span>
      </section>
    </div>
  )
}
