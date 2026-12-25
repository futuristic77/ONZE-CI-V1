import { Link } from '@tanstack/react-router'
import { ArrowRight, CalendarDays, Check, Clock3, ShieldCheck, Sparkles, Users } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { AnimatedNumber, staggerStyle } from '@/components/motion-primitives'
import {
  BenchTwoColumns,
  CrystalDuelCard,
  MatchVsHeaderCard,
  TacticalPitchVS,
} from '@/components/match-compositions'
import { MatchSubstitutesView } from '@/components/match-substitutes'
import { MatchPerformancePanel } from '@/components/match-performance-panel'
import { getMatchDemoPerformance, type MatchDemoPerformance } from '@/lib/match-performance'
import { ClubCrestBadge, GoldTrophyIcon, StadiumOutlineIcon } from '@/components/onze-visuals'
import { usePublishedOverlay } from '@/lib/published-context'
import {
  formatFreshnessSummaryFr,
  getMergedFixtures,
  resolveMergedClub,
  resolveMergedMatch,
} from '@/lib/published-merge'
import {
  FIXTURES,
  type FixtureItem,
  type MatchStatComparison,
  type MatchStarter,
  type MatchUiStatus,
  getMatchLineup,
  getMatchStatsData,
} from '@/lib/onze-data'

function StatusBadge({ status, label }: { status: MatchUiStatus; label: string }) {
  const cls =
    status === 'live'
      ? 'live-green'
      : status === 'scheduled'
        ? 'upcoming'
        : status === 'finished'
          ? 'finished'
      : status === 'postponed'
        ? 'postponed'
        : status === 'cancelled'
          ? 'finished'
          : 'suspended'

  const dotColor =
    status === 'live' || status === 'scheduled'
      ? '#0EA652'
      : status === 'postponed'
        ? '#F27D16'
        : '#6F7772'

  return (
    <span className={`status-chip ${cls}`}>
      <span className="dot" style={{ width: 7, height: 7, borderRadius: 99, background: dotColor }} />
      <span>{label}</span>
    </span>
  )
}

