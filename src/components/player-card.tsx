import { memo, useId } from 'react'
import type { CardFamily, ClubProfile, PaletteMode } from '@/lib/onze-data'
import { ClubCrestBadge, IvorianFlag } from '@/components/onze-visuals'

export interface OnzePlayerCardProps {
  family: CardFamily
  rating: number
  position: string
  playerName: string
  imageUrl: string
  club: Pick<ClubProfile, 'name' | 'shortName' | 'primaryColor' | 'secondaryColor' | 'kitPrimary' | 'kitSecondary'>
  shirtNumber?: number
  stats?: { vit: number; tir: number; pas: number; dri: number; def: number; phy: number }
  paletteMode?: PaletteMode
  hideStats?: boolean
  onClick?: () => void
}

export const CARD_FAMILY_LABELS: Record<CardFamily, string> = {
  base: 'BASE',
  totw: 'ÉQUIPE DE LA SEMAINE',
  potm: 'JOUEUR DU MOIS',
  revelation: 'RÉVÉLATION',
  special: 'PERFORMANCE SPÉCIALE',
}

function getCrystalPalette(
  family: CardFamily,
  paletteMode: PaletteMode,
  club: OnzePlayerCardProps['club'],
) {
  if (paletteMode === 'club') {
    return {
      shellStart: '#EDF3FE',
      shellEnd: '#E3EEFD',
      accentTop: club.primaryColor,
      accentSecondary: club.secondaryColor,
    }
  }

  if (paletteMode === 'kit') {
    return {
      shellStart: '#EEF6F1',
      shellEnd: '#FFF3E6',
      accentTop: club.kitPrimary,
      accentSecondary: club.kitSecondary,
    }
  }

  switch (family) {
    case 'totw':
      return {
        shellStart: '#ECF8F1',
        shellEnd: '#FBF4DF',
        accentTop: '#0EA652',
        accentSecondary: '#D4A017',
      }
    case 'potm':
      return {
        shellStart: '#FDF8EA',
        shellEnd: '#ECF8F1',
        accentTop: '#D4A017',
        accentSecondary: '#0EA652',
      }
    case 'revelation':
      return {
        shellStart: '#FFF4E8',
        shellEnd: '#ECF8F1',
        accentTop: '#F27D16',
        accentSecondary: '#0EA652',
      }
    case 'special':
      return {
        shellStart: '#EDF3FE',
        shellEnd: '#E3EEFD',
        accentTop: '#17449B',
        accentSecondary: '#38BDF8',
      }
    case 'base':
    default:
      return {
        shellStart: '#EEF9F2',
        shellEnd: '#FFF3E6',
        accentTop: '#0EA652',
        accentSecondary: '#F27D16',
      }
  }
}

function OnzePlayerCardView({
  family,
  rating,
  position,
  playerName,
  imageUrl,
  club,
  shirtNumber,
  stats,
  paletteMode = 'onze',
  onClick,
}: OnzePlayerCardProps) {
  const uid = useId().replace(/:/g, '')
  const shellGradId = `onze-crystal-shell-${family}-${uid}`
  const facetGradId = `onze-crystal-facet-${family}-${uid}`
  const ribbonGradId = `onze-crystal-ribbon-${family}-${uid}`
  const { shellStart, shellEnd, accentTop, accentSecondary } = getCrystalPalette(family, paletteMode, club)

  return (
    <article
      className="crystal-fc-card crystal-showcase-card w-full max-w-full min-w-0 box-border"
      onClick={onClick}
    >
      {/* Layer 1: Faceted crystal glass frame & color ribbons surrounding the player */}
      <svg className="crystal-fc-svg" viewBox="0 0 210 288" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={shellGradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={shellStart} />
            <stop offset="50%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor={shellEnd} />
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

        {/* Dynamic wrapping glass ribbons around edges */}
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
        <img src={imageUrl} alt={`${playerName} — ${club.name}`} referrerPolicy="no-referrer" loading="lazy" decoding="async" />
      </div>

      {/* Layer 3: Top-left rating, position, shirt number, flag & club mini-crest */}
      <div className="crystal-fc-meta">
        <span className="crystal-fc-rating tabular-nums">{rating}</span>
        <span className="crystal-fc-pos">{position}</span>
        {shirtNumber !== undefined && (
          <span className="crystal-fc-num tabular-nums">N°{shirtNumber}</span>
        )}
        <IvorianFlag width={15} height={10} />
        <div className="crystal-fc-club-mini">
          <ClubCrestBadge club={club} size={16} asecSubtitle="MIMOSAS" />
        </div>
      </div>

      {/* Layer 4: Front frosted glass nameplate & 6 compact FIFA/FC stats */}
      <div className="crystal-fc-bottom">
        <div className="crystal-fc-name">{playerName}</div>
        <div className="crystal-fc-club-sub">{club.name}</div>
        {stats && (
          <div className="crystal-fc-stats tabular-nums">
            <span>
              <small>VIT</small>
              <b>{stats.vit}</b>
            </span>
            <span>
              <small>TIR</small>
              <b>{stats.tir}</b>
            </span>
            <span>
              <small>PAS</small>
              <b>{stats.pas}</b>
            </span>
            <span>
              <small>DRI</small>
              <b>{stats.dri}</b>
            </span>
            <span>
              <small>DÉF</small>
              <b>{stats.def}</b>
            </span>
            <span>
              <small>PHY</small>
              <b>{stats.phy}</b>
            </span>
          </div>
        )}
      </div>
    </article>
  )
}

export const OnzePlayerCard = memo(OnzePlayerCardView)
