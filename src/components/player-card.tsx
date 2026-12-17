import { memo, useId } from 'react'
import type { CardFamily, ClubProfile, PaletteMode } from '@/lib/onze-data'
import { ClubCrestBadge, IvorianFlag } from '@/components/onze-visuals'

export interface OnzePlayerCardProps {
  family: CardFamily
  rating: number | null
  position: string
  playerName: string
  imageUrl: string
  club: Pick<ClubProfile, 'name' | 'shortName' | 'primaryColor' | 'secondaryColor' | 'kitPrimary' | 'kitSecondary'>
  shirtNumber?: number
  stats?: { vit: number; tir: number; pas: number; dri: number; def: number; phy: number }
  attributeItems?: Array<{ code: string; value: number | null }>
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

const CARD_FAMILY_BADGES: Record<CardFamily, string> = {
  base: 'BASE',
  totw: 'TOTW',
  potm: 'JDM',
  revelation: 'RÉV.',
  special: 'SPÉCIALE',
}

const CARD_SHELL_PATHS: Record<CardFamily, string> = {
  base: 'M24 12 L105 3 L186 12 L203 34 L203 240 L166 272 L105 285 L44 272 L7 240 L7 34 Z',
  totw: 'M28 7 L182 7 L202 25 L194 70 L207 95 L198 236 L166 265 L105 283 L44 265 L12 236 L3 95 L16 70 L8 25 Z',
  potm: 'M33 5 L177 5 L199 22 L199 254 L174 275 L105 285 L36 275 L11 254 L11 22 Z',
  revelation: 'M53 5 L157 5 L186 32 L184 94 L197 236 L162 265 L105 283 L48 265 L13 236 L26 94 L24 32 Z',
  special: 'M105 3 L177 14 L203 38 L194 110 L205 230 L169 263 L105 285 L41 263 L5 230 L16 110 L7 38 L33 14 Z',
}

function getCrystalPalette(
  family: CardFamily,
  paletteMode: PaletteMode,
  club: OnzePlayerCardProps['club'],
) {
  if (paletteMode === 'club') {
    return {
      shellStart: '#EEF9F2',
      shellEnd: '#FFF3E6',
      accentTop: club.primaryColor,
      accentSecondary: club.secondaryColor,
    }
  }

  if (paletteMode === 'kit') {
    return {
      shellStart: '#EEF9F2',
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
        shellStart: '#EEF9F2',
        shellEnd: '#FFF3E6',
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
  attributeItems,
  paletteMode = 'onze',
  hideStats = true,
  onClick,
}: OnzePlayerCardProps) {
  const uid = useId().replace(/:/g, '')
  const shellGradId = `onze-crystal-shell-${family}-${uid}`
  const facetGradId = `onze-crystal-facet-${family}-${uid}`
  const ribbonGradId = `onze-crystal-ribbon-${family}-${uid}`
  const shellPath = CARD_SHELL_PATHS[family]
  const { shellStart, shellEnd, accentTop, accentSecondary } = getCrystalPalette(family, paletteMode, club)

  return (
    <article
      className={`crystal-fc-card crystal-fc-card--${family} crystal-showcase-card w-full max-w-full min-w-0 box-border`}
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
            <stop offset="0%" stopColor={accentTop} stopOpacity="0.08" />
            <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.08" />
            <stop offset="100%" stopColor={accentSecondary} stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={ribbonGradId} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={accentTop} stopOpacity="0.08" />
            <stop offset="55%" stopColor={accentSecondary} stopOpacity="0.08" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.08" />
          </linearGradient>
        </defs>

        {/* Outer faceted FC crystal shield */}
        <path
          d={shellPath}
          fill={`url(#${shellGradId})`}
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="2.4"
        />

        {family === 'potm' ? (
          <g>
            <polygon points="105,8 166,32 151,132 105,165 59,132 44,32" fill={`url(#${facetGradId})`} opacity="0.52" />
            <polyline points="44,32 105,8 166,32 151,132 105,165 59,132 44,32" fill="none" stroke="rgba(255,255,255,0.78)" strokeWidth="1.2" />
            <path d="M29 50 L57 74 L49 222 M181 50 L153 74 L161 222" fill="none" stroke={accentSecondary} strokeOpacity="0.03" strokeWidth="2" />
          </g>
        ) : family === 'revelation' ? (
          <g opacity="0.08">
            <polygon points="105,16 130,86 105,146 80,86" fill={`url(#${facetGradId})`} />
            <polygon points="30,70 90,95 105,146 57,130" fill={`url(#${facetGradId})`} />
            <polygon points="180,70 120,95 105,146 153,130" fill={`url(#${facetGradId})`} />
            <polygon points="57,205 92,145 105,169 92,224" fill={accentTop} fillOpacity="0.03" />
            <polygon points="153,205 118,145 105,169 118,224" fill={accentSecondary} fillOpacity="0.03" />
          </g>
        ) : (
          <g>
            <polygon points="7,34 68,16 104,132 7,168" fill={`url(#${facetGradId})`} />
            <polygon points="203,34 142,16 112,138 203,172" fill={`url(#${facetGradId})`} />
            <polygon points="105,3 162,56 105,152 48,56" fill="rgba(255,255,255,0.08)" />
          </g>
        )}

        {family !== 'potm' && family !== 'revelation' && (
          <g>
            <path d="M7 132 C42 114, 72 140, 108 184 L7 224 Z" fill={`url(#${ribbonGradId})`} opacity="0.72" />
            <path d="M203 118 C166 138, 134 166, 98 208 L203 236 Z" fill={`url(#${ribbonGradId})`} opacity="0.76" />
            <polygon points="7,204 72,220 44,272 7,240" fill={accentTop} fillOpacity="0.03" />
            <polygon points="203,204 138,220 166,272 203,240" fill={accentSecondary} fillOpacity="0.03" />
          </g>
        )}

        {/* Crisp glass bevel highlights */}
        <path
          d={shellPath}
          fill="none"
          stroke={accentTop}
          strokeOpacity="0.01"
          strokeWidth="1.2"
        />
        <polyline points="24,12 66,68 7,114" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
        <polyline points="186,12 144,68 203,114" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.2" />
      </svg>

      {/* Top micro crest badge */}
      <div className="crystal-fc-crest-pin" aria-hidden="true">
        <ClubCrestBadge club={club} size={16} asecSubtitle="MIMOSAS" />
      </div>
      <span className="crystal-fc-family-badge" title={CARD_FAMILY_LABELS[family]}>
        <span aria-hidden="true">{CARD_FAMILY_BADGES[family]}</span>
        <span className="sr-only">{CARD_FAMILY_LABELS[family]}</span>
      </span>

      {/* Layer 2: Foreground transparent player cutout floating IN FRONT of the crystal backdrop */}
      <div className="crystal-fc-portrait">
        <img src={imageUrl} alt={`${playerName} — ${club.name}`} referrerPolicy="no-referrer" loading="lazy" decoding="async" />
      </div>

      {/* Layer 3: Rating, shirt number, flag & club mini-crest */}
      <div className="crystal-fc-meta">
        <span className="crystal-fc-rating tabular-nums">{rating !== null ? rating : '—'}</span>
        {shirtNumber !== undefined && (
          <span className="crystal-fc-num tabular-nums">N°{shirtNumber}</span>
        )}
        <IvorianFlag width={15} height={10} />
        <div className="crystal-fc-club-mini">
          <ClubCrestBadge club={club} size={16} asecSubtitle="MIMOSAS" />
        </div>
      </div>

      {/* Layer 4: Player position and nameplate */}
      <div className="crystal-fc-bottom">
        <div className="crystal-fc-position">{position}</div>
        <div className="crystal-fc-name">{playerName}</div>
        <div className="crystal-fc-club-sub">{club.name}</div>
        {!hideStats && (attributeItems?.length === 6 || stats) && (
          <div className="crystal-fc-stats tabular-nums">
            {(attributeItems && attributeItems.length === 6
              ? attributeItems
              : [
                  { code: 'VIT', value: stats!.vit },
                  { code: 'TIR', value: stats!.tir },
                  { code: 'PAS', value: stats!.pas },
                  { code: 'DRI', value: stats!.dri },
                  { code: 'DÉF', value: stats!.def },
                  { code: 'PHY', value: stats!.phy },
                ]
            ).map((item) => (
              <span key={item.code}>
                <small>{item.code}</small>
                <b>{item.value !== null ? item.value : '—'}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}

export const OnzePlayerCard = memo(OnzePlayerCardView)