export function MatchGlassCard({
  match,
  variant = 'hero',
}: {
  match: FixtureItem
  variant?: 'hero' | 'grid'
}) {
  const { snapshot } = usePublishedOverlay()
  const uid = useId().replace(/:/g, '')
  const homeClub = resolveMergedClub(match.homeSlug, snapshot)
  const awayClub = resolveMergedClub(match.awaySlug, snapshot)
  const seasonLabel = match.season.replace('–', '-')
  const isGrid = variant === 'grid'
  const crestSize = isGrid ? 58 : 84

  const statusPillLabel =
    match.status === 'live'
      ? 'EN DIRECT'
      : match.status === 'scheduled'
        ? 'À venir'
        : match.status === 'finished'
          ? 'Terminé'
        : match.status === 'postponed'
          ? 'Reporté'
          : match.status === 'cancelled'
            ? 'Annulé'
            : 'Suspendu'

  const accessibleTitle =
    match.homeScore !== null && match.awayScore !== null
      ? `Voir le match ${homeClub.name} ${match.homeScore} à ${match.awayScore} ${awayClub.name} (${statusPillLabel})`
      : `Voir le match ${homeClub.name} contre ${awayClub.name} (${statusPillLabel})`

  return (
    <article className={`match-glass-card is-interactive-card${isGrid ? ' is-grid-card' : ''}`}>
      <Link
        to="/matchs/$matchId"
        params={{ matchId: match.id }}
        className="match-card-overlay-link"
        aria-label={accessibleTitle}
      />
      <svg className="match-glass-ribbons" viewBox="0 0 740 410" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`mh-tl-green-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0EA652" stopOpacity="0.95" />
            <stop offset="70%" stopColor="#0EA652" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#0EA652" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id={`mh-tl-orange-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F27D16" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#F27D16" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={`mh-br-orange-${uid}`} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#F27D16" stopOpacity="0.22" />
            <stop offset="55%" stopColor="#F27D16" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#F27D16" stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id={`mh-br-green-${uid}`} x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#0EA652" stopOpacity="0.32" />
            <stop offset="65%" stopColor="#0EA652" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#0EA652" stopOpacity="0.98" />
          </linearGradient>
        </defs>

        <path d="M0 0 H108 C72 44 36 86 0 132 Z" fill={`url(#mh-tl-green-${uid})`} />
        <path d="M0 84 C26 62 50 42 74 22 C48 64 24 102 0 142 Z" fill={`url(#mh-tl-orange-${uid})`} />
        <path d="M0 108 C42 66 96 34 156 16 L740 16 V0 H0 Z" fill="rgba(255,255,255,0.42)" />
        <path
          d="M0 124 C56 68 128 38 220 34 C380 28 560 44 740 28 V86 C560 72 360 78 180 78 C96 78 40 94 0 132 Z"
          fill="rgba(255,255,255,0.38)"
        />
        <path
          d="M0 116 C56 70 118 68 200 72 C360 78 550 74 740 70"
          fill="none"
          stroke="rgba(255,255,255,0.88)"
          strokeWidth="1.4"
        />

        <path d="M740 198 C684 268 614 342 522 410 H646 C694 374 724 340 740 318 Z" fill={`url(#mh-br-orange-${uid})`} />
        <path d="M740 302 C698 344 654 380 606 410 H740 Z" fill={`url(#mh-br-green-${uid})`} />
        <path d="M740 146 C668 232 586 332 468 410 H556 C638 346 704 270 740 214 Z" fill="rgba(255,255,255,0.68)" />
        <path d="M0 338 C160 344 520 344 740 334 V410 H0 Z" fill="rgba(255,255,255,0.34)" />
        <path d="M18 338 C200 344 520 344 722 336" fill="none" stroke="rgba(255,255,255,0.88)" strokeWidth="1.3" />
      </svg>

      <div className="match-glass-header">
        <div className="match-glass-comp">
          <GoldTrophyIcon size={isGrid ? 22 : 28} />
          <div>
            <strong>{match.competition}</strong>
            <small>
              Journée {match.matchday} • {seasonLabel}
            </small>
          </div>
        </div>

        <StatusBadge status={match.status} label={statusPillLabel} />
      </div>

      <div className="match-glass-body">
        <Link to="/clubs/$clubSlug" params={{ clubSlug: homeClub.slug }} className="match-glass-team">
          <ClubCrestBadge club={homeClub} size={crestSize} asecSubtitle="MIMOSAS" />
          <strong>{homeClub.shortName}</strong>
        </Link>

        <div className="match-glass-score tabular-nums">
          {match.homeScore !== null && match.awayScore !== null ? (
            <b>
              {match.homeScore} – {match.awayScore}
            </b>
          ) : match.status === 'scheduled' ? (
            <b>{match.minuteOrTime}</b>
          ) : (
            <b style={{ fontSize: isGrid ? 28 : 40, color: '#5C645E' }}>VS</b>
          )}

          <span
            className={`match-glass-minute${
              match.status === 'postponed'
                ? ' is-postponed'
                : match.status === 'suspended' || match.status === 'finished' || match.status === 'cancelled'
                  ? ' is-neutral'
                  : ''
            }`}
          >
            {match.status === 'live' && (
              <span className="match-minute-clock-badge" aria-hidden="true">
                <Clock3 size={12} strokeWidth={2.5} color="#FFFFFF" />
              </span>
            )}
            {match.status === 'scheduled' && <CalendarDays size={14} strokeWidth={2.2} style={{ color: '#0EA652' }} />}
            {match.status === 'finished' && (
              <span className="match-minute-check-mini" aria-hidden="true">
                <Check size={11} strokeWidth={2.7} />
              </span>
            )}
            {match.status === 'postponed' && (
              <span className="match-state-badge-circle is-pause is-inline" aria-hidden="true">
                <span className="pause-bars">
                  <i />
                  <i />
                </span>
              </span>
            )}
            {match.status === 'suspended' && (
              <span className="match-state-badge-circle is-alert is-inline" aria-hidden="true">
                !
              </span>
            )}
            <span>
              {match.status === 'scheduled'
                ? match.dateLabel.split(' · ')[0]
                : match.minuteOrTime}
            </span>
          </span>
        </div>

        <Link to="/clubs/$clubSlug" params={{ clubSlug: awayClub.slug }} className="match-glass-team">
          <ClubCrestBadge club={awayClub} size={crestSize} />
          <strong>{awayClub.shortName}</strong>
        </Link>
      </div>

      <div className="match-glass-footer">
        <span className="match-glass-venue">
          <StadiumOutlineIcon size={isGrid ? 20 : 24} />
          <span>{match.venue}</span>
        </span>

        <span className="match-glass-footer-divider" aria-hidden="true" />

        <span className="match-glass-link is-cue" aria-hidden="true">
          <span>Détails du match</span>
          <span className="match-glass-arrow-circle">
            <ArrowRight size={12} strokeWidth={2.2} />
          </span>
        </span>
      </div>
    </article>
  )
}

