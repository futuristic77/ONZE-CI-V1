import { Link } from '@tanstack/react-router'
import { AlertCircle, ArrowLeft, ChevronLeft, ChevronRight, Medal, Shield, Trophy } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { ClubCrestBadge, IvorianFlag, RadarHexChart } from '@/components/onze-visuals'
import { OnzePlayerCard } from '@/components/player-card'
import { PlayerPortraitWithRating } from '@/components/player-rating-lockup'
import { usePublishedOverlay } from '@/lib/published-context'
import {
  adaptPublishedPlayerToPublicRecord,
  getMergedFixtures,
  resolveMergedClub,
} from '@/lib/published-merge'
import {
  DEFAULT_SEASON,
  getDemoPublicPlayers,
  type PublicPlayerRecord,
} from '@/lib/player-analytics'

type PlayerTab = 'overview' | 'stats' | 'history' | 'matches' | 'cards'

export function PlayerProfileView({ playerSlug }: { playerSlug: string }) {
  const { snapshot } = usePublishedOverlay()
  const [activeTab, setActiveTab] = useState<PlayerTab>('overview')
  const [validatedPlayers, setValidatedPlayers] = useState<PublicPlayerRecord[]>([])
  const [loadingApi, setLoadingApi] = useState(true)
  const carouselRef = useRef<HTMLDivElement>(null)
  const pendingTabScroll = useRef<PlayerTab | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoadingApi(true)
    fetch(`/api/players?season=${encodeURIComponent(DEFAULT_SEASON)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.ok && Array.isArray(data.players)) {
          setValidatedPlayers(data.players)
        }
      })
      .catch(() => {
        if (!cancelled) setValidatedPlayers([])
      })
      .finally(() => {
        if (!cancelled) setLoadingApi(false)
      })
    return () => {
      cancelled = true
    }
  }, [playerSlug])

  const demoPlayers = useMemo(() => getDemoPublicPlayers(DEFAULT_SEASON), [])

  const player = useMemo(() => {
    const pubEntry = snapshot?.players.find((p) => p.slug === playerSlug || p.id === playerSlug)
    const fromValidated = validatedPlayers.find((p) => p.slug === playerSlug)
    const fromDemo = demoPlayers.find((p) => p.slug === playerSlug)
    const base = fromValidated ?? fromDemo ?? null
    if (!pubEntry) return base
    const adapted = adaptPublishedPlayerToPublicRecord(pubEntry, snapshot)
    if (!base) return adapted
    return {
      ...base,
      name: adapted.name || base.name,
      clubSlug: adapted.clubSlug || base.clubSlug,
      clubName: adapted.clubName || base.clubName,
      clubShortName: adapted.clubShortName || base.clubShortName,
      clubPrimaryColor: adapted.clubPrimaryColor || base.clubPrimaryColor,
      clubSecondaryColor: adapted.clubSecondaryColor || base.clubSecondaryColor,
      positionCode: adapted.positionCode || base.positionCode,
      positionLabel: adapted.positionLabel || base.positionLabel,
      shirtNumber: adapted.shirtNumber ?? base.shirtNumber,
      nationality: adapted.nationality ?? base.nationality,
      age: adapted.age ?? base.age,
      height: adapted.height ?? base.height,
      portraitUrl: adapted.portraitUrl ?? base.portraitUrl,
      thumbnailUrl: adapted.thumbnailUrl ?? base.thumbnailUrl,
      career: adapted.career.length > 0 ? adapted.career : base.career,
      dataOrigin: 'validated_governance' as const,
      sourceLabel: adapted.sourceLabel,
      seasonStats: {
        ...base.seasonStats,
        appearances: adapted.seasonStats.appearances ?? base.seasonStats.appearances,
        starts: adapted.seasonStats.starts ?? base.seasonStats.starts,
        goals: adapted.seasonStats.goals ?? base.seasonStats.goals,
        assists: adapted.seasonStats.assists ?? base.seasonStats.assists,
        minutes: adapted.seasonStats.minutes ?? base.seasonStats.minutes,
        yellowCards: adapted.seasonStats.yellowCards ?? base.seasonStats.yellowCards,
        redCards: adapted.seasonStats.redCards ?? base.seasonStats.redCards,
        saves: adapted.seasonStats.saves ?? base.seasonStats.saves,
        goalsConceded: adapted.seasonStats.goalsConceded ?? base.seasonStats.goalsConceded,
        cleanSheets: adapted.seasonStats.cleanSheets ?? base.seasonStats.cleanSheets,
      },
    }
  }, [validatedPlayers, demoPlayers, playerSlug, snapshot])

  const selectPlayerTab = (tab: PlayerTab) => {
    if (tab === activeTab) {
      document.getElementById(`player-section-${tab}`)?.scrollIntoView({ behavior: 'auto', block: 'start' })
      return
    }
    pendingTabScroll.current = tab
    setActiveTab(tab)
  }

  useEffect(() => {
    const tab = pendingTabScroll.current
    if (!tab || tab !== activeTab) return
    pendingTabScroll.current = null
    document.getElementById(`player-section-${tab}`)?.scrollIntoView({ behavior: 'auto', block: 'start' })
  }, [activeTab])

  const scrollCarousel = (dir: -1 | 1) => {
    carouselRef.current?.scrollBy({ left: dir * 240, behavior: 'auto' })
  }

  if (!player) {
    if (loadingApi) {
      return (
        <div className="page-shell">
          <div className="onze-loading-strip" role="status">
            Chargement du profil joueur…
          </div>
        </div>
      )
    }
    return (
      <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Link to="/joueurs" className="btn-outline-clean" style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={14} />
          <span>Retour aux joueurs</span>
        </Link>
        <section className="onze-section-band">
          <h1 className="onze-editorial-h2">Profil joueur introuvable ou en attente de validation</h1>
          <p className="onze-methodology-note" style={{ marginTop: 8 }}>
            Aucun joueur validé ne correspond à l&apos;identifiant « {playerSlug} ». Les joueurs en quarantaine ne sont
            pas publiés publiquement.
          </p>
        </section>
      </div>
    )
  }

  const club = resolveMergedClub(player.clubSlug, snapshot)
  const isGoalkeeper = player.positionGroup === 'Gardiens'
  const s = player.seasonStats
  const clubFixtures = getMergedFixtures(snapshot)
    .filter((match) => match.homeSlug === player.clubSlug || match.awaySlug === player.clubSlug)
    .slice(0, 6)

  const gkSavePct =
    isGoalkeeper && s.saves !== null && s.shotsOnTargetFaced !== null && s.shotsOnTargetFaced > 0
      ? Number(((s.saves / s.shotsOnTargetFaced) * 100).toFixed(1))
      : isGoalkeeper && s.saves !== null && s.goalsConceded !== null && s.saves + s.goalsConceded > 0
        ? Number(((s.saves / (s.saves + s.goalsConceded)) * 100).toFixed(1))
        : null

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <Link to="/joueurs" className="btn-outline-clean" style={{ minHeight: 36, padding: '0 12px', fontSize: 12 }}>
          <ArrowLeft size={14} />
          <span>Joueurs · Ligue 1 Ivoirienne</span>
        </Link>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(player.dataOrigin === 'validated_governance' ? validatedPlayers : demoPlayers).slice(0, 5).map((p) => (
            <Link
              key={p.slug}
              to="/joueurs/$playerSlug"
              params={{ playerSlug: p.slug }}
              className={`segmented-tab${p.slug === player.slug ? ' is-active' : ''}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                border: '1px solid rgba(20,23,21,0.08)',
                background: p.slug === player.slug ? '#0EA652' : '#FFFFFF',
                color: p.slug === player.slug ? '#FFFFFF' : '#141715',
              }}
            >
              {p.name}
            </Link>
          ))}
        </div>
      </div>

      {/* Provenance transparente */}
      {player.dataOrigin === 'validated_governance' ? (
        <DataStatusNotice
          status="official_verified"
          sectionLabel={`Fiche joueur · ${player.sourceLabel}`}
          detail="Seules les données vérifiées sont affichées ; les statistiques non collectées sont explicitement marquées « Donnée indisponible »."
        />
      ) : (
        <DataStatusNotice
          status="demo"
          sectionLabel={`Fiche joueur · ${player.name}`}
          detail="Données illustratives existantes (hors collecte officielle STAGING)."
        />
      )}

      {/* HERO JOUEUR : Portrait + Note générale intégrée par typographie + Identité */}
      <section className="onze-profile-hero onze-lg-panel" aria-labelledby="player-name-heading">
        <PlayerPortraitWithRating
          playerId={player.id}
          playerSlug={player.slug}
          name={player.name}
          firstName={player.firstName}
          lastName={player.lastName}
          portraitUrl={player.portraitUrl}
          overall={player.evaluation.overall}
          evaluationStatus={player.evaluation.status}
          clubPrimaryColor={player.clubPrimaryColor}
          size="hero"
        />

        <div className="onze-profile-bio">
          <div className="onze-profile-kicker">
            <span>{player.positionLabel.toUpperCase()} ({player.positionCode})</span>
            {player.shirtNumber !== null && <span>· N°{player.shirtNumber}</span>}
            <span>· SAISON {player.season}</span>
          </div>
          <h1 id="player-name-heading">{player.name}</h1>

          <div className="player-hero-clubs">
            <Link
              to="/clubs/$clubSlug"
              params={{ clubSlug: club.slug }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <ClubCrestBadge
                club={{
                  slug: player.clubSlug,
                  name: club.name,
                  shortName: club.shortName,
                  primaryColor: club.primaryColor,
                  secondaryColor: club.secondaryColor,
                }}
                size={24}
              />
              <span>{club.name}</span>
            </Link>

            {player.nationality && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <IvorianFlag width={18} height={12} />
                <span>{player.nationality}</span>
              </span>
            )}
          </div>

          {(player.age !== null || player.height || player.foot || player.international) && (
            <div className="player-hero-attrs">
              {[
                player.age !== null ? `${player.age} ans` : null,
                player.height,
                player.foot,
                player.international,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}

          <nav className="profile-subnav" style={{ borderBottom: 0, marginTop: 8 }} aria-label="Navigation du profil joueur">
            {(
              [
                ['overview', 'Évaluation & Attributs'],
                ['stats', 'Statistiques'],
                ['history', 'Historique'],
                ['matches', 'Matchs'],
                ...(player.cards.length > 0 ? ([['cards', 'Cartes ONZE CI']] as const) : []),
              ] as Array<[PlayerTab, string]>
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`profile-subnav-tab${activeTab === k ? ' is-active' : ''}`}
                aria-current={activeTab === k ? 'location' : undefined}
                onClick={() => selectPlayerTab(k)}
              >
                {lbl}
              </button>
            ))}
          </nav>
        </div>
      </section>

      {/* CORPS PRINCIPAL EN 3 COLONNES AÉRÉES */}
      <div className="player-3col-grid">
        {/* 1. ÉVALUATION & 6 ATTRIBUTS ADAPTÉS AU POSTE */}
        <section id="player-section-overview" className="section-card player-tab-target">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">
                {isGoalkeeper ? 'PROFIL GARDIEN DE BUT (6 ATTRIBUTS)' : 'PROFIL JOUEUR DE CHAMP (6 ATTRIBUTS)'}
              </span>
              <h2 className="section-title">ÉVALUATION ONZE CI</h2>
            </div>
            <span className="onze-eval-status-text">{player.evaluation.statusLabel}</span>
          </div>

          <RadarHexChart
            attributes={player.evaluation.attributes}
            attributeSet={player.evaluation.attributeSet}
          />

          <div className="onze-attr-breakdown tabular-nums">
            {player.evaluation.attributes.map((attr) => (
              <div key={attr.key} className="onze-attr-line">
                <div className="onze-attr-label-group">
                  <strong>{attr.code}</strong>
                  <span>{attr.label}</span>
                  <small>{Math.round(attr.weight * 100)}%</small>
                </div>
                <span className="onze-attr-val">{attr.value !== null ? attr.value : 'Indisp.'}</span>
              </div>
            ))}
          </div>

          {player.evaluation.status === 'unavailable' ? (
            <p className="onze-methodology-note" style={{ marginTop: 12 }}>
              {player.evaluation.unavailableReason}
            </p>
          ) : (
            <div className="onze-methodology-box">
              <p>
                <strong>Méthode ({player.evaluation.statusLabel}) :</strong> note générale de saison calculée selon la
                pondération du poste ({player.evaluation.formulaSummary}) — distincte d&apos;une note de match.
              </p>
              {player.evaluation.validatedBy && (
                <small>
                  Validée par {player.evaluation.validatedBy}
                  {player.evaluation.validatedAt ? ` le ${player.evaluation.validatedAt.slice(0, 10)}` : ''}
                </small>
              )}
            </div>
          )}

          {(player.strengths.length > 0 || player.improvements.length > 0) && (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 12,
                marginTop: 14,
                borderTop: '1px solid rgba(20,23,21,0.08)',
                paddingTop: 12,
              }}
            >
              <div>
                <strong style={{ display: 'block', fontSize: 11.5, marginBottom: 6 }}>Points forts</strong>
                <ul style={{ margin: 0, paddingLeft: 14, fontSize: 11.5, color: '#5C645E', lineHeight: 1.65 }}>
                  {player.strengths.map((st) => (
                    <li key={st}>{st}</li>
                  ))}
                </ul>
              </div>
              <div>
                <strong style={{ display: 'block', fontSize: 11.5, marginBottom: 6 }}>Axes d&apos;amélioration</strong>
                <ul style={{ margin: 0, paddingLeft: 14, fontSize: 11.5, color: '#5C645E', lineHeight: 1.65 }}>
                  {player.improvements.map((imp) => (
                    <li key={imp}>{imp}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>

        {/* 2. STATISTIQUES DE LA SAISON (SANS DONNÉES FABRIQUÉES) */}
        <section id="player-section-stats" className="section-card player-tab-target">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">LIGUE 1 IVOIRIENNE · SAISON {player.season}</span>
              <h2 className="section-title">STATISTIQUES DE LA SAISON</h2>
            </div>
          </div>

          <div className="onze-profile-stats-grid tabular-nums">
            <div className="onze-profile-stat-item">
              <small>Matchs disputés</small>
              <strong>{s.appearances !== null ? s.appearances : 'Indisponible'}</strong>
            </div>
            <div className="onze-profile-stat-item">
              <small>Titularisations</small>
              <strong>{s.starts !== null ? s.starts : 'Indisponible'}</strong>
            </div>
            <div className="onze-profile-stat-item">
              <small>Minutes jouées</small>
              <strong>{s.minutes !== null ? `${s.minutes.toLocaleString('fr-FR')}'` : 'Indisponible'}</strong>
            </div>

            {isGoalkeeper ? (
              <>
                <div className="onze-profile-stat-item">
                  <small>Clean sheets</small>
                  <strong className="text-[#045D30]">
                    {s.cleanSheets !== null ? s.cleanSheets : 'Indisponible'}
                  </strong>
                </div>
                <div className="onze-profile-stat-item">
                  <small>Arrêts</small>
                  <strong>{s.saves !== null ? s.saves : 'Indisponible'}</strong>
                </div>
                <div className="onze-profile-stat-item">
                  <small>Buts encaissés</small>
                  <strong>{s.goalsConceded !== null ? s.goalsConceded : 'Indisponible'}</strong>
                </div>
                <div className="onze-profile-stat-item">
                  <small>Pourcentage d&apos;arrêts</small>
                  <strong>{gkSavePct !== null ? `${gkSavePct}%` : 'Indisponible'}</strong>
                </div>
              </>
            ) : (
              <>
                <div className="onze-profile-stat-item">
                  <small>Buts marqués</small>
                  <strong className="text-[#045D30]">{s.goals !== null ? s.goals : 'Indisponible'}</strong>
                </div>
                <div className="onze-profile-stat-item">
                  <small>Passes décisives</small>
                  <strong>
                    {s.assists !== null && s.assistsAvailability !== 'unavailable'
                      ? s.assists
                      : 'Indisponible'}
                  </strong>
                </div>
                <div className="onze-profile-stat-item">
                  <small>Actions décisives</small>
                  <strong>
                    {s.goals !== null && s.assists !== null && s.assistsAvailability !== 'unavailable'
                      ? s.goals + s.assists
                      : 'Indisponible'}
                  </strong>
                </div>
              </>
            )}

            <div className="onze-profile-stat-item">
              <small>Cartons jaunes</small>
              <strong>{s.yellowCards !== null ? s.yellowCards : 'Indisponible'}</strong>
            </div>
            <div className="onze-profile-stat-item">
              <small>Cartons rouges</small>
              <strong>{s.redCards !== null ? s.redCards : 'Indisponible'}</strong>
            </div>
          </div>

          {s.assistsAvailability === 'unavailable' && !isGoalkeeper && (
            <p className="onze-methodology-note" style={{ marginTop: 12 }}>
              Les passes décisives ne sont pas disponibles dans la source actuelle et ne sont jamais déduites des passes
              réussies.
            </p>
          )}
        </section>

        {/* 3. HISTORIQUE DE SAISONS, PARCOURS & ÉVALUATIONS */}
        <section id="player-section-history" className="section-card player-tab-target">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">PROGRESSION &amp; TRAÇABILITÉ</span>
              <h2 className="section-title">HISTORIQUE &amp; PARCOURS</h2>
            </div>
          </div>

          {player.seasonHistory.length > 0 && (
            <div className="onze-history-list tabular-nums" style={{ marginBottom: 16 }}>
              <div className="onze-rank-subhead">SAISONS &amp; NOTE GÉNÉRALE</div>
              {player.seasonHistory.map((row) => (
                <div key={`${row.season}-${row.clubSlug}`} className="onze-history-row">
                  <div>
                    <strong>{row.season}</strong>
                    <span>{row.clubName}</span>
                  </div>
                  <div className="onze-history-metrics">
                    <span>{row.appearances !== null ? `${row.appearances} m.` : '—'}</span>
                    {isGoalkeeper ? (
                      <span>{row.cleanSheets !== null ? `${row.cleanSheets} CS` : '—'}</span>
                    ) : (
                      <span>
                        {row.goals ?? '—'}B / {row.assists ?? '—'}P
                      </span>
                    )}
                    <strong className="text-[#045D30]">
                      {row.overall !== null ? `${row.overall}/100` : 'Indisp.'}
                    </strong>
                  </div>
                </div>
              ))}
            </div>
          )}

          {player.evaluation.history.length > 0 && (
            <div className="onze-history-list tabular-nums" style={{ marginBottom: 16 }}>
              <div className="onze-rank-subhead">HISTORIQUE DES RÉVISIONS DE NOTE</div>
              {player.evaluation.history.map((h, idx) => (
                <div key={`${h.recordedAt}-${idx}`} className="onze-history-row">
                  <div>
                    <strong>{h.overall !== null ? `${h.overall}/100` : 'Indisponible'}</strong>
                    <span>{h.method}</span>
                  </div>
                  <span className="text-[11px] text-[#5C645E]">{h.recordedAt.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="career-timeline">
            {player.career.map((step, idx) => {
              const stepClub = resolveMergedClub(step.clubSlug, snapshot)
              return (
                <div key={`${step.period}-${step.clubSlug}`} className="career-timeline-item">
                  <span className="career-year tabular-nums">{step.period}</span>
                  <div className="career-node-col">
                    <span className={`career-node-dot${step.highlight ? ' is-orange' : ''}`} />
                    {idx < player.career.length - 1 && <span className="career-node-line" />}
                  </div>
                  <ClubCrestBadge club={stepClub} size={24} />
                  <div>
                    <strong style={{ display: 'block', fontSize: 12.5 }}>{step.club}</strong>
                    <span style={{ fontSize: 11, color: '#5C645E' }}>{step.summary}</span>
                  </div>
                </div>
              )
            })}
          </div>

          {player.awards.length > 0 && (
            <div
              id="player-section-awards"
              className="player-tab-target"
              style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid rgba(20,23,21,0.08)' }}
            >
              <h3 className="section-title" style={{ fontSize: 14, marginBottom: 10 }}>
                DISTINCTIONS
              </h3>
              <div className="palmares-chips">
                {player.awards.map((award, idx) => (
                  <div key={award} className="palmares-chip">
                    {idx === 2 ? <Medal size={15} /> : <Trophy size={15} />}
                    <span>{award}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {activeTab === 'matches' && (
        <section id="player-section-matches" className="section-card player-tab-target" aria-labelledby="player-matches-title">
          <div className="section-header-row">
            <div>
              <span className="section-kicker">CALENDRIER DU CLUB · LIGUE 1</span>
              <h2 id="player-matches-title" className="section-title">
                MATCHS DE {player.clubShortName}
              </h2>
            </div>
          </div>
          <div className="player-matches-list">
            {clubFixtures.length > 0 ? (
              clubFixtures.map((match) => (
                <Link key={match.id} to="/matchs/$matchId" params={{ matchId: match.id }} className="player-match-row">
                  <span
                    className={`status-chip ${
                      match.status === 'live' ? 'live' : match.status === 'scheduled' ? 'upcoming' : 'finished'
                    }`}
                  >
                    {match.statusLabel}
                  </span>
                  <div className="player-match-score tabular-nums">
                    <strong>{match.homeShort}</strong>
                    <span>
                      {match.homeScore !== null && match.awayScore !== null
                        ? `${match.homeScore} – ${match.awayScore}`
                        : 'VS'}
                    </span>
                    <strong>{match.awayShort}</strong>
                  </div>
                  <small>{match.dateLabel}</small>
                </Link>
              ))
            ) : (
              <p className="club-squad-empty">Aucun match disponible pour ce club.</p>
            )}
          </div>
        </section>
      )}

      {activeTab === 'cards' && player.cards.length > 0 && (
        <section id="player-section-cards" className="section-card player-tab-target" aria-labelledby="player-collection-title">
          <div className="section-header-row player-collection-header">
            <div className="player-collection-title-row">
              <h2 id="player-collection-title" className="section-title">
                COLLECTION ONZE CI
              </h2>
              <span className="section-kicker" style={{ color: '#5C645E' }}>
                5 FAMILLES DISTINCTES
              </span>
            </div>
            <div className="player-collection-actions">
              <button
                type="button"
                onClick={() => scrollCarousel(-1)}
                className="btn-outline-clean"
                style={{ minHeight: 34, padding: '0 8px' }}
                aria-label="Carte précédente"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => scrollCarousel(1)}
                className="btn-outline-clean"
                style={{ minHeight: 34, padding: '0 8px' }}
                aria-label="Carte suivante"
              >
                <ChevronRight size={15} />
              </button>
              <Link to="/cartes" className="section-more-link">
                Explorer <ChevronRight size={14} />
              </Link>
            </div>
          </div>

          <div ref={carouselRef} className="cards-5-carousel">
            {player.cards.map((card) => (
              <OnzePlayerCard
                key={card.family}
                family={card.family}
                rating={card.rating}
                position={card.position}
                playerName={player.name}
                imageUrl={card.imageUrl}
                club={club}
                shirtNumber={player.shirtNumber ?? undefined}
                attributeItems={player.evaluation.attributes}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
