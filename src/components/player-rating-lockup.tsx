import { useState } from 'react'
import { getRatingToneColors } from '@/lib/player-rating'

export interface PlayerPortraitWithRatingProps {
  name: string
  firstName?: string
  lastName?: string
  portraitUrl: string | null
  overall: number | null
  evaluationStatus?: 'unavailable' | 'calculated' | 'manual_validated'
  clubPrimaryColor?: string
  size?: 'hero' | 'podium' | 'row' | 'compact'
  /** Masque la note si elle est déjà affichée dans une zone adjacente afin d'éviter la répétition. */
  hideRating?: boolean
}

const SIZE_DIMENSIONS = {
  hero: { portraitW: 164, portraitH: 184, scoreSize: 'clamp(42px, 5vw, 56px)' },
  podium: { portraitW: 112, portraitH: 124, scoreSize: '36px' },
  row: { portraitW: 54, portraitH: 54, scoreSize: '21px' },
  compact: { portraitW: 44, portraitH: 44, scoreSize: '18px' },
} as const

export function PlayerPortraitWithRating({
  name,
  firstName = '',
  lastName = '',
  portraitUrl,
  overall,
  evaluationStatus = overall === null ? 'unavailable' : 'calculated',
  clubPrimaryColor = '#0EA652',
  size = 'podium',
  hideRating = false,
}: PlayerPortraitWithRatingProps) {
  const [imgFailed, setImgFailed] = useState(false)
  const dims = SIZE_DIMENSIONS[size]
  const tone = getRatingToneColors(overall)

  const initials =
    `${firstName.trim()[0] ?? ''}${lastName.trim()[0] ?? ''}`.toUpperCase() ||
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] ?? '')
      .join('')
      .toUpperCase() ||
    '?'

  const isSmall = size === 'row' || size === 'compact'
  const showImage = Boolean(portraitUrl) && !imgFailed

  return (
    <div className={`onze-rating-lockup is-${size}`}>
      <div
        className={`onze-lockup-portrait${isSmall ? ' is-round' : ''}`}
        style={{
          width: dims.portraitW,
          height: dims.portraitH,
          background: showImage
            ? 'linear-gradient(165deg, rgba(14,166,82,0.06) 0%, rgba(242,125,22,0.04) 100%)'
            : `linear-gradient(155deg, ${clubPrimaryColor}18, rgba(20,23,21,0.06))`,
        }}
      >
        {showImage ? (
          <img
            src={portraitUrl!}
            alt={name}
            width={dims.portraitW}
            height={dims.portraitH}
            loading={size === 'hero' ? 'eager' : 'lazy'}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span
            className="onze-lockup-initials"
            aria-hidden="true"
            style={{ fontSize: isSmall ? 13 : size === 'podium' ? 28 : 40 }}
          >
            {initials}
          </span>
        )}
      </div>

      {!hideRating && (
        <div
          className="onze-lockup-score"
          style={{ borderLeftColor: tone.accent }}
          aria-label={
            overall !== null
              ? `Note générale ONZE CI : ${overall} sur 100 (${evaluationStatus === 'manual_validated' ? 'validée manuellement' : 'calculée'})`
              : 'Évaluation générale indisponible'
          }
        >
          {size === 'hero' && (
            <span className="onze-lockup-kicker">
              NOTE GÉNÉRALE{evaluationStatus === 'manual_validated' ? ' · VALIDÉE' : ''}
            </span>
          )}
          <div className="onze-lockup-number-row tabular-nums">
            <strong
              className="onze-lockup-number"
              style={{ fontSize: dims.scoreSize, color: tone.text }}
            >
              {overall !== null ? overall : '—'}
            </strong>
            {overall !== null && size === 'hero' && (
              <span className="onze-lockup-denom">/100</span>
            )}
          </div>
          {overall === null ? (
            <span className="onze-lockup-sub is-unavailable">
              {isSmall ? 'Indisp.' : 'Éval. indisponible'}
            </span>
          ) : (
            size === 'podium' && <span className="onze-lockup-sub">GÉN.</span>
          )}
        </div>
      )}
    </div>
  )
}
