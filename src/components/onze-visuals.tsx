import { useEffect, useState } from 'react'
import type { ClubProfile } from '@/lib/onze-data'
import { usePublishedOverlay } from '@/lib/published-context'

export function OnzeLogoLockup({ large = false }: { large?: boolean }) {
  return (
    <span className="onze-logo-lockup">
      <span className={`onze-emblem-crop${large ? ' is-lg' : ''}`} aria-hidden="true">
        <img src="/onze-ci-logo-reference.png" alt="" />
      </span>
      <span className="onze-wordmark">
        ONZE <em>CI</em>
      </span>
    </span>
  )
}

export function IvorianFlag({ width = 18, height = 12 }: { width?: number; height?: number }) {
  return (
    <svg width={width} height={height} viewBox="0 0 18 12" aria-label="Côte d’Ivoire" style={{ borderRadius: 2, flexShrink: 0, boxShadow: '0 0 0 1px rgba(0,0,0,0.08)' }}>
      <rect width="6" height="12" x="0" y="0" fill="#F57C00" />
      <rect width="6" height="12" x="6" y="0" fill="#FFFFFF" />
      <rect width="6" height="12" x="12" y="0" fill="#00A651" />
    </svg>
  )
}

export function StadiumOutlineIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={Math.round(size * 0.78)} viewBox="0 0 28 22" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <line x1="8" y1="6.2" x2="8" y2="2.5" stroke="#141715" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M8 2.6L11 3.4L8 4.4Z" fill="#141715" />
      <line x1="14" y1="5.4" x2="14" y2="1.6" stroke="#141715" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M14 1.7L17 2.5L14 3.5Z" fill="#141715" />
      <line x1="20" y1="6.2" x2="20" y2="2.5" stroke="#141715" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M20 2.6L23 3.4L20 4.4Z" fill="#141715" />
      <ellipse cx="14" cy="10.2" rx="11.5" ry="4.4" stroke="#141715" strokeWidth="1.35" />
      <ellipse cx="14" cy="10.2" rx="7.2" ry="2.2" stroke="#141715" strokeWidth="1.15" />
      <path d="M2.5 10.2V15.4C2.5 17.9 7.65 19.9 14 19.9C20.35 19.9 25.5 17.9 25.5 15.4V10.2" stroke="#141715" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M5.6 13.8V17.4M9.4 14.8V18.7M14 15.2V19.6M18.6 14.8V18.7M22.4 13.8V17.4" stroke="#141715" strokeWidth="1.15" strokeLinecap="round" />
    </svg>
  )
}

export function GoldTrophyIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M8 5H20V11.5C20 15.1 17.3 18 14 18C10.7 18 8 15.1 8 11.5V5Z" fill="#E8B931" stroke="#171917" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M8 7H4.5C4.5 11.2 6.2 13.4 8.3 13.8" stroke="#171917" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M20 7H23.5C23.5 11.2 21.8 13.4 19.7 13.8" stroke="#171917" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M14 18V22" stroke="#171917" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9.5 23.5H18.5L17.5 21.5H10.5L9.5 23.5Z" fill="#E8B931" stroke="#171917" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  )
}

