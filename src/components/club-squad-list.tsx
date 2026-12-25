import { memo, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { getPlayerThumbnailUrl, type PlayerProfile } from '@/lib/onze-data'
import type { PublishedClubSquadPlayer } from '@/lib/published-merge'
import { usePublishedOverlay } from '@/lib/published-context'

type SquadMember = PlayerProfile | PublishedClubSquadPlayer

const POSITION_FILTERS = ['Tous', 'Gardiens', 'Défenseurs', 'Milieux', 'Attaquants'] as const
type PositionFilter = (typeof POSITION_FILTERS)[number]

const GROUP_ORDER: Exclude<PositionFilter, 'Tous'>[] = ['Gardiens', 'Défenseurs', 'Milieux', 'Attaquants']

const POSITION_SHORT: Record<string, string> = {
  Gardiens: 'GB',
  Défenseurs: 'DEF',
  Milieux: 'MIL',
  Attaquants: 'ATT',
}

function formatNullableMetric(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '—'
}

function PlayerRow({ player }: { player: SquadMember }) {
  const { getPlayerPhoto } = usePublishedOverlay()
  const pubPhoto = getPlayerPhoto(player.id) ?? getPlayerPhoto(player.slug)
  const thumbnailUrl = pubPhoto?.url ?? (player.portraitUrl ? getPlayerThumbnailUrl(player.portraitUrl) : null)
  const [imgFailed, setImgFailed] = useState(false)
  useEffect(() => {
    setImgFailed(false)
  }, [thumbnailUrl])
  const initials = `${player.firstName[0] ?? ''}${player.lastName[0] ?? ''}`
  const hasRating = typeof player.rating === 'number' && player.rating > 0
  const numLabel = typeof player.shirtNumber === 'number' && player.shirtNumber > 0 ? String(player.shirtNumber) : '—'

  return (
    <Link
      to="/joueurs/$playerSlug"
      params={{ playerSlug: player.slug }}
      className="club-player-row"
      aria-label={`${player.name}${numLabel !== '—' ? `, numéro ${numLabel}` : ''}, ${player.positionLabel}${hasRating ? `, note ${player.rating}` : ''}`}
    >
      <span className="club-player-number tabular-nums">{numLabel}</span>
      <span className="club-player-avatar" aria-hidden="true">
        {thumbnailUrl && !imgFailed ? (
          <img
            src={thumbnailUrl}
            alt=""
            width={32}
            height={32}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          initials
        )}
      </span>
      <span className="club-player-identity">
        <strong>{player.name}</strong>
        <span>{POSITION_SHORT[player.positionGroup]} <i aria-hidden="true">·</i> {player.positionLabel}</span>
      </span>
      <span className="club-player-stat tabular-nums">
        <strong
          className={`club-player-rating ${
            hasRating && player.rating! >= 85 ? 'is-high' : hasRating && player.rating! >= 75 ? 'is-mid' : ''
          }`}
        >
          {hasRating ? player.rating : '—'}
        </strong>
        <small>NOTE</small>
      </span>
      <span className="club-player-stat tabular-nums">
        <strong>{formatNullableMetric(player.seasonStats.appearances)}</strong>
        <small>M</small>
      </span>
      <span className="club-player-stat tabular-nums">
        <strong>{formatNullableMetric(player.seasonStats.goals)}</strong>
        <small>B</small>
      </span>
      <span className="club-player-stat tabular-nums club-player-assists">
        <strong>{formatNullableMetric(player.seasonStats.assists)}</strong>
        <small>P.D.</small>
      </span>
    </Link>
  )
}

const MemoizedPlayerRow = memo(PlayerRow)

export function ClubSquadList({ players, compact = false }: { players: SquadMember[]; compact?: boolean }) {
  const [filter, setFilter] = useState<PositionFilter>('Tous')
  const visiblePlayers = useMemo(
    () => players.filter((player) => filter === 'Tous' || player.positionGroup === filter),
    [filter, players],
  )
  const groups = filter === 'Tous'
    ? GROUP_ORDER.map((group) => ({ group, players: visiblePlayers.filter((player) => player.positionGroup === group) })).filter((item) => item.players.length > 0)
    : [{ group: filter, players: visiblePlayers }]
  const populatedGroups = groups.filter((item) => item.players.length > 0)
  const shownGroups = compact
    ? populatedGroups.map((item) => ({ ...item, players: item.players.slice(0, 6) }))
    : populatedGroups

  return (
    <div className="club-squad-list">
      <div className="club-squad-filters" role="group" aria-label="Filtrer les joueurs par poste">
        {POSITION_FILTERS.map((position) => (
          <button
            key={position}
            type="button"
            className={`club-squad-filter${filter === position ? ' is-active' : ''}`}
            aria-pressed={filter === position}
            onClick={() => setFilter(position)}
          >
            {position}
          </button>
        ))}
      </div>
      <div className="club-squad-stat-head" aria-hidden="true">
        <span>NOTE</span><span>M</span><span>B</span><span className="club-player-assists">P.D.</span>
      </div>
      {shownGroups.length > 0 ? shownGroups.map(({ group, players: groupPlayers }) => (
        <section className="club-squad-group" key={group} aria-label={group}>
          {filter === 'Tous' && <h3>{group} <span>{groupPlayers.length}</span></h3>}
          {groupPlayers.map((player) => <MemoizedPlayerRow key={player.id} player={player} />)}
        </section>
      )) : <p className="club-squad-empty">Aucun joueur vérifié disponible pour ce poste.</p>}
    </div>
  )
}
