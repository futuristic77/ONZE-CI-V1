import { Link } from '@tanstack/react-router'
import { AlertCircle, ArrowLeft, ArrowRight, Database, Shield, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { DataStatusNotice } from '@/components/data-status-notice'
import { ClubCrestBadge } from '@/components/onze-visuals'
import { PlayerPortraitWithRating } from '@/components/player-rating-lockup'
import { DEFAULT_SEASON, getDemoPublicPlayers, type PublicPlayerRecord } from '@/lib/player-analytics'
import { buildWatchlistSections, type WatchlistSpotlightEntry } from '@/lib/player-spotlight'
import { usePublishedOverlay } from '@/lib/published-context'
import { adaptPublishedPlayerToPublicRecord } from '@/lib/published-merge'

type WatchlistSourceMode = 'demo' | 'validated'

function PlayerKeyMetrics({ player }: { player: PublicPlayerRecord }) {
  const s = player.seasonStats
  const isGk = player.positionGroup === 'Gardiens'

  if (isGk) {
    return (
      <div className="onze-watchlist-stats tabular-nums">
        <div>
          <small>Matchs</small>
          <strong>{s.appearances !== null ? s.appearances : 'Indisp.'}</strong>
        </div>
        <div>
          <small>Clean sheets</small>
          <strong>{s.cleanSheets !== null ? s.cleanSheets : 'Indisp.'}</strong>
        </div>
        <div>
          <small>Arrêts</small>
          <strong>{s.saves !== null ? s.saves : 'Indisp.'}</strong>
        </div>
      </div>
    )
  }

  return (
    <div className="onze-watchlist-stats tabular-nums">
      <div>
        <small>Matchs</small>
        <strong>{s.appearances !== null ? s.appearances : 'Indisp.'}</strong>
      </div>
      <div>
        <small>Buts</small>
        <strong>{s.goals !== null ? s.goals : 'Indisp.'}</strong>
      </div>
      <div>
        <small>Passes D.</small>
        <strong>
          {s.assists !== null && s.assistsAvailability !== 'unavailable' ? s.assists : 'Indisp.'}
        </strong>
      </div>
    </div>
  )
}

function SixAttributesStrip({ player }: { player: PublicPlayerRecord }) {
  return (
    <div
      className="onze-watchlist-attrs tabular-nums"
      aria-label={
        player.evaluation.attributeSet === 'goalkeeper'
          ? 'Six attributs gardien'
          : 'Six attributs joueur de champ'
      }
    >
      {player.evaluation.attributes.map((attr) => (
        <div key={attr.key} className="onze-watchlist-attr-cell">
          <span>{attr.code}</span>
          <strong>{attr.value !== null ? attr.value : '—'}</strong>
        </div>
      ))}
    </div>
  )
}

function WatchlistEditorialFeature({
  entry,
  variant = 'lead',
}: {
  entry: WatchlistSpotlightEntry
  variant?: 'lead' | 'companion'
}) {
  const { player } = entry

  return (
    <article
      className={`onze-watchlist-entry ${variant === 'lead' ? 'is-lead onze-lg-panel' : 'is-companion'}`}
    >
      <div className="onze-watchlist-entry-top">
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
          size={variant === 'lead' ? 'podium' : 'row'}
        />

        <div className="onze-watchlist-entry-id">
          <span className="section-kicker">{entry.editorialTag}</span>
          <h3>
            <Link to="/joueurs/$playerSlug" params={{ playerSlug: player.slug }}>
              {player.name}
            </Link>
          </h3>
          <div className="onze-watchlist-club-meta">
            <ClubCrestBadge
              club={{
                slug: player.clubSlug,
                name: player.clubName,
                shortName: player.clubShortName,
                primaryColor: player.clubPrimaryColor,
                secondaryColor: player.clubSecondaryColor,
              }}
              size={20}
            />
            <span>{player.clubName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {player.positionLabel} ({player.positionCode})
            </span>
            {player.age !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{player.age} ans</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="onze-watchlist-copy">
        <strong>{entry.headline}</strong>
        <p>{entry.summary}</p>
      </div>

      <SixAttributesStrip player={player} />

      <div className="onze-watchlist-entry-foot">
        <PlayerKeyMetrics player={player} />
        <Link
          to="/joueurs/$playerSlug"
          params={{ playerSlug: player.slug }}
          className="onze-inline-action"
        >
          <span>Voir le profil</span>
          <ArrowRight size={14} />
        </Link>
      </div>
    </article>
  )
}

export function PlayersWatchlistView() {
  const { snapshot } = usePublishedOverlay()
  const [sourceMode, setSourceMode] = useState<WatchlistSourceMode>('demo')
  const userPickedRef = useRef(false)
  const [selectedSeason, setSelectedSeason] = useState<string>(DEFAULT_SEASON)
  const [validatedPlayers, setValidatedPlayers] = useState<PublicPlayerRecord[]>([])
  const [availableSeasons, setAvailableSeasons] = useState<string[]>([DEFAULT_SEASON])
  const [loadingValidated, setLoadingValidated] = useState(true)

  useEffect(() => {
    if (!userPickedRef.current && snapshot && snapshot.players.length > 0) {
      setSourceMode('validated')
    }
  }, [snapshot])

  useEffect(() => {
    let cancelled = false
    setLoadingValidated(true)
    fetch(`/api/players?season=${encodeURIComponent(selectedSeason)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.ok) {
          setValidatedPlayers(Array.isArray(data.players) ? data.players : [])
          if (Array.isArray(data.availableSeasons) && data.availableSeasons.length > 0) {
            setAvailableSeasons(data.availableSeasons)
          }
        }
      })
      .catch(() => {
        if (!cancelled) setValidatedPlayers([])
      })
      .finally(() => {
        if (!cancelled) setLoadingValidated(false)
      })
    return () => {
      cancelled = true
    }
  }, [selectedSeason])

  const demoPlayers = useMemo(() => getDemoPublicPlayers(selectedSeason), [selectedSeason])
  const publishedPool = useMemo(() => {
    if (!snapshot || snapshot.players.length === 0) return []
    return snapshot.players.map((p) => adaptPublishedPlayerToPublicRecord(p, snapshot))
  }, [snapshot])
  const activePool =
    sourceMode === 'demo'
      ? demoPlayers
      : publishedPool.length > 0
        ? publishedPool
        : validatedPlayers

  const watchlist = useMemo(
    () => buildWatchlistSections(activePool, { season: selectedSeason }),
    [activePool, selectedSeason],
  )

  return (
    <div className="page-shell onze-watchlist-page">
      {/* Navigation retour vers l'accueil + sélecteurs */}
      <div className="onze-watchlist-topbar">
        <Link to="/" className="btn-outline-clean" style={{ minHeight: 40, padding: '0 14px', fontSize: 12.5 }}>
          <ArrowLeft size={15} />
          <span>Retour à l&apos;accueil</span>
        </Link>

        <div className="onze-hub-filters">
          <label className="onze-select-wrap">
            <span className="sr-only">Saison</span>
            <select
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              aria-label="Sélectionner la saison"
            >
              {availableSeasons.map((s) => (
                <option key={s} value={s}>
                  Saison {s}
                </option>
              ))}
            </select>
          </label>

          <div className="onze-source-switch" role="group" aria-label="Origine des données">
            <button
              type="button"
              className={sourceMode === 'demo' ? 'is-active' : ''}
              aria-pressed={sourceMode === 'demo'}
              onClick={() => {
                userPickedRef.current = true
                setSourceMode('demo')
              }}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>Démonstration ({demoPlayers.length})</span>
            </button>
            <button
              type="button"
              className={sourceMode === 'validated' ? 'is-active' : ''}
              aria-pressed={sourceMode === 'validated'}
              onClick={() => {
                userPickedRef.current = true
                setSourceMode('validated')
              }}
            >
              <Database size={13} aria-hidden="true" />
              <span>Données validées ({Math.max(validatedPlayers.length, publishedPool.length)})</span>
            </button>
          </div>
        </div>
      </div>

      {/* En-tête éditorial ONZE CI */}
      <section className="onze-players-hero onze-lg-panel" aria-labelledby="watchlist-page-title">
        <div className="onze-players-hero-main">
          <div>
            <span className="section-kicker">SÉLECTION ÉDITORIALE ONZE CI · SAISON {selectedSeason}</span>
            <h1 id="watchlist-page-title" className="onze-players-title">
              Joueurs à suivre
            </h1>
            <p className="onze-players-lead">
              Les profils qui marquent la saison de Ligue 1 ivoirienne : joueurs confirmés, cadres tactiques,
              gardiens décisifs et révélations à l&apos;âge vérifié.
            </p>
          </div>
        </div>

        {sourceMode === 'demo' ? (
          <DataStatusNotice
            status="demo"
            sectionLabel={`Joueurs à suivre · ${demoPlayers.length} fiches`}
            detail="Cette sélection éditoriale utilise les fiches et portraits illustratifs de démonstration ONZE CI et reste strictement séparée des données officielles."
          />
        ) : (
          <DataStatusNotice
            status="official_verified"
            sectionLabel={`Joueurs à suivre · ${validatedPlayers.length} fiche(s) validée(s)`}
            detail="Uniquement les fiches vérifiées via /api/players (aucune donnée fictive ni catégorie « jeune talent » sans âge vérifié)."
          />
        )}

        {watchlist.sections.length > 0 && (
          <nav className="onze-watchlist-anchors" aria-label="Aller à une catégorie">
            {watchlist.headline && <a href="#spotlight-headline">À la une</a>}
            {watchlist.sections.map((sec) => (
              <a key={sec.id} href={`#watchlist-${sec.id}`}>
                {sec.title}
              </a>
            ))}
          </nav>
        )}
      </section>

      {sourceMode === 'validated' && loadingValidated && (
        <div className="onze-loading-strip" role="status">
          Chargement des fiches validées pour la saison {selectedSeason}…
        </div>
      )}

      {!loadingValidated && !watchlist.headline && watchlist.sections.length === 0 && (
        <section className="onze-empty-stat-state" role="status">
          <AlertCircle size={18} className="shrink-0 text-[#B45309]" />
          <div>
            <strong>Aucune fiche validée disponible pour cette saison</strong>
            <p>
              Les joueurs en quarantaine ou non vérifiés ne sont pas publiés dans « Joueurs à suivre ». Activez le mode
              « Démonstration » ci-dessus pour explorer l&apos;expérience éditoriale complète.
            </p>
          </div>
        </section>
      )}

      {/* 1. JOUEUR À LA UNE — Grande composition éditoriale asymétrique */}
      {watchlist.headline && (
        <section id="spotlight-headline" className="onze-watchlist-hero onze-lg-panel" aria-labelledby="headline-player-name">
          <div className="onze-watchlist-hero-visual">
            <PlayerPortraitWithRating
              playerId={watchlist.headline.player.id}
              playerSlug={watchlist.headline.player.slug}
              name={watchlist.headline.player.name}
              firstName={watchlist.headline.player.firstName}
              lastName={watchlist.headline.player.lastName}
              portraitUrl={watchlist.headline.player.portraitUrl}
              overall={watchlist.headline.player.evaluation.overall}
              evaluationStatus={watchlist.headline.player.evaluation.status}
              clubPrimaryColor={watchlist.headline.player.clubPrimaryColor}
              size="hero"
            />
          </div>

          <div className="onze-watchlist-hero-body">
            <span className="section-kicker" style={{ color: '#0EA652' }}>
              {watchlist.headline.editorialTag} · SAISON {watchlist.headline.player.season}
            </span>
            <h2 id="headline-player-name" className="onze-watchlist-hero-name">
              {watchlist.headline.player.name}
            </h2>

            <div className="onze-watchlist-club-meta">
              <ClubCrestBadge
                club={{
                  slug: watchlist.headline.player.clubSlug,
                  name: watchlist.headline.player.clubName,
                  shortName: watchlist.headline.player.clubShortName,
                  primaryColor: watchlist.headline.player.clubPrimaryColor,
                  secondaryColor: watchlist.headline.player.clubSecondaryColor,
                }}
                size={24}
              />
              <span>{watchlist.headline.player.clubName}</span>
              <span aria-hidden="true">·</span>
              <span>
                {watchlist.headline.player.positionLabel} ({watchlist.headline.player.positionCode})
              </span>
              {watchlist.headline.player.age !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{watchlist.headline.player.age} ans</span>
                </>
              )}
            </div>

            <p className="onze-watchlist-hero-headline">{watchlist.headline.headline}</p>
            <p className="onze-watchlist-hero-summary">{watchlist.headline.summary}</p>

            <SixAttributesStrip player={watchlist.headline.player} />

            <div className="onze-watchlist-hero-actions">
              <PlayerKeyMetrics player={watchlist.headline.player} />
              <Link
                to="/joueurs/$playerSlug"
                params={{ playerSlug: watchlist.headline.player.slug }}
                className="btn-green"
              >
                <span>Découvrir son profil complet</span>
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* 2. CATÉGORIES ÉDITORIALES COMPLÉMENTAIRES */}
      {watchlist.sections.map((section, idx) => {
        const leadEntry = section.items[0]
        const companions = section.items.slice(1)
        const reverseLayout = idx % 2 === 1

        return (
          <section
            key={section.id}
            id={`watchlist-${section.id}`}
            className="onze-section-band onze-watchlist-section"
            aria-labelledby={`watchlist-heading-${section.id}`}
          >
            <div className="onze-section-head">
              <div>
                <span className="section-kicker">{section.kicker}</span>
                <h2 id={`watchlist-heading-${section.id}`} className="onze-editorial-h2">
                  {section.title}
                </h2>
                <p className="onze-methodology-note">{section.description}</p>
              </div>
            </div>

            <div className={`onze-watchlist-layout${reverseLayout ? ' is-reversed' : ''}`}>
              {leadEntry && <WatchlistEditorialFeature entry={leadEntry} variant="lead" />}

              {companions.length > 0 && (
                <div className="onze-watchlist-companions">
                  {companions.map((entry) => (
                    <WatchlistEditorialFeature
                      key={`${section.id}-${entry.player.slug}`}
                      entry={entry}
                      variant="companion"
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