export function MatchHeroLiquidGlass({ match, footerSlot }: { match: FixtureItem; footerSlot?: ReactNode }) {
  return (
    <section className="match-glass-stage" aria-label="Affiche du match">
      <svg className="match-stage-backdrop-art" viewBox="0 0 1200 520" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="st-bg-green" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#0EA652" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#0EA652" stopOpacity="0.16" />
          </linearGradient>
          <linearGradient id="st-bg-orange" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#F27D16" stopOpacity="0.86" />
            <stop offset="100%" stopColor="#F27D16" stopOpacity="0.18" />
          </linearGradient>
        </defs>
        <path d="M980 0 L1085 0 C1030 70 970 128 900 175 L845 175 C905 118 948 64 980 0 Z" fill="url(#st-bg-green)" />
        <path d="M1070 0 L1185 0 C1125 82 1045 148 960 198 L895 198 C972 138 1028 74 1070 0 Z" fill="url(#st-bg-orange)" />
        <path d="M910 0 C855 82 780 155 685 215" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
      </svg>

      <div key={match.id} className="match-glass-hero-wrap onze-hero-switch">
        <MatchGlassCard match={match} variant="hero" />
        <div className="match-glass-floor-reflection" aria-hidden="true" />
      </div>

      {footerSlot}
    </section>
  )
}

