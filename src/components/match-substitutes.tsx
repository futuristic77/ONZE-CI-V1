import { ArrowDown, ArrowUp, ChevronRight, UserCheck, X } from 'lucide-react'
import { useState } from 'react'
import { ClubCrestBadge } from '@/components/onze-visuals'
import type {
  ClubProfile,
  FixtureItem,
  MatchLineupData,
  MatchSubstitute,
} from '@/lib/onze-data'

type SubFilter = 'all' | 'home' | 'away'

interface SelectedBenchPlayer {
  player: MatchSubstitute
  club: ClubProfile
  teamName: string
  side: 'home' | 'away'
}

const POSITION_FULL_LABEL: Record<string, string> = {
  GB: 'Gardien de but',
  DC: 'Défenseur central',
  DG: 'Latéral gauche',
  DD: 'Latéral droit',
  MDC: 'Milieu défensif',
  MC: 'Milieu central',
  MOC: 'Milieu offensif',
  AG: 'Ailier gauche',
  AD: 'Ailier droit',
  MG: 'Milieu gauche',
  MD: 'Milieu droit',
  AT: 'Attaquant',
  BU: 'Avant-centre',
}

function getFallbackStats(sub: MatchSubstitute) {
  if (sub.stats) return sub.stats
  const base = sub.rating
  if (sub.position === 'GB') {
    return { vit: base - 16, tir: base - 32, pas: base - 4, dri: base - 22, def: base + 2, phy: base + 1 }
  }
  if (sub.position === 'DC' || sub.position === 'DG' || sub.position === 'DD') {
    return { vit: base - 3, tir: base - 24, pas: base - 5, dri: base - 10, def: base + 3, phy: base + 4 }
  }
  if (sub.position === 'BU' || sub.position === 'AD' || sub.position === 'AG' || sub.position === 'AT') {
    return { vit: base + 6, tir: base + 2, pas: base - 8, dri: base + 1, def: base - 34, phy: base - 2 }
  }
  return { vit: base - 1, tir: base - 6, pas: base + 3, dri: base + 1, def: base - 7, phy: base - 3 }
}

