import { Link } from '@tanstack/react-router'
import { ArrowLeft, ChevronLeft, ChevronRight, Medal, ShieldAlert, Trophy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  ClubCrestBadge,
  IvorianFlag,
  MiniBars,
  MiniSparkline,
  NoteRing,
  RadarHexChart,
} from '@/components/onze-visuals'
import { OnzePlayerCard } from '@/components/player-card'
import { FIXTURES, PLAYERS, getClubBySlug, getPlayerBySlug } from '@/lib/onze-data'

type PlayerTab = 'overview' | 'stats' | 'matches' | 'career' | 'awards' | 'cards'

export function PlayerProfileView({ playerSlug }: { playerSlug: string }) {
  const player = getPlayerBySlug(playerSlug)
  const club = getClubBySlug(player.clubSlug)
  const [activeTab, setActiveTab] = useState<PlayerTab>('overview')
  const carouselRef = useRef<HTMLDivElement>(null)
  const pendingTabScroll = useRef<PlayerTab | null>(null)
  const clubFixtures = FIXTURES.filter((match) => match.homeSlug === player.clubSlug || match.awaySlug === player.clubSlug).slice(0, 6)

  const selectPlayerTab = (tab: PlayerTab) => {
    if (tab === activeTab) {
      document.getElementById(`player-section-${tab}`)?.scrollIntoView({ behavior: 'auto', block: 'start' })
      return
    }
    pendingTabScroll.current = tab
    setActiveTab(tab)
  }

  useEffect(() => {
    const tab = pendingTabScroll.current
    if (!tab || tab !== activeTab) return
    pendingTabScroll.current = null
    document.getElementById(`player-section-${tab}`)?.scrollIntoView({ behavior: 'auto', block: 'start' })
  }, [activeTab])

  const scrollCarousel = (dir: -1 | 1) => {
    carouselRef.current?.scrollBy({ left: dir * 240, behavior: 'auto' })
  }

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <Link to="/joueurs" className="btn-outline-clean" style={{ minHeight: 32, padding: '0 12px', fontSize: 11.5 }}>
          <ArrowLeft size={14} />
          <span>Profil Joueur</span>
        </Link>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {PLAYERS.slice(0, 4).map((p) => (
            <Link
              key={p.slug}
              to="/joueurs/$playerSlug"
              params={{ playerSlug: p.slug }}
              className={`segmented-tab${p.slug === player.slug ? ' is-active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                border: '1px solid rgba(20,23,21,0.08)',
                background: p.slug === player.slug ? '#00A651' : '#FFFFFF',
                color: p.slug === player.slug ? '#FFFFFF' : '#141715',
              }}
            >
              {p.name}
            </Link>
          ))}
        </div>
      </div>

      {/* REF-04 & REF-07 PLAYER HERO */}
      <section className="player-hero-desktop" aria-labelledby="player-name-heading">
        <div className="player-hero-portrait">
          {player.portraitUrl ? (
            <img
              src={player.portraitUrl}
              alt={player.name}
              width={531}
              height={540}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'grid',
                placeItems: 'center',
                background: 'linear-gradient(155deg, #EBF1EC, #D9E5DD)',
                fontFamily: 'var(--font-display)',
                fontSize: 48,
                fontWeight: 700,
                color: '#0B4F32',
              }}
            >
              {player.firstName[0]}
              {player.lastName[0]}
            </div>
          )}
        </div>

        <div className="player-hero-bio">
          <h1 id="player-name-heading">{player.name}</h1>
          <p className="player-hero-role">
            {player.positionLabel.toUpperCase()} ({player.positionCode}) — {player.clubName} / {player.nationality} — N°
            {player.shirtNumber}
          </p>
          <div className="player-hero-clubs">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <IvorianFlag width={18} height={12} />
              <span>{player.nationality}</span>
            </span>
            <Link to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ClubCrestBadge club={club} size={24} />
              <span>{player.clubName}</span>
            </Link>
          </div>
          <div className="player-hero-attrs">
            {player.age} ans · {player.height} · {player.foot} · {player.international}
          </div>

          <nav className="profile-subnav" style={{ borderBottom: 0, marginTop: 4 }} aria-label="Navigation du profil joueur">
            {(
              [
                ['overview', "Vue d'ensemble"],
                ['stats', 'Statistiques'],
                ['matches', 'Matchs'],
                ['career', 'Carrière'],
                ['awards', 'Palmarès'],
                ['cards', 'Cartes ONZE CI'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`profile-subnav-tab${activeTab === k ? ' is-active' : ''}`}
                aria-current={activeTab === k ? 'location' : undefined}
                onClick={() => selectPlayerTab(k)}
              >
                {lbl}
              </button>
            ))}
          </nav>
        </div>

        <NoteRing score={player.rating} />
      </section>

      {/* REF-07 3-COLUMN BENTO & REF-04 STACK */}
      <div className="player-3col-grid">
        {/* COL 1: SIGNATURE SPORTIVE ONZE CI (RADAR HEXAGONAL) */}
        <section id="player-section-overview" className="section-card player-tab-target">
          <div className="section-header-row">
            <h2 className="section-title">SIGNATURE SPORTIVE ONZE CI</h2>
          </div>

          <RadarHexChart radar={player.radar} />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14, borderTop: '1px solid rgba(20,23,21,0.08)', paddingTop: 12 }}>
            <div>
              <strong style={{ display: 'block', fontSize: 11.5, marginBottom: 6 }}>Points forts</strong>
              <ul style={{ margin: 0, paddingLeft: 14, fontSize: 11.5, color: '#5C645E', lineHeight: 1.65 }}>
                {player.strengths.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
            <div>
              <strong style={{ display: 'block', fontSize: 11.5, marginBottom: 6 }}>Axes d&apos;amélioration</strong>
              <ul style={{ margin: 0, paddingLeft: 14, fontSize: 11.5, color: '#5C645E', lineHeight: 1.65 }}>
                {player.improvements.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* COL 2: STATISTIQUES SAISON + SAISON EN IMAGES */}
        <div className="club-col-stack">
          <section id="player-section-stats" className="section-card player-tab-target">
            <div className="section-header-row">
              <div>
                <h2 className="section-title">STATISTIQUES SAISON 2026/2027</h2>
                <span style={{ fontSize: 11, color: '#5C645E' }}>Ligue 1 Ivoirienne</span>
              </div>
              <button
                type="button"
                className="section-more-link"
                style={{ border: 0, background: 'transparent', cursor: 'pointer' }}
                onClick={() => selectPlayerTab('stats')}
              >
                Voir plus
              </button>
            </div>

            <div className="player-stats-6grid tabular-nums">
              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.appearances}</strong>
                  <span>Matchs</span>
                </div>
                <span style={{ width: 28, height: 20, border: '1.5px solid #00A651', borderRadius: 3, display: 'inline-block' }} aria-hidden="true" />
              </div>

              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.goals}</strong>
                  <span>Buts</span>
                </div>
                <MiniSparkline color="#00A651" />
              </div>

              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.assists}</strong>
                  <span>Passes D.</span>
                </div>
                <MiniBars color="#9CA39E" />
              </div>

              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.starts}</strong>
                  <span>Titularisations</span>
                </div>
                <MiniBars color="#00A651" />
              </div>

              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.minutes.toLocaleString('fr-FR')}</strong>
                  <span>Min Jouées</span>
                </div>
                <MiniSparkline color="#00A651" />
              </div>

              <div className="player-stat-cell">
                <div>
                  <strong>{player.seasonStats.yellowCards}</strong>
                  <span>Cartons Jaunes</span>
                </div>
                <ShieldAlert size={18} style={{ color: '#EAB308' }} />
              </div>
            </div>
          </section>

          <section className="section-card">
            <div className="section-header-row">
              <h2 className="section-title">SAISON EN IMAGES</h2>
            </div>

            <div className="season-gallery-3">
              <div className="season-photo-tile">
                <img src="/onze-match-hero.webp" alt="Célébration vs San Pedro" loading="lazy" />
                <span>Célébration vs San Pedro</span>
              </div>
              <div className="season-photo-tile">
                <img src="/onze-match-hero.webp" alt="Derby d'Abidjan" style={{ objectPosition: 'left center' }} loading="lazy" />
                <span>Derby d&apos;Abidjan</span>
              </div>
              <div className="season-photo-tile">
                <img src="/onze-ci-brand-board.png" alt="Entraînement Sol Béni" loading="lazy" />
                <span>Entraînement Sol Béni</span>
              </div>
            </div>
          </section>
        </div>

        {/* COL 3: PARCOURS & CARRIÈRE + PALMARÈS */}
        <section id="player-section-career" className="section-card player-tab-target">
          <div className="section-header-row">
            <h2 className="section-title">PARCOURS &amp; CARRIÈRE</h2>
          </div>

          <div className="career-timeline">
            {player.career.map((step, idx) => {
              const stepClub = getClubBySlug(step.clubSlug)
              return (
                <div key={step.period} className="career-timeline-item">
                  <span className="career-year tabular-nums">{step.period}</span>
                  <div className="career-node-col">
                    <span className={`career-node-dot${step.highlight ? ' is-orange' : ''}`} />
                    {idx < player.career.length - 1 && <span className="career-node-line" />}
                  </div>
                  <ClubCrestBadge club={stepClub} size={24} />
                  <div>
                    <strong style={{ display: 'block', fontSize: 12.5 }}>{step.club}</strong>
                    <span style={{ fontSize: 11, color: '#5C645E' }}>{step.summary}</span>
                  </div>
                </div>
              )
            })}
          </div>

          <div id="player-section-awards" className="player-tab-target" style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid rgba(20,23,21,0.08)' }}>
            <h3 className="section-title" style={{ fontSize: 14, marginBottom: 10 }}>
              PALMARÈS
            </h3>
            <div className="palmares-chips">
              {player.awards.map((award, idx) => (
                <div key={award} className="palmares-chip">
                  {idx === 2 ? <Medal size={15} /> : <Trophy size={15} />}
                  <span>{award}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {activeTab === 'matches' && (
        <section id="player-section-matches" className="section-card player-tab-target" aria-labelledby="player-matches-title">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">CALENDRIER DU CLUB · LIGUE 1</span>
              <h2 id="player-matches-title" className="section-title">MATCHS DE {club.shortName}</h2>
            </div>
          </div>
          <div className="player-matches-list">
            {clubFixtures.length > 0 ? clubFixtures.map((match) => (
              <Link key={match.id} to="/matchs/$matchId" params={{ matchId: match.id }} className="player-match-row">
                <span className={`status-chip ${match.status === 'live' ? 'live' : match.status === 'scheduled' ? 'upcoming' : 'finished'}`}>
                  {match.statusLabel}
                </span>
                <div className="player-match-score tabular-nums">
                  <strong>{match.homeShort}</strong>
                  <span>{match.homeScore !== null && match.awayScore !== null ? `${match.homeScore} – ${match.awayScore}` : 'VS'}</span>
                  <strong>{match.awayShort}</strong>
                </div>
                <small>{match.dateLabel}</small>
              </Link>
            )) : <p className="club-squad-empty">Aucun match disponible pour ce club.</p>}
          </div>
        </section>
      )}

      {/* REF-07 & REF-04 FULL-WIDTH 5-FAMILY CARD COLLECTION */}
      {activeTab === 'cards' && (
      <section id="player-section-cards" className="section-card player-tab-target" aria-labelledby="player-collection-title">
        <div className="section-header-row player-collection-header">
          <div className="player-collection-title-row">
            <h2 id="player-collection-title" className="section-title">
              COLLECTION ONZE CI
            </h2>
            <span className="section-kicker" style={{ color: '#5C645E' }}>
              5 FAMILLES DISTINCTES
            </span>
          </div>
          <div className="player-collection-actions">
            <button type="button" onClick={() => scrollCarousel(-1)} className="btn-outline-clean" style={{ minHeight: 30, padding: '0 8px' }} aria-label="Carte précédente">
              <ChevronLeft size={15} />
            </button>
            <button type="button" onClick={() => scrollCarousel(1)} className="btn-outline-clean" style={{ minHeight: 30, padding: '0 8px' }} aria-label="Carte suivante">
              <ChevronRight size={15} />
            </button>
            <Link to="/cartes" className="section-more-link">
              Explorer <ChevronRight size={14} />
            </Link>
          </div>
        </div>

        <div ref={carouselRef} className="cards-5-carousel">
          {player.cards.map((card) => (
            <OnzePlayerCard
              key={card.family}
              family={card.family}
              rating={card.rating}
              position={card.position}
              playerName={player.name}
              imageUrl={card.imageUrl}
              club={club}
              shirtNumber={player.shirtNumber}
              stats={player.radar}
            />
          ))}
        </div>
      </section>
      )}
    </div>
  )
}
