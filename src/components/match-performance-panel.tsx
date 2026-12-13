import type { DemoPlayerPerformance, MatchDemoPerformance } from '@/lib/match-performance'
import { getDemoRatingTier } from '@/lib/match-performance'
import type { ClubProfile } from '@/lib/onze-data'

function PlayerPerformanceRow({ player, isFinal }: { player: DemoPlayerPerformance; isFinal: boolean }) {
  const tier = getDemoRatingTier(player.rating)
  const stats = player.stats

  return (
    <li className="match-performance-player">
      <span className={`match-performance-score is-${tier} tabular-nums`} aria-label={`Note fictive ${player.rating} sur 10`}>
        {player.rating.toFixed(1)}
      </span>
      <div className="match-performance-player-copy">
        <div className="match-performance-player-heading">
          <strong title={player.playerName}>{player.playerName}</strong>
          <span>{player.position}</span>
        </div>
        <p>
          {stats.goals > 0 && <><b>{stats.goals} but{stats.goals > 1 ? 's' : ''}</b><span aria-hidden="true"> · </span></>}
          {stats.completedPasses}/{stats.attemptedPasses} passes ({stats.passAccuracy}%)
          <span aria-hidden="true"> · </span>{stats.shots} tirs ({stats.shotsOnTarget} cadrés)
          <span aria-hidden="true"> · </span>{stats.tackles} tacles
          <span aria-hidden="true"> · </span>{stats.duelsWon} duels
          {stats.saves > 0 && <><span aria-hidden="true"> · </span>{stats.saves} arrêts</>}
        </p>
        <details className="match-performance-evolution">
          <summary>{isFinal ? 'Évolution · note finale conservée' : 'Évolution fictive de la note'}</summary>
          <div className="match-performance-timeline">
            {player.ratingHistory.map((point) => (
              <span key={point.minute}>
                <small>{point.minute}&apos;</small>
                <b>{point.rating.toFixed(1)}</b>
              </span>
            ))}
            {isFinal && (
              <span className="match-performance-final">
                <small>Finale</small>
                <b>{player.finalRating.toFixed(1)}</b>
              </span>
            )}
          </div>
        </details>
      </div>
    </li>
  )
}

function TeamPerformanceColumn({
  club,
  players,
  isFinal,
  side,
}: {
  club: ClubProfile
  players: DemoPlayerPerformance[]
  isFinal: boolean
  side: 'home' | 'away'
}) {
  return (
    <section className={`match-performance-team is-${side}`} aria-label={`Notes fictives ${club.name}`}>
      <h3>{club.shortName}</h3>
      <ol>
        {players.map((player) => (
          <PlayerPerformanceRow key={player.playerId} player={player} isFinal={isFinal} />
        ))}
      </ol>
    </section>
  )
}

export function MatchPerformancePanel({
  homeClub,
  awayClub,
  performance,
}: {
  homeClub: ClubProfile
  awayClub: ClubProfile
  performance: MatchDemoPerformance
}) {
  return (
    <section className="section-card match-performance-panel" aria-labelledby="match-performance-title">
      <header className="match-performance-header">
        <div>
          <span className="section-kicker">ÉVALUATION INDIVIDUELLE</span>
          <h2 className="section-title" id="match-performance-title">
            Notes &amp; performance
          </h2>
        </div>
        <span className="match-performance-disclosure">DÉMO FICTIVE · NON OFFICIELLE</span>
      </header>
      <p className="match-performance-description">
        Les notes, statistiques et évolutions ci-dessous sont générées pour la démonstration ONZE CI. Elles ne décrivent pas des performances réellement observées.
      </p>
      <div className="match-performance-columns">
        <TeamPerformanceColumn club={homeClub} players={performance.home} isFinal={performance.isFinal} side="home" />
        <TeamPerformanceColumn club={awayClub} players={performance.away} isFinal={performance.isFinal} side="away" />
      </div>
    </section>
  )
}
