import { useId } from 'react'
import { Link } from '@tanstack/react-router'
import type {
  ClubProfile,
  FixtureItem,
  MatchDuelPlayer,
  MatchLineupData,
  MatchStarter,
} from '@/lib/onze-data'
import { ClubCrestBadge, IvorianFlag, StadiumOutlineIcon } from '@/components/onze-visuals'

function getInitials(name: string): string {
  const parts = name
    .replace(/\./g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'CI'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function MatchVsHeaderCard({
  match,
  homeClub,
  awayClub,
  homeFormation,
  awayFormation,
}: {
  match: FixtureItem
  homeClub: ClubProfile
  awayClub: ClubProfile
  homeFormation: string
  awayFormation: string
}) {
  const isLive = match.status === 'live'
  const isFinished = match.status === 'finished'
  const isScored = (isLive || isFinished) && match.homeScore !== null && match.awayScore !== null

  const statusToneClass = isLive
    ? 'is-live'
    : isFinished
      ? 'is-finished'
      : match.status === 'postponed'
        ? 'is-postponed'
        : match.status === 'suspended'
          ? 'is-suspended'
          : 'is-scheduled'

  const statusCopy = isLive
    ? `EN DIRECT - ${match.minuteOrTime}`
    : isFinished
      ? 'SCORE FINAL'
      : match.statusLabel.toUpperCase()

  return (
    <section className="vs-duel-header-wrap" aria-label="En-tête du duel tactique">
      <div className="vs-duel-comp-caption">
        <span>
          {match.competition.toUpperCase()} • JOURNÉE {match.matchday} • SAISON {match.season}
        </span>
        <span className={`vs-duel-status-chip ${statusToneClass}`}>
          <i aria-hidden="true" />
          {statusCopy}
        </span>
      </div>

      <article className="vs-duel-header-card">
        <svg className="vs-duel-glass-ribbons" viewBox="0 0 740 180" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="vs-tl-green" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0EA652" stopOpacity="0.88" />
              <stop offset="68%" stopColor="#0EA652" stopOpacity="0.46" />
              <stop offset="100%" stopColor="#0EA652" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="vs-br-orange" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#F27D16" stopOpacity="0.06" />
              <stop offset="55%" stopColor="#F27D16" stopOpacity="0.68" />
              <stop offset="100%" stopColor="#F27D16" stopOpacity="0.92" />
            </linearGradient>
            <linearGradient id="vs-br-green" x1="100%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#0EA652" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#0EA652" stopOpacity="0.88" />
            </linearGradient>
          </defs>
          <path d="M0 0 H112 C76 34 38 66 0 104 Z" fill="url(#vs-tl-green)" />
          <path d="M0 78 C34 48 76 22 124 0 H144 C94 28 46 64 0 112 Z" fill="rgba(255,255,255,0.58)" />
          <path d="M740 74 C694 114 636 150 564 180 H662 C704 156 728 130 740 112 Z" fill="url(#vs-br-orange)" />
          <path d="M740 120 C704 146 668 166 626 180 H740 Z" fill="url(#vs-br-green)" />
          <path d="M740 52 C682 102 612 146 530 180 H566 C642 146 704 106 740 72 Z" fill="rgba(255,255,255,0.56)" />
        </svg>

        <span className="vs-duel-top-badge" aria-hidden="true">
          VS
        </span>

        <div className="vs-duel-grid">
          <Link
            to="/clubs/$clubSlug"
            params={{ clubSlug: homeClub.slug }}
            className="vs-duel-side is-home"
          >
            <div className="vs-duel-club-copy">
              <strong>{match.homeName.toUpperCase()}</strong>
              <span className="vs-duel-formation-tag is-home">{homeFormation}</span>
            </div>
            <ClubCrestBadge club={homeClub} size={42} asecSubtitle="MIMOSAS" />
          </Link>

          <div className="vs-duel-center">
            {isScored ? (
              <>
                <div className="vs-duel-score tabular-nums">
                  {match.homeScore} – {match.awayScore}
                </div>
                <span className={`vs-duel-subtime${isLive ? ' is-live' : ''}`}>
                  {isLive ? match.minuteOrTime : 'Score final'}
                </span>
              </>
            ) : (
              <>
                <div className="vs-duel-score is-compact tabular-nums">
                  {match.status === 'scheduled' ? match.minuteOrTime : match.statusLabel}
                </div>
                <span className="vs-duel-subtime">
                  {match.status === 'scheduled' ? match.dateLabel : match.minuteOrTime}
                </span>
              </>
            )}
          </div>

          <Link
            to="/clubs/$clubSlug"
            params={{ clubSlug: awayClub.slug }}
            className="vs-duel-side is-away"
          >
            <ClubCrestBadge club={awayClub} size={42} asecSubtitle="MIMOSAS" />
            <div className="vs-duel-club-copy">
              <strong>{match.awayName.toUpperCase()}</strong>
              <span className="vs-duel-formation-tag is-away">{awayFormation}</span>
            </div>
          </Link>
        </div>
      </article>

      <div className="vs-duel-stadium-line">
        <StadiumOutlineIcon size={20} />
        <span>{match.venue}</span>
      </div>
    </section>
  )
}

export function CrystalDuelCard({
  player,
  club,
  side,
}: {
  player: MatchDuelPlayer
  club: ClubProfile
  side: 'home' | 'away'
}) {
  const uid = useId().replace(/:/g, '')
  const shellGradId = `crystal-shell-${side}-${uid}`
  const facetGradId = `crystal-facet-${side}-${uid}`
  const ribbonGradId = `crystal-ribbon-${side}-${uid}`
  const accentTop = side === 'home' ? '#0EA652' : '#17449B'
  const accentSecondary = side === 'home' ? '#F27D16' : '#38BDF8'

  const cardInner = (
    <article className={`crystal-fc-card is-${side}`}>
      {/* Layer 1: Faceted crystal glass frame & color ribbons surrounding the player */}
      <svg className="crystal-fc-svg" viewBox="0 0 210 288" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={shellGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={side === 'home' ? '#EEF9F2' : '#EDF3FE'} />
            <stop offset="50%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor={side === 'home' ? '#FFF3E6' : '#E3EEFD'} />
          </linearGradient>
          <linearGradient id={facetGradId} x1="12%" y1="0%" x2="88%" y2="100%">
            <stop offset="0%" stopColor={accentTop} stopOpacity="0.34" />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.72" />
            <stop offset="100%" stopColor={accentSecondary} stopOpacity="0.32" />
          </linearGradient>
          <linearGradient id={ribbonGradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={accentTop} stopOpacity="0.88" />
            <stop offset="55%" stopColor={accentSecondary} stopOpacity="0.82" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.35" />
          </linearGradient>
        </defs>

        {/* Outer faceted FC crystal shield */}
        <path
          d="M24 12 L105 3 L186 12 L203 34 L203 240 L166 272 L105 285 L44 272 L7 240 L7 34 Z"
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.96)"
          strokeWidth="2.4"
        />

        {/* Refractive crystal facets behind the player */}
        <polygon points="7,34 68,16 104,132 7,168" fill={`url(#${facetGradId})`} />
        <polygon points="203,34 142,16 112,138 203,172" fill={`url(#${facetGradId})`} />
        <polygon points="105,3 162,56 105,152 48,56" fill="rgba(255,255,255,0.58)" />

        {/* Dynamic emerald/orange or royal-blue wrapping glass ribbons around edges */}
        <path
          d="M7 132 C42 114, 72 140, 108 184 L7 224 Z"
          fill={`url(#${ribbonGradId})`}
          opacity="0.72"
        />
        <path
          d="M203 118 C166 138, 134 166, 98 208 L203 236 Z"
          fill={`url(#${ribbonGradId})`}
          opacity="0.76"
        />
        <polygon points="7,204 72,220 44,272 7,240" fill={accentTop} fillOpacity="0.22" />
        <polygon points="203,204 138,220 166,272 203,240" fill={accentSecondary} fillOpacity="0.22" />

        {/* Crisp glass bevel highlights */}
        <path
          d="M24 12 L105 3 L186 12 L203 34 L203 240 L166 272 L105 285 L44 272 L7 240 L7 34 Z"
          fill="none"
          stroke={accentTop}
          strokeOpacity="0.38"
          strokeWidth="1.2"
        />
        <polyline points="24,12 66,68 7,114" fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="1.2" />
        <polyline points="186,12 144,68 203,114" fill="none" stroke="rgba(255,255,255,0.92)" strokeWidth="1.2" />
      </svg>

      {/* Top micro crest badge */}
      <div className="crystal-fc-crest-pin" aria-hidden="true">
        <ClubCrestBadge club={club} size={16} asecSubtitle="MIMOSAS" />
      </div>

      {/* Layer 2: Foreground transparent player cutout floating IN FRONT of the crystal backdrop */}
      <div className="crystal-fc-portrait">
        {player.imageUrl ? (
          <img src={player.imageUrl} alt={player.name} referrerPolicy="no-referrer" />
        ) : (
          <div
            className="crystal-fc-monogram"
            style={{
              background: `linear-gradient(145deg, ${club.primaryColor}, ${club.secondaryColor})`,
            }}
          >
            <span>{getInitials(player.name)}</span>
          </div>
        )}
      </div>

      {/* Layer 3: Top-left rating, position, shirt number, flag & club mini-crest */}
      <div className="crystal-fc-meta">
        <span className="crystal-fc-rating tabular-nums">{player.rating}</span>
        <span className="crystal-fc-pos">{player.position}</span>
        <span className="crystal-fc-num tabular-nums">N°{player.shirtNumber}</span>
        <IvorianFlag width={15} height={10} />
        <div className="crystal-fc-club-mini">
          <ClubCrestBadge club={club} size={16} asecSubtitle="MIMOSAS" />
        </div>
      </div>

      {/* Layer 4: Front frosted glass nameplate & 6 compact FIFA/FC stats */}
      <div className="crystal-fc-bottom">
        <div className="crystal-fc-name">{player.name}</div>
        <div className="crystal-fc-club-sub">{player.clubName}</div>
        <div className="crystal-fc-stats tabular-nums">
          <span>
            <small>VIT</small>
            <b>{player.stats.vit}</b>
          </span>
          <span>
            <small>TIR</small>
            <b>{player.stats.tir}</b>
          </span>
          <span>
            <small>PAS</small>
            <b>{player.stats.pas}</b>
          </span>
          <span>
            <small>DRI</small>
            <b>{player.stats.dri}</b>
          </span>
          <span>
            <small>DÉF</small>
            <b>{player.stats.def}</b>
          </span>
          <span>
            <small>PHY</small>
            <b>{player.stats.phy}</b>
          </span>
        </div>
      </div>
    </article>
  )

  if (player.playerSlug) {
    return (
      <Link
        to="/joueurs/$playerSlug"
        params={{ playerSlug: player.playerSlug }}
        className="crystal-fc-link"
      >
        {cardInner}
      </Link>
    )
  }

  return cardInner
}

function PitchCrystalToken({
  player,
  club,
  side,
}: {
  player: MatchStarter
  club: ClubProfile
  side: 'home' | 'away'
}) {
  const tokenContent = (
    <div
      className={`pitch-player-token is-${side}`}
      title={`${player.fullName} • ${player.position} • N°${player.number} • Note ${player.rating}`}
    >
      <div className="pitch-token-crystal">
        <span className="pitch-token-num tabular-nums">{player.number}</span>
        <span className={`pitch-token-rating is-${side} tabular-nums`}>{player.rating}</span>
        <div className="pitch-token-avatar">
          {player.portraitUrl ? (
            <img src={player.portraitUrl} alt={player.shortName} referrerPolicy="no-referrer" />
          ) : (
            <span
              className="pitch-token-initials"
              style={{
                background:
                  side === 'home'
                    ? 'linear-gradient(145deg, rgba(14,166,82,0.16), rgba(242,125,22,0.22))'
                    : 'linear-gradient(145deg, rgba(20,61,141,0.16), rgba(56,189,248,0.2))',
                color: side === 'home' ? '#0C522B' : '#143D8D',
              }}
            >
              {getInitials(player.shortName)}
            </span>
          )}
        </div>
        <span className="pitch-token-pos">{player.position}</span>
      </div>
      <span className="pitch-token-name">{player.shortName}</span>
    </div>
  )

  if (player.playerSlug) {
    return (
      <Link
        to="/joueurs/$playerSlug"
        params={{ playerSlug: player.playerSlug }}
        className="pitch-player-anchor"
        style={{ left: `${player.x}%`, top: `${player.y}%` }}
        aria-label={`${player.fullName}, ${player.position}, numéro ${player.number}`}
      >
        {tokenContent}
      </Link>
    )
  }

  return (
    <div
      className="pitch-player-anchor"
      style={{ left: `${player.x}%`, top: `${player.y}%` }}
      aria-label={`${player.fullName}, ${player.position}, numéro ${player.number}`}
    >
      {tokenContent}
    </div>
  )
}

export function TacticalPitchVS({
  homeClub,
  awayClub,
  homeDisplayName,
  awayDisplayName,
  lineup,
}: {
  homeClub: ClubProfile
  awayClub: ClubProfile
  homeDisplayName?: string
  awayDisplayName?: string
  lineup: MatchLineupData
}) {
  const homeTitle = (homeDisplayName ?? homeClub.name).toUpperCase()
  const awayTitle = (awayDisplayName ?? awayClub.name).toUpperCase()

  return (
    <section className="tactical-pitch-section" aria-label="Terrain tactique en opposition">
      <div className="section-header-row" style={{ marginBottom: 10 }}>
        <div>
          <span className="section-kicker">DISPOSITIFS OPPOSÉS</span>
          <h2 className="section-title">TERRAIN TACTIQUE</h2>
        </div>
        <span className="tactical-formation-legend">
          {homeClub.shortName} {lineup.homeFormation} vs {awayClub.shortName} {lineup.awayFormation}
        </span>
      </div>

      <div className="tactical-pitch-frame">
        <div className="tactical-team-pill is-home">
          <span>
            {homeTitle} ({lineup.homeFormation})
          </span>
        </div>

        <div className="tactical-pitch-board">
          {/* Crisp SVG football pitch markings */}
          <svg
            className="tactical-pitch-lines"
            viewBox="0 0 400 620"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {/* Outer boundary */}
            <rect x="14" y="14" width="372" height="592" rx="8" fill="none" stroke="rgba(255,255,255,0.52)" strokeWidth="2" />
            {/* Halfway line & center circle */}
            <line x1="14" y1="310" x2="386" y2="310" stroke="rgba(255,255,255,0.5)" strokeWidth="2" />
            <circle cx="200" cy="310" r="46" fill="none" stroke="rgba(255,255,255,0.48)" strokeWidth="2" />
            <circle cx="200" cy="310" r="4" fill="rgba(255,255,255,0.75)" />
            {/* Top penalty & 6-yard box */}
            <rect x="96" y="14" width="208" height="82" fill="none" stroke="rgba(255,255,255,0.46)" strokeWidth="1.8" />
            <rect x="146" y="14" width="108" height="32" fill="none" stroke="rgba(255,255,255,0.42)" strokeWidth="1.6" />
            <path d="M162 96 A44 36 0 0 0 238 96" fill="none" stroke="rgba(255,255,255,0.42)" strokeWidth="1.6" />
            {/* Bottom penalty & 6-yard box */}
            <rect x="96" y="524" width="208" height="82" fill="none" stroke="rgba(255,255,255,0.46)" strokeWidth="1.8" />
            <rect x="146" y="574" width="108" height="32" fill="none" stroke="rgba(255,255,255,0.42)" strokeWidth="1.6" />
            <path d="M162 524 A44 36 0 0 1 238 524" fill="none" stroke="rgba(255,255,255,0.42)" strokeWidth="1.6" />
            {/* Corner arcs */}
            <path d="M14 26 A12 12 0 0 0 26 14" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
            <path d="M374 14 A12 12 0 0 0 386 26" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
            <path d="M14 594 A12 12 0 0 1 26 606" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
            <path d="M374 606 A12 12 0 0 1 386 594" fill="none" stroke="rgba(255,255,255,0.4)" strokeWidth="1.5" />
          </svg>

          {lineup.homeStarters.map((player) => (
            <PitchCrystalToken key={player.id} player={player} club={homeClub} side="home" />
          ))}

          {lineup.awayStarters.map((player) => (
            <PitchCrystalToken key={player.id} player={player} club={awayClub} side="away" />
          ))}
        </div>

        <div className="tactical-team-pill is-away">
          <span>
            {awayTitle} ({lineup.awayFormation})
          </span>
        </div>
      </div>
    </section>
  )
}

export function BenchTwoColumns({
  homeClub,
  awayClub,
  homeDisplayName,
  awayDisplayName,
  lineup,
}: {
  homeClub: ClubProfile
  awayClub: ClubProfile
  homeDisplayName?: string
  awayDisplayName?: string
  lineup: MatchLineupData
}) {
  return (
    <section className="section-card bench-glass-section" aria-label="Remplaçants et banc de touche">
      <div className="section-header-row" style={{ marginBottom: 12 }}>
        <div>
          <span className="section-kicker">BANC DE TOUCHE</span>
          <h2 className="section-title">REMPLAÇANTS &amp; BANC</h2>
        </div>
        <span className="bench-summary-count">
          {lineup.homeBench.length} vs {lineup.awayBench.length} joueurs
        </span>
      </div>

      <div className="bench-2col-grid">
        {/* Home bench column */}
        <div className="bench-team-col is-home">
          <div className="bench-col-head">
            <ClubCrestBadge club={homeClub} size={24} asecSubtitle="MIMOSAS" />
            <div>
              <strong>{homeDisplayName ?? homeClub.name}</strong>
              <small>Entr. {lineup.homeCoach}</small>
            </div>
          </div>

          <div className="bench-player-list">
            {lineup.homeBench.map((sub) => (
              <div key={`h-${sub.number}-${sub.name}`} className="bench-player-row">
                <span className="bench-num-badge is-home tabular-nums">N°{sub.number}</span>
                <span className="bench-player-name">{sub.name}</span>
                <span className="bench-pos-tag">{sub.position}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Away bench column */}
        <div className="bench-team-col is-away">
          <div className="bench-col-head">
            <ClubCrestBadge club={awayClub} size={24} asecSubtitle="MIMOSAS" />
            <div>
              <strong>{awayDisplayName ?? awayClub.name}</strong>
              <small>Entr. {lineup.awayCoach}</small>
            </div>
          </div>

          <div className="bench-player-list">
            {lineup.awayBench.map((sub) => (
              <div key={`a-${sub.number}-${sub.name}`} className="bench-player-row">
                <span className="bench-num-badge is-away tabular-nums">N°{sub.number}</span>
                <span className="bench-player-name">{sub.name}</span>
                <span className="bench-pos-tag">{sub.position}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
