import { Link } from '@tanstack/react-router'
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, Crown, Trophy } from 'lucide-react'
import { useState } from 'react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { ClubCrestBadge } from '@/components/onze-visuals'
import { MatchGlassCard } from '@/components/views/matches-view'
import { STANDINGS_BY_MODE } from '@/lib/onze-data'
import { usePublishedOverlay } from '@/lib/published-context'
import {
  formatFreshnessSummaryFr,
  getMergedClubs,
  getMergedFixtures,
  resolveMergedClub,
} from '@/lib/published-merge'

export function CompetitionView() {
  const { snapshot } = usePublishedOverlay()
  const [tableMode, setTableMode] = useState<'general' | 'home' | 'away'>('general')
  const [matchday, setMatchday] = useState(12)
  const [showAllRows, setShowAllRows] = useState(false)
  const [fixtureFilter, setFixtureFilter] = useState<'all' | 'upcoming' | 'finished'>('all')

  const hasPublishedStandings = Boolean(snapshot && snapshot.standings.length > 0)
  const freshnessSummary = formatFreshnessSummaryFr(snapshot?.freshness)
  const publishedRows = hasPublishedStandings
    ? [...snapshot!.standings]
        .sort((a, b) => a.rank - b.rank)
        .map((r) => {
          const diffVal = r.goalsFor - r.goalsAgainst
          return {
            rank: r.rank,
            clubSlug: r.clubSlug,
            clubName: r.clubName,
            played: r.played,
            won: r.won,
            drawn: r.drawn,
            lost: r.lost,
            goalsFor: r.goalsFor,
            goalsAgainst: r.goalsAgainst,
            diff: diffVal > 0 ? `+${diffVal}` : String(diffVal),
            points: r.points,
          }
        })
    : []

  const splitUnavailable = hasPublishedStandings && tableMode !== 'general'
  const rows = hasPublishedStandings
    ? tableMode === 'general'
      ? publishedRows
      : []
    : STANDINGS_BY_MODE[tableMode]
  const podium = [rows[1], rows[0], rows[2]].filter(Boolean)
  const visibleRows = showAllRows ? rows : rows.slice(0, 6)

  const totalGoalsFor = hasPublishedStandings
    ? publishedRows.reduce((acc, r) => acc + r.goalsFor, 0)
    : 21
  const totalPlayedTeams = hasPublishedStandings
    ? publishedRows.reduce((acc, r) => acc + r.played, 0)
    : 12
  const goalsPerTeamMatch = totalPlayedTeams > 0 ? (totalGoalsFor / totalPlayedTeams).toFixed(2) : '—'

  const filteredFixtures = getMergedFixtures(snapshot)
    .filter((f) => {
      if (fixtureFilter === 'upcoming') return f.status === 'scheduled'
      if (fixtureFilter === 'finished') return f.status === 'finished' || f.status === 'live'
      return true
    })
    .slice(0, 4)

  const sidebarClubs = getMergedClubs(snapshot).filter((c) => c.slug !== 'demo-abidjan').slice(0, 8)

  return (
    <div className="page-shell competition-shell" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <DataStatusNotice
        status={hasPublishedStandings ? 'official_verified' : 'demo'}
        sectionLabel="Classement Ligue 1"
        detail={
          hasPublishedStandings
            ? `${freshnessSummary ? `${freshnessSummary} · ` : ''}Classement publié après validation arithmétique et éditoriale (cache #${snapshot?.cacheVersion ?? 1}).`
            : 'Ce tableau présente les données de démonstration ONZE CI ; le classement collecté sur 10namic, AFAD et ASEC reste en prévalidation sur STAGING.'
        }
        compact
      />

      {/* SCREEN 2 (1000103113.jpg) & REF-09 STANDINGS HERO + PODIUM + TABLE */}
      <section className="standings-hero-surface onze-ribbons-bg" aria-labelledby="competition-heading">
        <div className="standings-hero-top">
          <div>
            <span className="standings-comp-kicker">
              <Trophy size={18} style={{ color: '#D49B1A' }} />
              <span>
                <strong>LIGUE 1 LONACI</strong>
                <small>Saison {snapshot?.freshness?.season ?? '2026-2027'}</small>
              </span>
            </span>
            <h1 id="competition-heading" className="standings-hero-title">
              Classement
            </h1>
            <p className="standings-hero-sub">La hiérarchie du championnat en un coup d&apos;œil</p>
            <p className="standings-hero-round-mobile tabular-nums">
              {hasPublishedStandings ? `Saison ${snapshot?.freshness?.season ?? '2026-2027'} · Classement vérifié` : `Journée ${matchday} / 30`}
            </p>
          </div>

          {!hasPublishedStandings && (
            <div className="round-pill-control liquid-glass desktop-round-pill" role="group" aria-label="Sélectionner une journée">
              <button type="button" aria-label="Journée précédente" onClick={() => setMatchday((d) => Math.max(1, d - 1))}>
                <ChevronLeft size={14} />
              </button>
              <CalendarDays size={14} style={{ color: '#0EA652' }} />
              <span className="tabular-nums">Journée {matchday} / 30</span>
              <button type="button" aria-label="Journée suivante" onClick={() => setMatchday((d) => Math.min(30, d + 1))}>
                <ChevronRight size={14} />
              </button>
            </div>
          )}
        </div>

        {/* 3-COLUMN LIQUID GLASS PODIUM (Screen 2 exact data & frosted tints) */}
        <div className="podium-glass-grid">
          {podium.map((team, idx) => {
            const isFirst = idx === 1
            const isThird = idx === 2
            const club = resolveMergedClub(team.clubSlug, snapshot)
            const tintClass = isFirst
              ? 'liquid-glass-champagne is-first'
              : isThird
                ? 'liquid-glass is-third-peach'
                : 'liquid-glass is-second-cool'

            return (
              <Link
                key={team.clubSlug}
                to="/clubs/$clubSlug"
                params={{ clubSlug: team.clubSlug }}
                className={`podium-glass-card ${tintClass}`}
              >
                <span className="podium-rank-label">
                  {isFirst && <Crown size={18} style={{ color: '#D49B1A' }} />}
                  <span>{isFirst ? '1er' : idx === 0 ? '2e' : '3e'}</span>
                </span>
                <ClubCrestBadge club={club} size={isFirst ? 50 : 42} />
                <strong className="podium-club-name">{team.clubName}</strong>
                <span className="podium-pts tabular-nums">{team.points} pts</span>
                <span className="podium-meta tabular-nums">
                  {team.played} MJ | {team.diff} Diff
                </span>
              </Link>
            )
          })}
        </div>

        {/* MOBILE SEGMENTED TABS BETWEEN PODIUM & TABLE (1000103113.jpg) */}
        <div className="standings-tabs-mobile-row">
          <div className="segmented-tabs" role="tablist" aria-label="Filtrer le classement">
            <button
              type="button"
              role="tab"
              aria-selected={tableMode === 'general'}
              className={`segmented-tab${tableMode === 'general' ? ' is-active' : ''}`}
              onClick={() => setTableMode('general')}
            >
              Général
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tableMode === 'home'}
              className={`segmented-tab${tableMode === 'home' ? ' is-active' : ''}`}
              onClick={() => setTableMode('home')}
            >
              Domicile
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tableMode === 'away'}
              className={`segmented-tab${tableMode === 'away' ? ' is-active' : ''}`}
              onClick={() => setTableMode('away')}
            >
              Extérieur
            </button>
          </div>
        </div>

        {/* TABLEAU CLASSEMENT LIQUID GLASS */}
        <div className="standings-glass-panel liquid-glass">
          {splitUnavailable ? (
            <div className="onze-empty-stat-state" role="status" style={{ margin: 16 }}>
              <div>
                <strong>Donnée indisponible</strong>
                <p>
                  La ventilation domicile / extérieur n&apos;est pas publiée par les sources publiques vérifiées.
                  Sélectionnez « Général » pour consulter le classement validé.
                </p>
              </div>
            </div>
          ) : (
            <div className="full-standings-table-wrap">
              <table className="full-standings-table tabular-nums" aria-label="Classement Ligue 1 LONACI">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Club</th>
                    <th>MJ</th>
                    <th>V</th>
                    <th className="col-desktop-only">N</th>
                    <th className="col-desktop-only">D</th>
                    <th className="col-desktop-only">BP / BC</th>
                    <th>Diff</th>
                    <th>PTS</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row) => {
                    const club = resolveMergedClub(row.clubSlug, snapshot)
                    const zoneClass =
                      row.rank === 1
                        ? 'is-zone-leader'
                        : row.rank === 2
                          ? 'is-zone-second'
                          : row.rank === 3
                            ? 'is-zone-continental'
                            : undefined
                    return (
                      <tr key={row.clubSlug} className={zoneClass}>
                        <td>{String(row.rank).padStart(2, '0')}</td>
                        <td>
                          <Link to="/clubs/$clubSlug" params={{ clubSlug: row.clubSlug }} className="compact-standings-club">
                            <ClubCrestBadge club={club} size={22} />
                            <span>{row.clubName}</span>
                          </Link>
                        </td>
                        <td>{row.played}</td>
                        <td>{row.won}</td>
                        <td className="col-desktop-only">{row.drawn}</td>
                        <td className="col-desktop-only">{row.lost}</td>
                        <td className="col-desktop-only">
                          {row.goalsFor} / {row.goalsAgainst}
                        </td>
                        <td>{row.diff}</td>
                        <td>
                          <strong>{row.points}</strong>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="standings-panel-footer">
            <button
              type="button"
              onClick={() => setShowAllRows((prev) => !prev)}
              className="standings-expand-btn"
            >
              <span>{showAllRows ? 'Réduire le classement' : 'Voir le classement complet'}</span>
              <ArrowRight size={14} />
            </button>

            <div className="segmented-tabs standings-tabs-desktop-only" role="tablist" aria-label="Filtrer le classement desktop">
              <button
                type="button"
                role="tab"
                aria-selected={tableMode === 'general'}
                className={`segmented-tab${tableMode === 'general' ? ' is-active' : ''}`}
                onClick={() => setTableMode('general')}
              >
                Général
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tableMode === 'home'}
                className={`segmented-tab${tableMode === 'home' ? ' is-active' : ''}`}
                onClick={() => setTableMode('home')}
              >
                Domicile
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tableMode === 'away'}
                className={`segmented-tab${tableMode === 'away' ? ' is-active' : ''}`}
                onClick={() => setTableMode('away')}
              >
                Extérieur
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* DESKTOP SECONDARY SECTIONS (Hidden on mobile so Screen 2 stays 100% pure to 1000103113.jpg) */}
      <div className="home-main-grid competition-secondary-desktop" style={{ marginTop: 0 }}>
        <section className="section-card">
          <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
            <div>
              <span className="section-kicker">LIGUE 1 LONACI</span>
              <h2 className="section-title">MATCHS &amp; CALENDRIER</h2>
            </div>

            <div className="segmented-tabs" role="tablist" aria-label="Filtrer les rencontres">
              <button
                type="button"
                role="tab"
                aria-selected={fixtureFilter === 'all'}
                className={`segmented-tab${fixtureFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setFixtureFilter('all')}
              >
                Tous
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={fixtureFilter === 'upcoming'}
                className={`segmented-tab${fixtureFilter === 'upcoming' ? ' is-active' : ''}`}
                onClick={() => setFixtureFilter('upcoming')}
              >
                À venir
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={fixtureFilter === 'finished'}
                className={`segmented-tab${fixtureFilter === 'finished' ? ' is-active' : ''}`}
                onClick={() => setFixtureFilter('finished')}
              >
                Résultats
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {filteredFixtures.map((match) => (
              <MatchGlassCard key={match.id} match={match} variant="grid" />
            ))}
          </div>
        </section>

        <div className="home-col-stack">
          <section className="section-card">
            <div className="section-header-row">
              <h2 className="section-title">STATISTIQUES COLLECTIVES</h2>
            </div>
            <div className="season-stats-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
              <div className="season-stat-box tabular-nums">
                <label>Buts marqués</label>
                <strong>{totalGoalsFor}</strong>
                <small>{hasPublishedStandings ? `${goalsPerTeamMatch} / équipe-match` : '1,75 / match (leader)'}</small>
              </div>
              <div className="season-stat-box tabular-nums">
                <label>{hasPublishedStandings ? 'Équipes publiées' : 'Buts encaissés'}</label>
                <strong>{hasPublishedStandings ? publishedRows.length : 9}</strong>
                <small style={{ color: '#F27D16' }}>
                  {hasPublishedStandings ? 'Contrôle mathématique OK' : '0,75 / match'}
                </small>
              </div>
              <div className="season-stat-box tabular-nums">
                <label>Possession moyenne</label>
                <strong>{hasPublishedStandings ? 'Indisp.' : '56,4%'}</strong>
                <small>{hasPublishedStandings ? 'Donnée indisponible' : 'Moyenne du Top 3'}</small>
              </div>
              <div className="season-stat-box tabular-nums">
                <label>Clean Sheets</label>
                <strong>{hasPublishedStandings ? 'Indisp.' : '6'}</strong>
                <small>{hasPublishedStandings ? 'Donnée indisponible' : 'Sur 12 journées'}</small>
              </div>
            </div>
          </section>

          <section className="section-card">
            <div className="section-header-row">
              <h2 className="section-title">CLUBS DE LIGUE 1</h2>
              <Link to="/clubs" className="section-more-link">
                Tous <ChevronRight size={14} />
              </Link>
            </div>
            <div className="clubs-discover-strip" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
              {sidebarClubs.map((club) => (
                <Link key={club.id} to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="club-discover-tile">
                  <ClubCrestBadge club={club} size={32} />
                  <span>{club.shortName}</span>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
