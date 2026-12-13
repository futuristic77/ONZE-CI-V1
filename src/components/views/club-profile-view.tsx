import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, Building2, Calendar, Shield, Trophy, Tv, UserCheck } from 'lucide-react'
import { useState } from 'react'
import {
  ClubCrestBadge,
  IvorianFlag,
  MiniBars,
  MiniRingProgress,
  MiniSparkline,
} from '@/components/onze-visuals'
import { OnzePlayerCard } from '@/components/player-card'
import { CLUBS, FIXTURES, NEWS_ITEMS, PLAYERS, getClubBySlug, getPlayerThumbnailUrl } from '@/lib/onze-data'

type ClubTab = 'overview' | 'squad' | 'stats' | 'matches' | 'history' | 'cards'

export function ClubProfileView({ clubSlug }: { clubSlug: string }) {
  const club = getClubBySlug(clubSlug)
  const [activeTab, setActiveTab] = useState<ClubTab>('overview')
  const [posFilter, setPosFilter] = useState<'Tous' | 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'>('Tous')
  const [matchFilter, setMatchFilter] = useState<'all' | 'upcoming' | 'finished'>('all')

  const squadPlayers = PLAYERS.filter((p) => (posFilter === 'Tous' ? true : p.positionGroup === posFilter))
  const featuredPlayer = PLAYERS[0]
  const miniSquad = squadPlayers.slice(1, 7)

  const clubMatches = FIXTURES.filter((m) => {
    if (matchFilter === 'upcoming') return m.status === 'scheduled'
    if (matchFilter === 'finished') return m.status === 'finished' || m.status === 'live'
    return true
  })

  const nextMatch = FIXTURES.find((m) => m.id === 'demo-san-pedro-j16') ?? FIXTURES[1]
  const nextAwayClub = getClubBySlug(nextMatch.awaySlug)

  const rankLabel = club.rank === 1 ? '1er' : `${club.rank}e`

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <Link to="/clubs" className="btn-outline-clean" style={{ minHeight: 32, padding: '0 12px', fontSize: 11.5 }}>
          <ArrowLeft size={14} />
          <span>Clubs · Ligue 1 Ivoirienne</span>
        </Link>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {CLUBS.slice(0, 4).map((c) => (
            <Link
              key={c.slug}
              to="/clubs/$clubSlug"
              params={{ clubSlug: c.slug }}
              className={`segmented-tab${c.slug === club.slug ? ' is-active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                border: '1px solid rgba(20,23,21,0.08)',
                background: c.slug === club.slug ? '#00A651' : '#FFFFFF',
                color: c.slug === club.slug ? '#FFFFFF' : '#141715',
              }}
            >
              {c.shortName}
            </Link>
          ))}
        </div>
      </div>

      {/* REF-01 & REF-06 CLUB HERO WITH FROSTED LIQUID GLASS CARD */}
      <section className="club-hero-desktop" aria-labelledby="club-title">
        <div className="club-hero-glass-panel liquid-glass">
          <ClubCrestBadge club={club} size={74} />
          <div className="club-hero-info">
            <h1 id="club-title">{club.name}</h1>
            <p className="club-hero-sub">
              Ligue 1 LONACI · {club.city}
            </p>
            <div className="club-meta-grid">
              <span className="club-meta-chip">
                <Trophy size={13} /> Ligue 1 Ivoirienne
              </span>
              <span className="club-meta-chip">
                <Building2 size={13} /> {club.stadium}
              </span>
              <span className="club-meta-chip">
                <Calendar size={13} /> Fondé en {club.founded}
              </span>
              <span className="club-meta-chip">
                <UserCheck size={13} /> Entraîneur : {club.coach}
              </span>
            </div>
            <span className="club-position-pill tabular-nums">
              <Shield size={12} /> {rankLabel} POSITION · {club.points} PTS
            </span>
          </div>
        </div>
      </section>

      {/* SUBNAV TABS (REF-01 & REF-06) */}
      <nav className="profile-subnav" aria-label="Sections du club">
        {(
          [
            ['overview', "Vue d'ensemble"],
            ['squad', 'Effectif'],
            ['stats', 'Statistiques'],
            ['matches', 'Calendrier & Matchs'],
            ['history', 'Palmarès & Histoire'],
            ['cards', 'Collections ONZE CI'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`profile-subnav-tab${activeTab === key ? ' is-active' : ''}`}
            onClick={() => setActiveTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* HORIZONTAL KPI STRIP (REF-01, REF-05, REF-06) */}
      <section className="club-kpi-strip tabular-nums" aria-label="Résumé sportif">
        <div className="club-kpi-item is-green">
          <strong>{club.points}</strong>
          <span>Points</span>
        </div>
        <div className="club-kpi-item">
          <strong>{club.played}</strong>
          <span>Matchs Joués</span>
        </div>
        <div className="club-kpi-item is-green">
          <strong>{club.wins}</strong>
          <span>Victoires</span>
        </div>
        <div className="club-kpi-item">
          <strong>{club.draws}</strong>
          <span>Nuls</span>
        </div>
        <div className="club-kpi-item is-orange">
          <strong>{club.losses}</strong>
          <span>Défaites</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {club.form.map((res, idx) => (
            <span
              key={idx}
              className={`form-pill ${res === 'V' ? 'is-v' : res === 'N' ? 'is-n' : 'is-d'}`}
            >
              {res}
            </span>
          ))}
        </div>
        <div style={{ fontSize: 11.5, color: '#5C645E' }}>
          Domicile: <strong style={{ color: '#141715' }}>{club.homeRecord}</strong> · Ext:{' '}
          <strong style={{ color: '#141715' }}>{club.awayRecord}</strong>
        </div>
      </section>

      {/* TAB: FULL SQUAD (REF-05) */}
      {activeTab === 'squad' && (
        <section className="section-card">
          <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
            <div>
              <span className="section-kicker">EFFECTIF 2026–2027</span>
              <h2 className="section-title">EFFECTIF COMPLET ({PLAYERS.length} JOUEURS CLÉS)</h2>
            </div>
            <div className="segmented-tabs">
              {(['Tous', 'Gardiens', 'Défenseurs', 'Milieux', 'Attaquants'] as const).map((pos) => (
                <button
                  key={pos}
                  type="button"
                  className={`segmented-tab${posFilter === pos ? ' is-active' : ''}`}
                  onClick={() => setPosFilter(pos)}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
            {squadPlayers.map((p) => (
              <Link
                key={p.id}
                to="/joueurs/$playerSlug"
                params={{ playerSlug: p.slug }}
                className="editorial-mini-card"
                style={{ gridTemplateColumns: '48px minmax(0, 1fr) auto' }}
              >
                <div className="squad-mini-avatar" style={{ margin: 0, width: 48, height: 48 }}>
                  {p.portraitUrl ? (
                    <img
                      src={getPlayerThumbnailUrl(p.portraitUrl) ?? p.portraitUrl}
                      alt={p.name}
                      width={120}
                      height={122}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span>
                      {p.firstName[0]}
                      {p.lastName[0]}
                    </span>
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h4 style={{ margin: 0 }}>
                    N°{p.shirtNumber} · {p.name}
                  </h4>
                  <p style={{ margin: '2px 0 0' }}>{p.positionLabel}</p>
                </div>
                <strong className="tabular-nums" style={{ fontSize: 16, fontFamily: 'Sora, sans-serif', color: '#00A651' }}>
                  {p.rating}
                </strong>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* TAB: CARDS ONLY */}
      {activeTab === 'cards' && (
        <section className="section-card">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">COLLECTIONS ONZE CI</span>
              <h2 className="section-title">CARTES DISTINGUÉES DU CLUB</h2>
            </div>
            <Link to="/cartes" className="section-more-link">
              Studio 5 Familles <ArrowRight size={14} />
            </Link>
          </div>
          <div className="cards-5-carousel w-full max-w-full min-w-0">
            {featuredPlayer.cards.map((c) => (
              <Link
                key={c.family}
                to="/joueurs/$playerSlug"
                params={{ playerSlug: featuredPlayer.slug }}
                className="block w-full max-w-full min-w-0 box-border"
              >
                <OnzePlayerCard
                  family={c.family}
                  rating={c.rating}
                  position={c.position}
                  playerName={featuredPlayer.name}
                  imageUrl={c.imageUrl}
                  club={club}
                  shirtNumber={featuredPlayer.shirtNumber}
                  stats={featuredPlayer.radar}
                  paletteMode="club"
                />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* DEFAULT OVERVIEW 3-COLUMN BENTO (REF-06 DESKTOP + REF-01 MOBILE) */}
      {(activeTab === 'overview' || activeTab === 'stats' || activeTab === 'matches' || activeTab === 'history') && (
        <div className="club-3col-grid">
          {/* COLUMN 1: EFFECTIF + JOUEURS DISTINGUÉS */}
          <div className="club-col-stack">
            <section className="section-card">
              <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
                <h2 className="section-title">EFFECTIF</h2>
                <button type="button" className="section-more-link" style={{ border: 0, background: 'transparent', cursor: 'pointer' }} onClick={() => setActiveTab('squad')}>
                  Tout voir <ArrowRight size={13} />
                </button>
              </div>

              <div className="segmented-tabs" style={{ width: '100%', overflowX: 'auto' }}>
                {(['Tous', 'Gardiens', 'Défenseurs', 'Milieux', 'Attaquants'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    className={`segmented-tab${posFilter === pos ? ' is-active' : ''}`}
                    style={{ padding: '0 10px', fontSize: 11 }}
                    onClick={() => setPosFilter(pos)}
                  >
                    {pos}
                  </button>
                ))}
              </div>

              <div className="squad-layout">
                <Link to="/joueurs/$playerSlug" params={{ playerSlug: featuredPlayer.slug }} className="squad-featured-player">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontSize: 18, fontWeight: 800, color: '#00A651', fontFamily: 'Sora, sans-serif' }}>
                      {featuredPlayer.rating}
                    </span>
                    <IvorianFlag width={16} height={11} />
                  </div>
                  <img
                    src={featuredPlayer.portraitUrl ?? ''}
                    alt={featuredPlayer.name}
                    width={531}
                    height={540}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                  <div style={{ marginTop: 8 }}>
                    <strong style={{ display: 'block', fontSize: 12, textTransform: 'uppercase' }}>{featuredPlayer.name}</strong>
                    <span style={{ fontSize: 10.5, color: '#5C645E' }}>
                      {featuredPlayer.positionCode} · N°{featuredPlayer.shirtNumber}
                    </span>
                  </div>
                </Link>

                <div className="squad-mini-grid">
                  {miniSquad.slice(0, 4).map((p) => (
                    <Link key={p.id} to="/joueurs/$playerSlug" params={{ playerSlug: p.slug }} className="squad-mini-tile">
                      <div className="squad-mini-tile-top">
                        <span>{p.positionCode}</span>
                        <span className="rating-pill-green tabular-nums">{p.rating}</span>
                      </div>
                      <div className="squad-mini-avatar">
                        {p.portraitUrl ? (
                          <img
                      src={getPlayerThumbnailUrl(p.portraitUrl) ?? p.portraitUrl}
                      alt={p.name}
                      width={120}
                      height={122}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                        ) : (
                          <span>
                            {p.firstName[0]}
                            {p.lastName[0]}
                          </span>
                        )}
                      </div>
                      <strong>{p.name}</strong>
                    </Link>
                  ))}
                </div>
              </div>
            </section>

            <section className="section-card">
              <div className="section-header-row">
                <h2 className="section-title">JOUEURS DISTINGUÉS</h2>
                <Link to="/cartes" className="section-more-link">
                  5 familles <ArrowRight size={13} />
                </Link>
              </div>
              <div className="club-distinguished-grid grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-2.5 w-full max-w-full min-w-0">
                {(['base', 'potm', 'revelation'] as const).map((fam) => {
                  const cardData = featuredPlayer.cards.find((c) => c.family === fam) ?? featuredPlayer.cards[0]
                  return (
                    <Link
                      key={fam}
                      to="/joueurs/$playerSlug"
                      params={{ playerSlug: featuredPlayer.slug }}
                      className="block w-full max-w-full min-w-0 box-border"
                    >
                      <OnzePlayerCard
                        family={fam}
                        rating={cardData.rating}
                        position={cardData.position}
                        playerName={featuredPlayer.name}
                        imageUrl={cardData.imageUrl}
                        club={club}
                        shirtNumber={featuredPlayer.shirtNumber}
                        stats={featuredPlayer.radar}
                      />
                    </Link>
                  )
                })}
              </div>
            </section>
          </div>

          {/* COLUMN 2: STATISTIQUES DE LA SAISON + ACTUALITÉS */}
          <div className="club-col-stack">
            <section className="section-card">
              <div className="section-header-row">
                <div>
                  <span className="section-kicker">LIGUE 1 IVOIRIENNE 2026/2027</span>
                  <h2 className="section-title">STATISTIQUES DE LA SAISON</h2>
                </div>
              </div>

              <div className="season-stats-grid tabular-nums">
                <div className="season-stat-box">
                  <label>Buts Marqués</label>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6 }}>
                    <strong>{club.goalsFor}</strong>
                    <MiniBars color="#00A651" />
                  </div>
                  <small>1er du championnat</small>
                </div>

                <div className="season-stat-box">
                  <label>Buts Encaissés</label>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6 }}>
                    <strong>{club.goalsAgainst}</strong>
                    <MiniSparkline color="#F57C00" />
                  </div>
                  <small style={{ color: '#F57C00' }}>2e défense</small>
                </div>

                <div className="season-stat-box">
                  <label>Clean Sheets</label>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <strong>8 / {club.played}</strong>
                    <MiniRingProgress ratio={8 / Math.max(1, club.played)} />
                  </div>
                </div>

                <div className="season-stat-box">
                  <label>Possession moyenne</label>
                  <strong>54.8%</strong>
                </div>

                <div className="season-stat-box">
                  <label>Meilleur Buteur</label>
                  <strong style={{ fontSize: 13.5 }}>Koffi Yao</strong>
                  <small>12 buts</small>
                </div>

                <div className="season-stat-box">
                  <label>Meilleur Passeur</label>
                  <strong style={{ fontSize: 13.5 }}>S. Koné</strong>
                  <small>7 passes d.</small>
                </div>
              </div>

              <div className="dual-progress-row">
                <div className="dual-progress-item">
                  <span>Tirs</span>
                  <div className="dual-bar">
                    <i style={{ width: '58%' }} />
                    <i style={{ width: '42%' }} />
                  </div>
                </div>
                <div className="dual-progress-item">
                  <span>Passes réussies</span>
                  <div className="dual-bar">
                    <i style={{ width: '46%' }} />
                    <i style={{ width: '54%' }} />
                  </div>
                </div>
                <div className="dual-progress-item">
                  <span>Duels gagnés</span>
                  <div className="dual-bar">
                    <i style={{ width: '38%' }} />
                    <i style={{ width: '62%' }} />
                  </div>
                </div>
              </div>
            </section>

            <section className="section-card">
              <div className="section-header-row">
                <h2 className="section-title">ACTUALITÉS DU CLUB</h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {NEWS_ITEMS.map((item) => (
                  <Link key={item.id} to="/matchs" className="editorial-mini-card" style={{ gridTemplateColumns: '68px minmax(0, 1fr)' }}>
                    <div className="editorial-mini-thumb" style={{ width: 68, height: 54 }}>
                      <img src={item.imageUrl} alt={item.title} loading="lazy" />
                    </div>
                    <div>
                      <h4>{item.title}</h4>
                      <p>{item.publishedAgo}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          {/* COLUMN 3: MATCHS + HISTOIRE & PALMARÈS */}
          <div className="club-col-stack">
            <section className="section-card">
              <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
                <h2 className="section-title">MATCHS</h2>
                <div className="segmented-tabs">
                  {(
                    [
                      ['all', 'Tous'],
                      ['upcoming', 'À venir'],
                      ['finished', 'Résultats'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      className={`segmented-tab${matchFilter === k ? ' is-active' : ''}`}
                      style={{ padding: '0 9px', minHeight: 26, fontSize: 10.5 }}
                      onClick={() => setMatchFilter(k)}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Next Match Highlight Box (REF-01 & REF-06) */}
              <Link
                to="/matchs/$matchId"
                params={{ matchId: nextMatch.id }}
                className="liquid-glass"
                style={{ display: 'block', padding: '12px 14px', borderRadius: 12, marginBottom: 12 }}
              >
                <span className="section-kicker" style={{ fontSize: 9.5 }}>
                  PROCHAIN MATCH · J16
                </span>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 }}>
                  <strong style={{ fontSize: 13 }}>
                    {club.name.toUpperCase()} vs {nextAwayClub.shortName}
                  </strong>
                  <ClubCrestBadge club={nextAwayClub} size={26} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, fontSize: 11, color: '#5C645E' }}>
                  <span>{nextMatch.dateLabel}</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 800, color: '#141715' }}>
                    <Tv size={12} /> ONZE TV
                  </span>
                </div>
              </Link>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {clubMatches.slice(0, 3).map((m, idx) => (
                  <Link
                    key={m.id}
                    to="/matchs/$matchId"
                    params={{ matchId: m.id }}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '32px 1fr auto 1fr 22px',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 4px',
                      borderTop: idx > 0 ? '1px solid rgba(20,23,21,0.07)' : undefined,
                      fontSize: 11.5,
                    }}
                  >
                    <span style={{ color: '#5C645E', fontWeight: 700 }}>J{m.matchday}</span>
                    <strong style={{ textAlign: 'right' }}>{m.homeShort}</strong>
                    <span className="tabular-nums" style={{ fontWeight: 800, paddingInline: 6 }}>
                      {m.homeScore !== null ? `${m.homeScore} – ${m.awayScore}` : 'VS'}
                    </span>
                    <strong>{m.awayShort}</strong>
                    <span className={`form-pill ${m.status === 'finished' || m.status === 'live' ? 'is-v' : 'is-n'}`}>
                      {m.status === 'finished' || m.status === 'live' ? 'V' : 'N'}
                    </span>
                  </Link>
                ))}
              </div>
            </section>

            <section className="section-card">
              <div className="section-header-row">
                <h2 className="section-title">HISTOIRE &amp; PALMARÈS</h2>
              </div>
              <div className="career-timeline" style={{ marginBottom: 14 }}>
                {club.historyTimeline.map((item, idx) => (
                  <div
                    key={item.year}
                    className="career-timeline-item"
                    style={{ gridTemplateColumns: '46px 14px minmax(0, 1fr)' }}
                  >
                    <span className="career-year tabular-nums">{item.year}</span>
                    <div className="career-node-col">
                      <span className={`career-node-dot${idx === 0 ? ' is-orange' : ''}`} />
                      {idx < club.historyTimeline.length - 1 && <span className="career-node-line" />}
                    </div>
                    <span style={{ fontWeight: 600 }}>{item.label}</span>
                  </div>
                ))}
              </div>

              <div className="palmares-chips">
                {club.honors.map((honor) => (
                  <div key={honor.title} className="palmares-chip">
                    <Trophy size={15} />
                    <span>
                      <strong>{honor.count}</strong> {honor.title}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
