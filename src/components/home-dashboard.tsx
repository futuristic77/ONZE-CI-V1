import { Link } from '@tanstack/react-router'
import { ArrowRight, ChevronRight, CirclePlay, MapPin } from 'lucide-react'
import { ClubCrestBadge, StadiumOutlineIcon } from '@/components/onze-visuals'
import { CLUBS, FIXTURES, NEWS_ITEMS, PLAYERS, STANDINGS_BY_MODE, getClubBySlug, getPlayerThumbnailUrl } from '@/lib/onze-data'

export function HomeDashboard() {
  const featuredMatches = FIXTURES
    .filter((match) => match.featuredOrder !== undefined)
    .sort((a, b) => a.featuredOrder! - b.featuredOrder!)
    .slice(0, 4)
  const leadMatch = featuredMatches[0] ?? FIXTURES[0]
  const leadHome = getClubBySlug(leadMatch.homeSlug)
  const leadAway = getClubBySlug(leadMatch.awaySlug)

  const leadNews = NEWS_ITEMS[0]
  const secondaryNews = NEWS_ITEMS.slice(1, 3)
  const compactStandings = STANDINGS_BY_MODE.general.slice(0, 5)
  const discoverClubs = CLUBS.filter((c) => c.slug !== 'demo-abidjan').slice(0, 5)
  const featuredPlayers = PLAYERS.slice(0, 4)

  return (
    <div className="page-shell">
      {/* SCREEN 1 HERO BANNER (1000103111.jpg) */}
      <section className="home-hero-banner" aria-labelledby="home-hero-heading">
        <div className="home-hero-content">
          <div className="home-hero-badges">
            <span className="hero-badge-green">À LA UNE</span>
            <span className="hero-badge-amber">DIRECT - LIGUE 1 LONACI</span>
          </div>
          <h1 id="home-hero-heading">
            Le football ivoirien, en direct
          </h1>
          <p>
            Suivez en exclusivité toute l&apos;actualité, les matchs en direct, les coulisses et
            l&apos;évolution du football ivoirien.
          </p>
          <div className="home-hero-cta-row">
            <Link to="/matchs/$matchId" params={{ matchId: 'asec-afad-j12' }} className="btn-green">
              <CirclePlay size={16} />
              <span>Voir le direct</span>
            </Link>
            <Link to="/matchs/$matchId" params={{ matchId: leadMatch.id }} className="btn-glass-dark">
              <span>Lire l&apos;analyse</span>
            </Link>
          </div>
        </div>
      </section>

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
          <div className="featured-mobile-glass-card">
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
              <span className="status-chip live">
                <span className="dot" style={{ width: 6.5, height: 6.5, borderRadius: 99, background: 'currentColor' }} />
                <span>EN DIRECT - {leadMatch.minuteOrTime}</span>
              </span>
            </div>

            <div className="featured-mobile-glass-score">
              <Link to="/clubs/$clubSlug" params={{ clubSlug: leadHome.slug }} className="home-match-side">
                <ClubCrestBadge club={leadHome} size={46} asecSubtitle="MIMOSAE" />
                <strong>{leadMatch.homeShort}</strong>
              </Link>

              <div className="home-match-center tabular-nums">
                <b>
                  {leadMatch.homeScore} – {leadMatch.awayScore}
                </b>
                <small>67&apos;</small>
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

            <Link to="/matchs/$matchId" params={{ matchId: leadMatch.id }} className="featured-mobile-glass-cta">
              <span>Voir le match</span>
              <ChevronRight size={16} strokeWidth={2.3} />
            </Link>
          </div>
        </div>

        {/* Desktop 3-Card Row */}
        <div className="home-matches-cards">
          {featuredMatches.map((match) => {
            const homeClub = getClubBySlug(match.homeSlug)
            const awayClub = getClubBySlug(match.awaySlug)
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
                className="home-match-tile liquid-glass"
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

      <section className="mobile-home-standings" aria-labelledby="mobile-home-standings-title">
        <div className="section-header-row">
          <h2 id="mobile-home-standings-title" className="section-title">Classement</h2>
          <Link to="/competition" className="section-more-link">Tout voir <ChevronRight size={15} /></Link>
        </div>
        <div className="mobile-home-standings-list">
          {compactStandings.slice(0, 3).map((row) => {
            const club = getClubBySlug(row.clubSlug)
            return (
              <Link key={row.clubSlug} to="/clubs/$clubSlug" params={{ clubSlug: row.clubSlug }} className="mobile-home-standing-row">
                <span className="tabular-nums">{row.rank}</span>
                <ClubCrestBadge club={club} size={24} />
                <strong>{row.clubName}</strong>
                <span className="tabular-nums">{row.points} pts</span>
              </Link>
            )
          })}
        </div>
      </section>

      {/* DESKTOP SECONDARY SECTIONS (Hidden on mobile so Screen 1 matches 1000103111.jpg strictly) */}
      <section className="home-main-grid home-secondary-desktop" aria-label="Actualités, classement, joueurs et clubs">
        <div className="home-col-stack">
          <article className="section-card">
            <div className="section-header-row">
              <h2 className="section-title">ÉDITORIAL &amp; ACTUALITÉS</h2>
              <Link to="/matchs" className="section-more-link">
                Toute l&apos;actu <ChevronRight size={15} />
              </Link>
            </div>

            <div className="editorial-grid">
              <Link to="/matchs/$matchId" params={{ matchId: 'asec-afad-j12' }} className="editorial-feature-card">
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

          <article className="section-card">
            <div className="section-header-row">
              <h2 className="section-title">JOUEURS À SUIVRE</h2>
              <Link to="/joueurs" className="section-more-link">
                Voir tous <ChevronRight size={15} />
              </Link>
            </div>

            <div className="players-watch-grid">
              {featuredPlayers.map((player) => {
                const thumbnailUrl = getPlayerThumbnailUrl(player.portraitUrl)
                return (
                  <Link
                    key={player.id}
                    to="/joueurs/$playerSlug"
                    params={{ playerSlug: player.slug }}
                    className="player-watch-card"
                  >
                    <div className="player-watch-media">
                      {thumbnailUrl ? (
                        <img
                          src={thumbnailUrl}
                          alt={player.name}
                          width={120}
                          height={122}
                          referrerPolicy="no-referrer"
                          loading="lazy"
                          decoding="async"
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
                      {player.tag && (
                        <span className={`player-watch-tag ${player.tag.tone}`}>{player.tag.label}</span>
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
          <article className="section-card liquid-glass">
            <div className="section-header-row">
              <h2 className="section-title">CLASSEMENT EN BREF</h2>
              <Link to="/competition" className="section-more-link">
                Journée 12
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
                  const club = getClubBySlug(row.clubSlug)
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
                        <strong>{row.points}</strong>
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

          <article className="section-card">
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

      <section className="manifesto-banner" aria-label="Manifeste ONZE CI">
        <strong>SUIVRE · COMPRENDRE · VIBRER</strong>
        <span>L&apos;esprit du football ivoirien — Données de démonstration fictives</span>
      </section>
    </div>
  )
}