export function MatchSubstitutesView({
  match,
  homeClub,
  awayClub,
  lineup,
}: {
  match: FixtureItem
  homeClub: ClubProfile
  awayClub: ClubProfile
  lineup: MatchLineupData
}) {
  const [subFilter, setSubFilter] = useState<SubFilter>('all')
  const [selectedPlayer, setSelectedPlayer] = useState<SelectedBenchPlayer | null>(null)

  const homeLabel = match.homeName
  const awayLabel = match.awayName

  const filteredSubs = lineup.substitutions.filter((ev) =>
    subFilter === 'all' ? true : ev.team === subFilter,
  )

  const homeSubsCount = lineup.substitutions.filter((ev) => ev.team === 'home').length
  const awaySubsCount = lineup.substitutions.filter((ev) => ev.team === 'away').length

  return (
    <div className="subs-tab-stack">
      {/* BLOC 1 : PLEINE LARGEUR — CHANGEMENTS EFFECTUÉS */}
      <section className="section-card match-glass-panel subs-executed-panel" aria-label="Changements effectués">
        <div className="subs-panel-header">
          <div>
            <span className="section-kicker">REMPLACEMENTS JOUÉS</span>
            <h2 className="section-title">CHANGEMENTS EFFECTUÉS</h2>
          </div>

          <div className="subs-filter-bar" role="tablist" aria-label="Filtrer les remplacements par équipe">
            <button
              type="button"
              role="tab"
              aria-selected={subFilter === 'all'}
              className={`subs-filter-btn${subFilter === 'all' ? ' is-active' : ''}`}
              onClick={() => setSubFilter('all')}
            >
              Tous ({lineup.substitutions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subFilter === 'home'}
              className={`subs-filter-btn is-home${subFilter === 'home' ? ' is-active' : ''}`}
              onClick={() => setSubFilter('home')}
            >
              {match.homeShort} ({homeSubsCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subFilter === 'away'}
              className={`subs-filter-btn is-away${subFilter === 'away' ? ' is-active' : ''}`}
              onClick={() => setSubFilter('away')}
            >
              {match.awayShort} ({awaySubsCount})
            </button>
          </div>
        </div>

        {filteredSubs.length === 0 ? (
          <div className="subs-empty-state">
            <p>
              {lineup.substitutions.length === 0
                ? 'Aucun changement effectué pour le moment dans cette rencontre.'
                : 'Aucun changement enregistré pour cette équipe à ce stade du match.'}
            </p>
          </div>
        ) : (
          <div className="subs-events-list">
            {filteredSubs.map((ev) => {
              const isHome = ev.team === 'home'
              const club = isHome ? homeClub : awayClub

              return (
                <article key={ev.id} className={`sub-event-card is-${ev.team}`}>
                  <div className="sub-event-meta">
                    <div className="sub-event-meta-left">
                      <span className={`sub-minute-tag is-${ev.team} tabular-nums`}>
                        {ev.minute}
                      </span>
                      <ClubCrestBadge club={club} size={22} asecSubtitle="MIMOSAS" />
                      <strong className="sub-event-team">{ev.teamName}</strong>
                    </div>
                    <span className="sub-event-reason">{ev.reason}</span>
                  </div>

                  <div className="sub-swap-grid">
                    {/* Joueur entrant */}
                    <div className="sub-player-line is-in">
                      <span className="sub-arrow-circle is-in" aria-label="Joueur entrant">
                        <ArrowUp size={13} strokeWidth={2.6} />
                      </span>
                      <span className={`sub-jersey-num is-${ev.team} tabular-nums`}>
                        N°{ev.playerIn.number}
                      </span>
                      <div className="sub-player-copy">
                        <span className="sub-player-role-hint is-in">Entrée</span>
                        <strong className="sub-player-name">{ev.playerIn.name}</strong>
                      </div>
                      <span className="sub-player-pos-rating tabular-nums">
                        {ev.playerIn.position} • {ev.playerIn.rating}
                      </span>
                    </div>

                    {/* Joueur sortant */}
                    <div className="sub-player-line is-out">
                      <span className="sub-arrow-circle is-out" aria-label="Joueur sortant">
                        <ArrowDown size={13} strokeWidth={2.6} />
                      </span>
                      <span className="sub-jersey-num is-out tabular-nums">
                        N°{ev.playerOut.number}
                      </span>
                      <div className="sub-player-copy">
                        <span className="sub-player-role-hint is-out">Sortie</span>
                        <strong className="sub-player-name is-out">{ev.playerOut.name}</strong>
                      </div>
                      <span className="sub-player-pos-rating is-out tabular-nums">
                        {ev.playerOut.position} • {ev.playerOut.rating}
                      </span>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {/* BLOC 2 : PLEINE LARGEUR — BANC DES REMPLAÇANTS • FACE-À-FACE */}
      <section
        className="section-card match-glass-panel subs-bench-panel"
        aria-label="Banc des remplaçants face à face"
      >
        <div className="subs-panel-header">
          <div>
            <span className="section-kicker">EFFECTIFS DISPONIBLES</span>
            <h2 className="section-title">BANC DES REMPLAÇANTS • FACE-À-FACE</h2>
          </div>
          <span className="bench-summary-count tabular-nums">
            {lineup.homeBench.length} vs {lineup.awayBench.length} joueurs
          </span>
        </div>

        <div className="bench-h2h-grid">
          {/* COLONNE GAUCHE : DOMICILE (#0EA652) */}
          <div className="bench-h2h-col is-home">
            <div className="bench-h2h-col-head is-home">
              <ClubCrestBadge club={homeClub} size={26} asecSubtitle="MIMOSAS" />
              <div className="bench-h2h-col-title">
                <strong>{homeLabel.toUpperCase()}</strong>
                <span>{lineup.homeFormation} • Domicile</span>
              </div>
            </div>

            <div className="bench-h2h-cards">
              {lineup.homeBench.map((sub) => (
                <button
                  key={`home-sub-${sub.number}-${sub.name}`}
                  type="button"
                  className="bench-mini-card is-home"
                  onClick={() =>
                    setSelectedPlayer({
                      player: sub,
                      club: homeClub,
                      teamName: homeLabel,
                      side: 'home',
                    })
                  }
                  aria-label={`Voir la fiche de ${sub.name}, N°${sub.number}, ${sub.position} note ${sub.rating}`}
                >
                  <div className="bench-mini-card-top">
                    <span className="bench-mini-num is-home tabular-nums">N°{sub.number}</span>
                    <span className="bench-mini-rating is-home tabular-nums">{sub.rating}</span>
                  </div>
                  <div className="bench-mini-card-name">{sub.name}</div>
                  <div className="bench-mini-card-meta tabular-nums">
                    <span>{sub.position} • {sub.rating}</span>
                    <ChevronRight size={12} className="bench-mini-chevron" aria-hidden="true" />
                  </div>
                </button>
              ))}
            </div>

            <div className="bench-coach-footer is-home">
              <UserCheck size={14} className="bench-coach-icon" aria-hidden="true" />
              <div className="bench-coach-copy">
                <span className="bench-coach-label">Entraîneur :</span>
                <strong className="bench-coach-name">{lineup.homeCoach}</strong>
              </div>
            </div>
          </div>

          {/* COLONNE DROITE : EXTÉRIEUR (#F27D16) */}
          <div className="bench-h2h-col is-away">
            <div className="bench-h2h-col-head is-away">
              <ClubCrestBadge club={awayClub} size={26} asecSubtitle="MIMOSAS" />
              <div className="bench-h2h-col-title">
                <strong>{awayLabel.toUpperCase()}</strong>
                <span>{lineup.awayFormation} • Extérieur</span>
              </div>
            </div>

            <div className="bench-h2h-cards">
              {lineup.awayBench.map((sub) => (
                <button
                  key={`away-sub-${sub.number}-${sub.name}`}
                  type="button"
                  className="bench-mini-card is-away"
                  onClick={() =>
                    setSelectedPlayer({
                      player: sub,
                      club: awayClub,
                      teamName: awayLabel,
                      side: 'away',
                    })
                  }
                  aria-label={`Voir la fiche de ${sub.name}, N°${sub.number}, ${sub.position} note ${sub.rating}`}
                >
                  <div className="bench-mini-card-top">
                    <span className="bench-mini-num is-away tabular-nums">N°{sub.number}</span>
                    <span className="bench-mini-rating is-away tabular-nums">{sub.rating}</span>
                  </div>
                  <div className="bench-mini-card-name">{sub.name}</div>
                  <div className="bench-mini-card-meta tabular-nums">
                    <span>{sub.position} • {sub.rating}</span>
                    <ChevronRight size={12} className="bench-mini-chevron" aria-hidden="true" />
                  </div>
                </button>
              ))}
            </div>

            <div className="bench-coach-footer is-away">
              <UserCheck size={14} className="bench-coach-icon" aria-hidden="true" />
              <div className="bench-coach-copy">
                <span className="bench-coach-label">Entraîneur :</span>
                <strong className="bench-coach-name">{lineup.awayCoach}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* APERÇU INTERACTIF JOUEUR DU BANC (CLIENT-SIDE) */}
      {selectedPlayer && (
        <div
          className="sub-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Fiche remplaçant ${selectedPlayer.player.name}`}
          onClick={() => setSelectedPlayer(null)}
        >
          <div
            className={`sub-sheet-card is-${selectedPlayer.side}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sub-sheet-handle" aria-hidden="true" />

            <div className="sub-sheet-header">
              <div className="sub-sheet-identity">
                <ClubCrestBadge club={selectedPlayer.club} size={36} asecSubtitle="MIMOSAS" />
                <div>
                  <span className="sub-sheet-kicker">
                    {selectedPlayer.teamName} · N°{selectedPlayer.player.number}
                  </span>
                  <h3 className="sub-sheet-title">{selectedPlayer.player.name}</h3>
                  <p className="sub-sheet-sub">
                    {POSITION_FULL_LABEL[selectedPlayer.player.position] ?? selectedPlayer.player.position} ({selectedPlayer.player.position}) · Disponible sur le banc
                  </p>
                </div>
              </div>

              <div className="sub-sheet-actions">
                <span className={`sub-sheet-ovr is-${selectedPlayer.side} tabular-nums`}>
                  {selectedPlayer.player.rating}
                </span>
                <button
                  type="button"
                  className="sub-sheet-close"
                  onClick={() => setSelectedPlayer(null)}
                  aria-label="Fermer la fiche"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="sub-sheet-stats-grid tabular-nums">
              {Object.entries(getFallbackStats(selectedPlayer.player)).map(([key, val]) => {
                const labelMap: Record<string, string> = {
                  vit: 'VIT',
                  tir: 'TIR',
                  pas: 'PAS',
                  dri: 'DRI',
                  def: 'DÉF',
                  phy: 'PHY',
                }
                return (
                  <div key={key} className="sub-sheet-stat-box">
                    <span>{labelMap[key] ?? key.toUpperCase()}</span>
                    <strong>{val}</strong>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