export function ClubCrestBadge({
  club,
  size = 44,
  asecSubtitle = 'MIMOSAS',
  logoUrl,
}: {
  club: Pick<ClubProfile, 'shortName' | 'primaryColor' | 'secondaryColor' | 'name'> & { slug?: string }
  size?: number
  asecSubtitle?: 'MIMOSAS' | 'MIMOSAE'
  logoUrl?: string | null
}) {
  const { getClubLogoUrl, getClubOverlay } = usePublishedOverlay()
  const [imgFailed, setImgFailed] = useState(false)
  const resolvedLogoUrl = logoUrl ?? getClubLogoUrl(club.slug)
  const clubOverlay = getClubOverlay(club.slug)
  const height = Math.round(size * 1.14)
  const upperShort = (clubOverlay?.shortName ?? club.shortName).toUpperCase()
  const resolvedPrimary = clubOverlay?.primaryColor ?? club.primaryColor
  const resolvedSecondary = clubOverlay?.secondaryColor ?? club.secondaryColor

  useEffect(() => {
    setImgFailed(false)
  }, [resolvedLogoUrl])

  if (resolvedLogoUrl && !imgFailed) {
    return (
      <span
        className="crest-badge"
        title={clubOverlay?.name ?? club.name}
        aria-hidden="true"
        style={{ width: size, height, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <img
          src={resolvedLogoUrl}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
          style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
        />
      </span>
    )
  }

  if (upperShort === 'ASEC') {
    return (
      <span className="crest-badge" title={club.name} aria-hidden="true">
        <svg width={size} height={height} viewBox="0 0 48 54" fill="none">
          <path
            d="M4 5.5C4 4.1 5.1 3 6.5 3H41.5C42.9 3 44 4.1 44 5.5V24.5C44 37.8 34.8 46.8 24 51.2C13.2 46.8 4 37.8 4 24.5V5.5Z"
            fill="#F4C427"
            stroke="#171917"
            strokeWidth="2.4"
          />
          <path
            d="M7 6H41V16.8H7V6Z"
            fill="#171917"
          />
          <text x="24" y="12.2" textAnchor="middle" fill="#F4C427" fontFamily="Montserrat, sans-serif" fontWeight="800" fontSize="7.4" letterSpacing="0.5">
            ASEC
          </text>
          <text x="24" y="16" textAnchor="middle" fill="#F4C427" fontFamily="Montserrat, sans-serif" fontWeight="700" fontSize="4.7" letterSpacing="0.6">
            {asecSubtitle}
          </text>
          <path
            d="M7.5 18.2H40.5V24.5C40.5 35.6 32.8 43.4 24 47.2C15.2 43.4 7.5 35.6 7.5 24.5V18.2Z"
            fill="none"
            stroke="#171917"
            strokeWidth="1.2"
          />
          {/* Botanical mimosa stem & fronds */}
          <path d="M24 42.5V21.2" stroke="#171917" strokeWidth="2" strokeLinecap="round" />
          <path d="M24 38.5L15.5 33.5M24 34L14 28M24 29.5L15.5 23.5M24 25L18.5 20.5" stroke="#171917" strokeWidth="1.7" strokeLinecap="round" />
          <path d="M24 38.5L32.5 33.5M24 34L34 28M24 29.5L32.5 23.5M24 25L29.5 20.5" stroke="#171917" strokeWidth="1.7" strokeLinecap="round" />
          <circle cx="13.5" cy="27.5" r="1.3" fill="#171917" />
          <circle cx="34.5" cy="27.5" r="1.3" fill="#171917" />
          <circle cx="15" cy="33.2" r="1.2" fill="#171917" />
          <circle cx="33" cy="33.2" r="1.2" fill="#171917" />
          <circle cx="15" cy="23.2" r="1.2" fill="#171917" />
          <circle cx="33" cy="23.2" r="1.2" fill="#171917" />
          <circle cx="24" cy="20.4" r="1.5" fill="#171917" />
        </svg>
      </span>
    )
  }

  if (upperShort === 'AFAD') {
    return (
      <span className="crest-badge" title={club.name} aria-hidden="true">
        <svg width={size} height={height} viewBox="0 0 48 54" fill="none">
          <path
            d="M24 2.8L43.5 8.5V24.8C43.5 37.8 34.6 46.8 24 51.2C13.4 46.8 4.5 37.8 4.5 24.8V8.5L24 2.8Z"
            fill="#143D8D"
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />
          <path
            d="M24 5.2L41 10.2V24.6C41 36.2 33.2 44.2 24 48.2C14.8 44.2 7 36.2 7 24.6V10.2L24 5.2Z"
            fill="#17449B"
            stroke="#8FB2EC"
            strokeWidth="1"
          />
          <text x="24" y="16.5" textAnchor="middle" fill="#FFFFFF" fontFamily="Montserrat, sans-serif" fontWeight="800" fontSize="9.2" letterSpacing="0.4">
            AFAD
          </text>
          <circle cx="24" cy="30.8" r="10.4" fill="#FFFFFF" />
          <path
            d="M24 23.2C26.2 23.2 27.8 24.7 27.8 26.8C27.8 28.4 26.9 29.7 25.6 30.3L27.4 33.8L25.4 34.4L26.2 37.8H21.8L22.6 34.4L20.6 33.8L22.4 30.3C21.1 29.7 20.2 28.4 20.2 26.8C20.2 24.7 21.8 23.2 24 23.2Z"
            fill="#143D8D"
          />
          <circle cx="24" cy="30.8" r="10.4" fill="none" stroke="#143D8D" strokeWidth="1" />
        </svg>
      </span>
    )
  }

  const isLightPrimary = resolvedPrimary.toUpperCase() === '#EAB308' || resolvedPrimary.toUpperCase() === '#F1C40F'
  const textColor = isLightPrimary ? '#141715' : '#FFFFFF'
  const fontSize = club.shortName.length > 5 ? 8.5 : club.shortName.length > 4 ? 10 : 12

  return (
    <span className="crest-badge" title={clubOverlay?.name ?? club.name} aria-hidden="true">
      <svg width={size} height={height} viewBox="0 0 44 50" fill="none">
        <path
          d="M22 2L40 7.5V23.5C40 35.5 31.8 43.8 22 48C12.2 43.8 4 35.5 4 23.5V7.5L22 2Z"
          fill={resolvedPrimary}
          stroke={resolvedSecondary}
          strokeWidth="2.4"
        />
        <path
          d="M22 5.5L36.5 10V23C36.5 33 29.8 40 22 43.8C14.2 40 7.5 33 7.5 23V10L22 5.5Z"
          fill="none"
          stroke={textColor}
          strokeOpacity="0.32"
          strokeWidth="1"
        />
        <polygon points="22,8.5 23.2,11.5 26.2,11.5 23.8,13.3 24.7,16.2 22,14.5 19.3,16.2 20.2,13.3 17.8,11.5 20.8,11.5" fill={textColor} fillOpacity="0.9" />
        <text
          x="22"
          y="30"
          textAnchor="middle"
          fill={textColor}
          fontFamily="Montserrat, sans-serif"
          fontWeight="800"
          fontSize={fontSize}
          letterSpacing="-0.4"
        >
          {club.shortName.slice(0, 6)}
        </text>
      </svg>
    </span>
  )
}

export function NoteRing({ score, size = 96 }: { score: number; size?: number }) {
  const radius = 42
  const circumference = 2 * Math.PI * radius
  const progress = Math.max(0, Math.min(100, score))
  const offset = circumference - (progress / 100) * circumference

  return (
    <div className="note-ring-wrap">
      <span className="note-ring-label">NOTE ONZE CI</span>
      <div className="note-ring-circle" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id="onze-note-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00A651" />
              <stop offset="65%" stopColor="#84B82B" />
              <stop offset="100%" stopColor="#F57C00" />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r={radius} fill="none" stroke="rgba(20,23,21,0.08)" strokeWidth="6" />
          <circle
            cx="50"
            cy="50"
            r={radius}
            fill="none"
            stroke="url(#onze-note-grad)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>
        <strong className="tabular-nums">{score}</strong>
      </div>
    </div>
  )
}

export interface RadarAttributePoint {
  key: string
  code: string
  label?: string
  value: number | null
}

export function RadarHexChart({
  radar,
  attributes,
  attributeSet = 'outfield',
}: {
  radar?: { vit: number; tir: number; pas: number; dri: number; def: number; phy: number } | null
  attributes?: readonly RadarAttributePoint[] | null
  attributeSet?: 'outfield' | 'goalkeeper'
}) {
  const cx = 130
  const cy = 115
  const maxR = 72
  const angles = [-90, -30, 30, 90, 150, 210]

  const resolvedPoints: Array<{ code: string; val: number | null; angle: number }> =
    attributes && attributes.length === 6
      ? attributes.map((a, idx) => ({ code: a.code, val: a.value, angle: angles[idx] }))
      : radar
        ? [
            { code: 'VIT', val: radar.vit, angle: -90 },
            { code: 'TIR', val: radar.tir, angle: -30 },
            { code: 'PAS', val: radar.pas, angle: 30 },
            { code: 'DRI', val: radar.dri, angle: 90 },
            { code: 'DÉF', val: radar.def, angle: 150 },
            { code: 'PHY', val: radar.phy, angle: 210 },
          ]
        : attributeSet === 'goalkeeper'
          ? [
              { code: 'PLO', val: null, angle: -90 },
              { code: 'JPD', val: null, angle: -30 },
              { code: 'REF', val: null, angle: 30 },
              { code: 'PLA', val: null, angle: 90 },
              { code: 'PRB', val: null, angle: 150 },
              { code: 'PHY', val: null, angle: 210 },
            ]
          : [
              { code: 'VIT', val: null, angle: -90 },
              { code: 'TIR', val: null, angle: -30 },
              { code: 'PAS', val: null, angle: 30 },
              { code: 'DRI', val: null, angle: 90 },
              { code: 'DÉF', val: null, angle: 150 },
              { code: 'PHY', val: null, angle: 210 },
            ]

  const hasAllValues = resolvedPoints.every((a) => typeof a.val === 'number')

  const pointAt = (angleDeg: number, ratio: number) => {
    const rad = (angleDeg * Math.PI) / 180
    return [cx + Math.cos(rad) * maxR * ratio, cy + Math.sin(rad) * maxR * ratio]
  }

  const ringLevels = [0.25, 0.5, 0.75, 1]
  const dataPoints = hasAllValues
    ? resolvedPoints
        .map((a) => pointAt(a.angle, (a.val as number) / 100))
        .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
        .join(' ')
    : ''

  return (
    <svg
      viewBox="0 0 260 232"
      style={{ width: '100%', maxWidth: 260, display: 'block', margin: '0 auto' }}
      role="img"
      aria-label={
        attributeSet === 'goalkeeper'
          ? 'Radar des six attributs gardien (Plongeon, Jeu au pied, Réflexes, Placement, Prise de balle, Physique)'
          : 'Radar des six attributs joueur de champ (Vitesse, Tir, Passes, Dribble, Défense, Physique)'
      }
    >
      {ringLevels.map((lvl) => {
        const pts = resolvedPoints
          .map((a) => pointAt(a.angle, lvl))
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(' ')
        return <polygon key={lvl} points={pts} fill="none" stroke="rgba(20,23,21,0.1)" strokeWidth="1" />
      })}
      {resolvedPoints.map((a) => {
        const [x, y] = pointAt(a.angle, 1)
        return <line key={a.code} x1={cx} y1={cy} x2={x} y2={y} stroke="rgba(20,23,21,0.1)" strokeWidth="1" />
      })}
      {hasAllValues ? (
        <polygon
          points={dataPoints}
          fill="rgba(14, 166, 82, 0.18)"
          stroke="#0EA652"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      ) : (
        <text x={cx} y={cy + 3} textAnchor="middle" fill="#64748B" fontSize="9.5" fontWeight="700">
          Attributs indisponibles
        </text>
      )}
      {resolvedPoints.map((a) => {
        const [lx, ly] = pointAt(a.angle, 1.24)
        const [dx, dy] = typeof a.val === 'number' ? pointAt(a.angle, a.val / 100) : [cx, cy]
        return (
          <g key={a.code}>
            {typeof a.val === 'number' && (
              <circle cx={dx} cy={dy} r="3.2" fill="#0EA652" stroke="#FFFFFF" strokeWidth="1.2" />
            )}
            <text x={lx} y={ly - 4} textAnchor="middle" fill="#5C645E" fontSize="9" fontWeight="700">
              {a.code}
            </text>
            <text x={lx} y={ly + 8} textAnchor="middle" fill={typeof a.val === 'number' ? '#141715' : '#64748B'} fontSize="11" fontWeight="800" fontFamily="Montserrat, sans-serif">
              {typeof a.val === 'number' ? a.val : '—'}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function MiniBars({ color = '#00A651' }: { color?: string }) {
  const heights = [42, 58, 48, 72, 66, 88, 96]
  return (
    <svg width="46" height="22" viewBox="0 0 46 22" aria-hidden="true">
      {heights.map((h, idx) => (
        <rect
          key={idx}
          x={idx * 6.5}
          y={22 - (h / 100) * 20}
          width="4"
          height={(h / 100) * 20}
          rx="1.5"
          fill={color}
          opacity={0.45 + idx * 0.08}
        />
      ))}
    </svg>
  )
}

export function MiniSparkline({ color = '#F57C00' }: { color?: string }) {
  return (
    <svg width="48" height="22" viewBox="0 0 48 22" fill="none" aria-hidden="true">
      <path d="M2 16 L11 11 L19 14 L29 6 L37 9 L46 3" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function MiniRingProgress({ ratio }: { ratio: number }) {
  const r = 13
  const c = 2 * Math.PI * r
  const offset = c - ratio * c
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="17" cy="17" r={r} fill="none" stroke="rgba(20,23,21,0.1)" strokeWidth="4" />
      <circle
        cx="17"
        cy="17"
        r={r}
        fill="none"
        stroke="#00A651"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={offset}
        transform="rotate(-90 17 17)"
      />
    </svg>
  )
}