export function MatchesView() {
  const { snapshot } = usePublishedOverlay()
  const [filterStatus, setFilterStatus] = useState<'all' | MatchUiStatus>('all')
  const [selectedHeroId, setSelectedHeroId] = useState<string>('')

  const hasPublishedMatches = Boolean(snapshot && snapshot.matches.length > 0)
  const freshnessSummary = formatFreshnessSummaryFr(snapshot?.freshness)
  const mergedFixtures = getMergedFixtures(snapshot)
  const activeHero =
    (selectedHeroId ? resolveMergedMatch(selectedHeroId, snapshot) : null) ??
    mergedFixtures[0] ??
    FIXTURES[0]

  const countByStatus = (st: MatchUiStatus) => mergedFixtures.filter((m) => m.status === st).length
  const firstByStatus = (st: MatchUiStatus) => mergedFixtures.find((m) => m.status === st)

  // Real counts when published matches are active; otherwise demo previews
  const fiveStatePreviews: Array<{
    status: MatchUiStatus
    title: string
    dotColor: string
    matchId: string
    mainText: string
    subText: string
    variantClass: string
  }> = hasPublishedMatches
    ? [
        {
          status: 'scheduled',
          title: 'À venir',
          dotColor: '#0EA652',
          matchId: firstByStatus('scheduled')?.id ?? activeHero.id,
          mainText: String(countByStatus('scheduled')),
          subText: 'Programmé(s)',
          variantClass: 'is-state-scheduled',
        },
        {
          status: 'live',
          title: 'En direct',
          dotColor: '#8B928D',
          matchId: activeHero.id,
          mainText: '0',
          subText: 'Flux désactivé',
          variantClass: 'is-state-suspended',
        },
        {
          status: 'finished',
          title: 'Terminé',
          dotColor: '#0EA652',
          matchId: firstByStatus('finished')?.id ?? activeHero.id,
          mainText: String(countByStatus('finished')),
          subText: 'Score final validé',
          variantClass: 'is-state-finished',
        },
        {
          status: 'postponed',
          title: 'Reporté',
          dotColor: '#F27D16',
          matchId: firstByStatus('postponed')?.id ?? activeHero.id,
          mainText: String(countByStatus('postponed')),
          subText: 'Reporté(s)',
          variantClass: 'is-state-postponed',
        },
        {
          status: 'suspended',
          title: 'Suspendu',
          dotColor: '#8B928D',
          matchId: firstByStatus('suspended')?.id ?? activeHero.id,
          mainText: String(countByStatus('suspended')),
          subText: 'Suspendu(s)',
          variantClass: 'is-state-suspended',
        },
      ]
    : [
        {
          status: 'scheduled',
          title: 'À venir',
          dotColor: '#0EA652',
          matchId: 'san-pedro-rca-j12',
          mainText: '16:00',
          subText: 'Demain',
          variantClass: 'is-state-scheduled',
        },
        {
          status: 'live',
          title: 'En direct',
          dotColor: '#0EA652',
          matchId: 'asec-afad-j12',
          mainText: '2 – 1',
          subText: "67e'",
          variantClass: 'is-state-live',
        },
        {
          status: 'finished',
          title: 'Terminé',
          dotColor: '#8B928D',
          matchId: 'asec-sol-j11',
          mainText: '2 – 1',
          subText: 'Score final',
          variantClass: 'is-state-finished',
        },
        {
          status: 'postponed',
          title: 'Reporté',
          dotColor: '#F27D16',
          matchId: 'lys-sol-j12',
          mainText: 'Reporté',
          subText: 'Nouvelle date à venir',
          variantClass: 'is-state-postponed',
        },
        {
          status: 'suspended',
          title: 'Suspendu',
          dotColor: '#8B928D',
          matchId: 'afad-stade-j12',
          mainText: 'Suspendu',
          subText: 'Décision à venir',
          variantClass: 'is-state-suspended',
        },
      ]

  const list = mergedFixtures.filter((m) => (filterStatus === 'all' ? true : m.status === filterStatus))

  const statesRow = (
    <div className="match-states-grid" aria-label="États des rencontres">
      {fiveStatePreviews.map((st) => {
        const selected = activeHero.id === st.matchId
        return (
          <div key={st.status} className="match-state-slot">
            <div className="match-state-mini-label">
              <span className="dot" style={{ background: st.dotColor }} />
              <span>{st.title}</span>
            </div>

            <button
              type="button"
              className={`match-state-mini ${st.variantClass}${selected ? ' is-selected' : ''}`}
              onClick={() => {
                setSelectedHeroId(st.matchId)
                setFilterStatus(st.status)
              }}
            >
              {st.status === 'scheduled' && (
                <CalendarDays size={18} strokeWidth={2.1} style={{ color: '#0EA652', margin: '0 auto 2px' }} />
              )}

              {st.status === 'postponed' && (
                <span className="match-state-badge-circle is-pause" aria-hidden="true">
                  <span className="pause-bars">
                    <i />
                    <i />
                  </span>
                </span>
              )}

              {st.status === 'suspended' && (
                <span className="match-state-badge-circle is-alert" aria-hidden="true">
                  !
                </span>
              )}

              <strong className={`tabular-nums${st.status === 'finished' ? ' is-muted-dash' : ''}`}>
                {st.mainText}
              </strong>

              <small className={st.status === 'live' ? 'is-live-green' : undefined}>{st.subText}</small>

              {st.status === 'finished' && (
                <span className="match-state-check-badge" aria-hidden="true">
                  <Check size={12} strokeWidth={2.7} />
                </span>
              )}
            </button>
          </div>
        )
      })}
    </div>
  )

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <DataStatusNotice
        status={hasPublishedMatches ? 'official_verified' : 'demo'}
        sectionLabel="Matchs · Calendrier & Résultats"
        detail={
          hasPublishedMatches
            ? `${freshnessSummary ? `${freshnessSummary} · ` : ''}${mergedFixtures.length} rencontre(s) publiée(s) après validation humaine (cache #${snapshot?.cacheVersion ?? 1}). Mode direct désactivé sans flux fiable.`
            : "Les rencontres affichées ici relèvent du jeu de démonstration ; les scores collectés en STAGING restent isolés jusqu'à arbitrage éditorial."
        }
        compact
      />

      {/* REF-08 HERO MATCH LIQUID GLASS + 5 STATUS CARDS (file_000000003fac81f4abe4a1a73e3c0b25~2.jpg) */}
      <MatchHeroLiquidGlass match={activeHero} footerSlot={statesRow} />

      {/* FILTERABLE FIXTURES LIST */}
      <section className="section-card">
        <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <span className="section-kicker">CALENDRIER &amp; RÉSULTATS</span>
            <h2 className="section-title">TOUTES LES RENCONTRES</h2>
          </div>

          <div className="segmented-tabs match-status-filters" role="group" aria-label="Filtrer par statut">
            {(
              [
                ['all', 'Tous'],
                ['live', 'En direct'],
                ['scheduled', 'À venir'],
                ['finished', 'Terminés'],
                ['postponed', 'Reportés'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filterStatus === key}
                className={`segmented-tab${filterStatus === key ? ' is-active' : ''}`}
                onClick={() => setFilterStatus(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div key={filterStatus} className="matches-glass-grid onze-filter-stage">
          {list.map((m, idx) => (
            <div key={m.id} className="onze-stagger-item" style={staggerStyle(idx, 36, 8)}>
              <MatchGlassCard match={m} variant="grid" />
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function WhistleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M5 12.5C5 9.46 7.46 7 10.5 7H19.5C20.33 7 21 7.67 21 8.5V10C21 10.55 20.55 11 20 11H15.2C14.7 13.85 12.2 16 9.2 16C6.88 16 5 14.43 5 12.5Z"
        stroke="#4B5563"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="9.6" cy="11.8" r="1.4" fill="#0EA652" />
      <path d="M12.5 5V3.5M9.5 5.6L8.5 4.2M15.5 5.6L16.5 4.2" stroke="#4B5563" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function RenderMatchStatValue({ raw }: { raw: string }) {
  const trimmed = raw.trim()
  const match = /^(\d+(?:[.,]\d+)?)(%?)$/.exec(trimmed)
  if (!match) return <>{raw}</>
  const numeric = Number(match[1].replace(',', '.'))
  const decimals = match[1].includes('.') || match[1].includes(',') ? 1 : 0
  return <AnimatedNumber value={numeric} decimals={decimals} suffix={match[2]} duration={440} startRatio={0.4} />
}

function MatchComparisonBars({
  bars,
  homeLabel,
  awayLabel,
}: {
  bars: MatchStatComparison[]
  homeLabel: string
  awayLabel: string
}) {
  return (
    <div className="match-compare-wrap">
      <div className="match-compare-teams">
        <span className="match-compare-team is-home">
          <i aria-hidden="true" />
          {homeLabel}
        </span>
        <span className="match-compare-team is-away">
          {awayLabel}
          <i aria-hidden="true" />
        </span>
      </div>

      <div className="match-stat-bars">
        {bars.map((row, idx) => {
          const homePct = Math.max(0, Math.min(100, row.homeRatio))
          const awayPct = 100 - homePct

          return (
            <div key={row.id} className="match-stat-bar-row onze-stagger-item" style={staggerStyle(idx, 30, 8)}>
              <div className="match-stat-bar-head tabular-nums">
                <strong className="is-home">
                  <RenderMatchStatValue raw={row.homeValue} />
                </strong>
                <span>{row.label}</span>
                <strong className="is-away">
                  <RenderMatchStatValue raw={row.awayValue} />
                </strong>
              </div>
              <div className={`match-stat-track${row.isBalancedZero ? ' is-zero' : ''}`}>
                <i className="is-home onze-bar-grow" style={{ width: `${homePct}%` }} />
                <i className="is-away onze-bar-grow" style={{ width: `${awayPct}%` }} />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type MatchDetailTab = 'apercu' | 'compositions' | 'remplacants' | 'stats'

function getDuelRating(
  playerSlug: string | undefined,
  starters: MatchStarter[],
  performance: MatchDemoPerformance,
): number {
  const starter = starters.find((player) => player.playerSlug === playerSlug)
  return starter ? performance.playersById[starter.id]?.rating ?? 7 : 7
}

export function MatchDetailView({ matchId }: { matchId: string }) {
  const { snapshot } = usePublishedOverlay()
  const resolved = resolveMergedMatch(matchId, snapshot)
  const publishedMeta = snapshot?.matches.find((m) => m.id === matchId || m.dedupeKey === matchId) ?? null
  const isPublishedMatch = Boolean(publishedMeta)
  const [activeTab, setActiveTab] = useState<MatchDetailTab>('apercu')

  if (!resolved) {
    return (
      <div className="page-shell match-detail-shell">
        <section className="section-card">
          <h1 className="section-title">Rencontre introuvable ou en attente de validation</h1>
          <p className="text-xs text-[#5C645E] mt-2">
            Ce match n&apos;est pas publié dans le jeu de données officiel validé.
          </p>
        </section>
      </div>
    )
  }

  const match = resolved
  const homeClub = resolveMergedClub(match.homeSlug, snapshot)
  const awayClub = resolveMergedClub(match.awaySlug, snapshot)
  const lineup = getMatchLineup(match)
  const performance = getMatchDemoPerformance(match, lineup)
  const matchStats = getMatchStatsData(match)
  const freshnessSummary = formatFreshnessSummaryFr(snapshot?.freshness)

  return (
    <div className="page-shell match-detail-shell">
      <DataStatusNotice
        status={isPublishedMatch ? 'official_verified' : 'demo'}
        sectionLabel="Fiche de match"
        detail={
          isPublishedMatch
            ? `${freshnessSummary ? `${freshnessSummary} · ` : ''}Score validé publié depuis /administration (source : ${publishedMeta?.source?.toUpperCase() ?? 'STAGING'}). Les compositions, chronologies, possession et xG non fournis restent marqués « Donnée indisponible ».`
            : 'Compositions, chronologie et statistiques détaillées affichées en démonstration ; en mode réel gratuit, les statistiques détaillées non fournies par la source sont marquées « Donnée indisponible ».'
        }
        compact
      />

      <MatchVsHeaderCard
        match={match}
        homeClub={homeClub}
        awayClub={awayClub}
        homeFormation={lineup.homeFormation}
        awayFormation={lineup.awayFormation}
      />

      <div className="match-detail-tabs-wrap">
        <div className="match-detail-tabs" role="tablist" aria-label="Sections du match">
          {(
            [
              ['apercu', 'Aperçu'],
              ['compositions', 'Compositions'],
              ['remplacants', 'Remplaçants'],
              ['stats', 'Stats'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={activeTab === key}
              className={`match-detail-tab${activeTab === key ? ' is-active' : ''}`}
              onClick={() => setActiveTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'apercu' && isPublishedMatch && (
        <section key="apercu-real" className="section-card match-glass-panel onze-tab-stage" aria-label="Aperçu officiel du match">
          <div className="section-header-row" style={{ marginBottom: 14 }}>
            <div>
              <span className="section-kicker">DONNÉES VALIDÉES</span>
              <h2 className="section-title">Informations officielles de la rencontre</h2>
            </div>
          </div>
          <div className="season-stats-grid tabular-nums" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <div className="season-stat-box">
              <label>Score validé</label>
              <strong>
                {match.homeScore !== null && match.awayScore !== null ? `${match.homeScore} – ${match.awayScore}` : 'À venir'}
              </strong>
              <small>{match.statusLabel}</small>
            </div>
            <div className="season-stat-box">
              <label>Journée &amp; Saison</label>
              <strong>J{match.matchday}</strong>
              <small>{match.season}</small>
            </div>
            <div className="season-stat-box">
              <label>Lieu</label>
              <strong style={{ fontSize: 13 }}>{match.venue}</strong>
              <small>{match.dateLabel}</small>
            </div>
            <div className="season-stat-box">
              <label>Source validée</label>
              <strong>{publishedMeta?.source?.toUpperCase() ?? 'STAGING'}</strong>
              <small>Arbitrage humain validé</small>
            </div>
          </div>
          <div className="onze-empty-stat-state" role="status" style={{ marginTop: 14 }}>
            <div>
              <strong>Chronologie détaillée indisponible</strong>
              <p>
                Les minutes de buts, cartons, possession et xG ne sont pas publiés par les sources publiques gratuites
                vérifiées. Aucune donnée fictive n&apos;est affichée.
              </p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'apercu' && !isPublishedMatch && (
        <div key="apercu" className="match-overview-grid onze-tab-stage">
          <section className="section-card match-glass-panel" aria-label="Chronologie du match">
            <div className="section-header-row" style={{ marginBottom: 14 }}>
              <div>
                <span className="section-kicker">TEMPS FORTS</span>
                <h2 className="section-title">Chronologie du match</h2>
              </div>
            </div>

            <div className="match-timeline-list">
              {matchStats.timeline.map((ev, idx) => {
                const isYellow = ev.kind === 'yellow'
                const isAway = ev.team === 'away'
                const minuteTone = isYellow ? '#D97706' : isAway ? '#F27D16' : '#0EA652'

                return (
                  <div key={`${ev.minute}-${idx}`} className="match-timeline-row">
                    <span className="match-timeline-min tabular-nums" style={{ color: minuteTone }}>
                      {ev.minute}
                    </span>

                    <div className="match-timeline-axis" aria-hidden="true">
                      <span
                        className={`match-timeline-dot${isYellow ? ' is-yellow' : isAway ? ' is-away' : ' is-home'}`}
                      />
                      {idx < matchStats.timeline.length - 1 && <span className="match-timeline-line" />}
                    </div>

                    <div className="match-timeline-badge">
                      {isYellow ? (
                        <span className="match-yellow-card-glyph" title="Carton jaune" />
                      ) : (
                        <ClubCrestBadge club={isAway ? awayClub : homeClub} size={26} asecSubtitle="MIMOSAS" />
                      )}
                    </div>

                    <div className="match-timeline-copy">
                      <strong>{ev.title}</strong>
                      <p>
                        {ev.kind === 'goal' && <span className="match-goal-ball" aria-hidden="true">⚽</span>}
                        <span>{ev.detail}</span>
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="section-card match-glass-panel" aria-label="Chiffres clés du match">
            <div className="section-header-row" style={{ marginBottom: 12 }}>
              <div>
                <span className="section-kicker">STATISTIQUES</span>
                <h2 className="section-title">Chiffres clés du match</h2>
              </div>
            </div>

            <MatchComparisonBars
              bars={matchStats.overviewBars}
              homeLabel={match.homeShort}
              awayLabel={match.awayShort}
            />

            <div className="match-referee-box">
              <WhistleIcon />
              <div>
                <span className="match-referee-label">ARBITRE DU MATCH</span>
                <strong className="match-referee-name">
                  {matchStats.referee} • {matchStats.refereeRole}
                </strong>
              </div>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'compositions' && isPublishedMatch && (
        <section key="compositions-real" className="section-card match-glass-panel onze-tab-stage">
          <div className="onze-empty-stat-state" role="status">
            <div>
              <strong>Compositions indisponibles</strong>
              <p>
                Les onze de départ officiels ne sont pas fournis par les sources publiques vérifiées pour cette rencontre.
              </p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'compositions' && !isPublishedMatch && (
        <div key="compositions" className="match-compositions-stack onze-tab-stage">
          <section className="fc-duels-section" aria-label="Duels clés entre joueurs vedettes">
            <div className="section-header-row" style={{ marginBottom: 10 }}>
              <div>
                <h2 className="section-title">DUELS CLÉS • JOUEURS VEDETTES</h2>
              </div>
              <span className="fc-duel-caption">Notes &amp; Forme</span>
            </div>

            <div className="fc-duels-stage">
              <CrystalDuelCard
                player={lineup.keyDuel.home}
                club={homeClub}
                side="home"
                rating={getDuelRating(lineup.keyDuel.home.playerSlug, lineup.homeStarters, performance)}
              />
              <div className="fc-duel-vs-badge" aria-hidden="true">
                <span>VS</span>
              </div>
              <CrystalDuelCard
                player={lineup.keyDuel.away}
                club={awayClub}
                side="away"
                rating={getDuelRating(lineup.keyDuel.away.playerSlug, lineup.awayStarters, performance)}
              />
            </div>
          </section>

          <TacticalPitchVS
            homeClub={homeClub}
            awayClub={awayClub}
            homeDisplayName={match.homeName}
            awayDisplayName={match.awayName}
            lineup={lineup}
            performance={performance}
          />

          <MatchPerformancePanel
            homeClub={homeClub}
            awayClub={awayClub}
            performance={performance}
          />

          <BenchTwoColumns
            homeClub={homeClub}
            awayClub={awayClub}
            homeDisplayName={match.homeName}
            awayDisplayName={match.awayName}
            lineup={lineup}
          />
        </div>
      )}

      {activeTab === 'remplacants' && isPublishedMatch && (
        <section key="remplacants-real" className="section-card match-glass-panel onze-tab-stage">
          <div className="onze-empty-stat-state" role="status">
            <div>
              <strong>Remplaçants indisponibles</strong>
              <p>Les feuilles de match complètes ne sont pas disponibles dans la source vérifiée.</p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'remplacants' && !isPublishedMatch && (
        <div key="remplacants" className="onze-tab-stage">
          <MatchSubstitutesView
            match={match}
            homeClub={homeClub}
            awayClub={awayClub}
            lineup={lineup}
          />
        </div>
      )}

      {activeTab === 'stats' && isPublishedMatch && (
        <section key="stats-real" className="section-card match-glass-panel onze-tab-stage">
          <div className="onze-empty-stat-state" role="status">
            <div>
              <strong>Statistiques avancées indisponibles</strong>
              <p>
                La possession, les tirs, les corners, les fautes et les xG ne sont pas fournis gratuitement par une
                source publique autorisée.
              </p>
            </div>
          </div>
        </section>
      )}

      {activeTab === 'stats' && !isPublishedMatch && (
        <section key="stats" className="section-card match-glass-panel onze-tab-stage" aria-label="Statistiques complètes du match">
          <div className="section-header-row" style={{ marginBottom: 14 }}>
            <div>
              <span className="section-kicker">STATISTIQUES DU MATCH</span>
              <h2 className="section-title">Chiffres clés &amp; Performances</h2>
            </div>
          </div>

          <MatchComparisonBars
            bars={matchStats.fullBars}
            homeLabel={match.homeName.toUpperCase()}
            awayLabel={match.awayName.toUpperCase()}
          />

          <div className="match-stats-footer-grid">
            <div className="match-stats-meta-item">
              <ShieldCheck size={17} />
              <div>
                <small>Arbitre principal</small>
                <strong>
                  {matchStats.referee} • {matchStats.refereeRole}
                </strong>
              </div>
            </div>

            <div className="match-stats-meta-item">
              <Users size={17} />
              <div>
                <small>Affluence</small>
                <strong>{matchStats.attendance}</strong>
              </div>
            </div>

            <div className="match-stats-meta-item">
              <Sparkles size={17} />
              <div>
                <small>Pelouse</small>
                <strong>{matchStats.pitchQuality}</strong>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}


