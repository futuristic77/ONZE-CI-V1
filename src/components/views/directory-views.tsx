import { Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, Check, Database, MapPin, Palette, ShieldCheck, Sparkles, Users } from 'lucide-react'
import { useState } from 'react'
import { ClubCrestBadge, NoteRing } from '@/components/onze-visuals'
import { CARD_FAMILY_LABELS, OnzePlayerCard } from '@/components/player-card'
import { CLUBS, FIXTURES, PLAYERS, getClubBySlug, getPlayerThumbnailUrl, isSupabaseConfigured, type PaletteMode } from '@/lib/onze-data'

export function ClubsDirectoryView() {
  const [cityFilter, setCityFilter] = useState<'all' | 'abidjan' | 'regions'>('all')
  const list = CLUBS.filter((c) => {
    if (cityFilter === 'abidjan') return c.city.toLowerCase().includes('abidjan')
    if (cityFilter === 'regions') return !c.city.toLowerCase().includes('abidjan')
    return true
  })

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="standings-hero-surface onze-ribbons-bg">
        <div className="standings-hero-top">
          <div>
            <span className="section-kicker">LIGUE 1 LONACI · CÔTE D&apos;IVOIRE</span>
            <h1 className="standings-hero-title">Les clubs</h1>
            <p className="standings-hero-sub">Identité, stades, palmarès et effectifs du championnat ivoirien.</p>
          </div>
          <div className="segmented-tabs" role="group" aria-label="Filtrer les clubs par région">
            {(
              [
                ['all', 'Tous les clubs'],
                ['abidjan', 'Abidjan'],
                ['regions', 'Régions'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`segmented-tab${cityFilter === k ? ' is-active' : ''}`}
                aria-pressed={cityFilter === k}
                onClick={() => setCityFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
        {list.map((club) => (
          <Link
            key={club.id}
            to="/clubs/$clubSlug"
            params={{ clubSlug: club.slug }}
            className="section-card liquid-glass"
            style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16 }}
          >
            <ClubCrestBadge club={club} size={52} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ display: 'block', fontSize: 15, fontFamily: 'var(--font-display)' }}>{club.name}</strong>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, color: '#5C645E', marginTop: 3 }}>
                <MapPin size={12} style={{ color: '#00A651' }} /> {club.city}
              </span>
              <span className="tabular-nums" style={{ display: 'block', fontSize: 11.5, marginTop: 6, fontWeight: 700 }}>
                {club.rank === 1 ? '1er' : `${club.rank}e`} · {club.points} pts ·{' '}
                <span style={{ color: '#5C645E', fontWeight: 500 }}>Fondé en {club.founded}</span>
              </span>
            </div>
            <ArrowUpRight size={17} style={{ color: '#5C645E' }} />
          </Link>
        ))}
      </div>
    </div>
  )
}

export function PlayersDirectoryView() {
  const [posFilter, setPosFilter] = useState<'Tous' | 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'>('Tous')
  const spotlight = PLAYERS[0]
  const spotlightClub = getClubBySlug(spotlight.clubSlug)
  const list = PLAYERS.filter((p) => (posFilter === 'Tous' ? true : p.positionGroup === posFilter))

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="player-hero-desktop">
        <div className="player-hero-portrait">
          <img
            src={spotlight.portraitUrl ?? ''}
            alt={spotlight.name}
            width={531}
            height={540}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="player-hero-bio">
          <span className="section-kicker">JOUEUR À SUIVRE · {spotlightClub.name.toUpperCase()}</span>
          <h1>{spotlight.name}</h1>
          <p className="player-hero-role">
            {spotlight.positionLabel} · N°{spotlight.shirtNumber} · {spotlight.international}
          </p>
          <div style={{ marginBottom: 18 }}>
            <Link to="/joueurs/$playerSlug" params={{ playerSlug: spotlight.slug }} className="btn-green">
              <span>Voir son profil complet</span>
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>
        <NoteRing score={spotlight.rating} />
      </section>

      <section className="section-card">
        <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <span className="section-kicker">LIGUE 1 LONACI · SAISON 2026/27</span>
            <h2 className="section-title">LES TALENTS DU CHAMPIONNAT</h2>
          </div>

          <div className="segmented-tabs player-position-filter" role="group" aria-label="Filtrer les joueurs par poste">
            {(['Tous', 'Gardiens', 'Défenseurs', 'Milieux', 'Attaquants'] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                className={`segmented-tab${posFilter === pos ? ' is-active' : ''}`}
                aria-pressed={posFilter === pos}
                onClick={() => setPosFilter(pos)}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {list.map((player) => {
            const pClub = getClubBySlug(player.clubSlug)
            const thumbnailUrl = getPlayerThumbnailUrl(player.portraitUrl)
            return (
              <Link
                key={player.id}
                to="/joueurs/$playerSlug"
                params={{ playerSlug: player.slug }}
                className="editorial-mini-card"
                style={{ gridTemplateColumns: '50px minmax(0, 1fr) auto', padding: '10px 12px' }}
              >
                <div className="squad-mini-avatar" style={{ margin: 0, width: 48, height: 48 }}>
                  {thumbnailUrl ? (
                    <img
                      src={thumbnailUrl}
                      alt={player.name}
                      width={120}
                      height={122}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span>
                      {player.firstName[0]}
                      {player.lastName[0]}
                    </span>
                  )}
                </div>
                <div style={{ minWidth: 0 }}>
                  <h4>{player.name}</h4>
                  <p>
                    {player.positionCode} · {pClub.shortName}
                  </p>
                </div>
                <span className="rating-pill-green tabular-nums" style={{ height: 26, minWidth: 30, fontSize: 12 }}>
                  {player.rating}
                </span>
              </Link>
            )
          })}
        </div>
      </section>
    </div>
  )
}

export function CardsShowcaseView() {
  const [selectedPlayerSlug, setSelectedPlayerSlug] = useState(PLAYERS[0].slug)
  const [paletteMode, setPaletteMode] = useState<PaletteMode>('onze')

  const player = PLAYERS.find((p) => p.slug === selectedPlayerSlug) ?? PLAYERS[0]
  const club = getClubBySlug(player.clubSlug)

  return (
    <div className="page-shell cards-showcase-shell w-full max-w-full overflow-x-hidden min-w-0 box-border px-3 md:px-6 flex flex-col gap-3 md:gap-4">
      <section className="standings-hero-surface onze-ribbons-bg w-full max-w-full min-w-0">
        <div className="standings-hero-top min-w-0">
          <div className="min-w-0">
            <span className="section-kicker">
              <Sparkles size={14} style={{ color: '#F57C00' }} /> STUDIO CARTES ONZE CI · 5 FAMILLES ARCHITECTURALES
            </span>
            <h1 className="standings-hero-title">Cartes Joueurs ONZE CI</h1>
            <p className="standings-hero-sub">
              Cinq silhouettes géométriques distinctes avec relief SVG, intégration portrait transparente et adaptation chromatique.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 items-center mt-4 w-full max-w-full min-w-0">
          <div className="segmented-tabs max-w-full flex-wrap min-w-0" aria-label="Choisir un joueur">
            {PLAYERS.slice(0, 4).map((p) => (
              <button
                key={p.slug}
                type="button"
                className={`segmented-tab${selectedPlayerSlug === p.slug ? ' is-active' : ''}`}
                onClick={() => setSelectedPlayerSlug(p.slug)}
              >
                {p.name}
              </button>
            ))}
          </div>

          <div className="segmented-tabs max-w-full flex-wrap min-w-0" aria-label="Adaptation chromatique">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, paddingInline: 10, fontSize: 11, fontWeight: 700, color: '#5C645E' }}>
              <Palette size={13} /> Palette
            </span>
            {(
              [
                ['onze', 'ONZE CI'],
                ['club', 'Club'],
                ['kit', 'Maillot'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={`segmented-tab${paletteMode === mode ? ' is-active' : ''}`}
                onClick={() => setPaletteMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="section-card cards-showcase-panel w-full max-w-full overflow-hidden min-w-0 box-border p-3 md:p-5">
        <div className="cards-5-carousel cards-plus-grid grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4 w-full max-w-full min-w-0">
          {player.cards.map((card) => (
            <Link
              key={card.family}
              to="/joueurs/$playerSlug"
              params={{ playerSlug: player.slug }}
              className="crystal-fc-link flex flex-col items-center gap-1.5 w-full max-w-full min-w-0 box-border"
            >
              <OnzePlayerCard
                family={card.family}
                rating={card.rating}
                position={card.position}
                playerName={player.name}
                imageUrl={card.imageUrl}
                club={club}
                shirtNumber={player.shirtNumber}
                stats={player.radar}
                paletteMode={paletteMode}
              />
              <span className="text-[10px] font-semibold tracking-wider uppercase text-[#5C645E] text-center truncate max-w-full">
                {CARD_FAMILY_LABELS[card.family]}
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}

export function SearchResultsView({ query }: { query: string }) {
  const q = query.trim().toLowerCase()
  const clubResults = CLUBS.filter((c) => !q || c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q))
  const playerResults = PLAYERS.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.clubName.toLowerCase().includes(q) || p.positionLabel.toLowerCase().includes(q),
  )
  const matchResults = FIXTURES.filter(
    (m) => !q || m.homeName.toLowerCase().includes(q) || m.awayName.toLowerCase().includes(q) || m.venue.toLowerCase().includes(q),
  )

  return (
    <div className="page-shell" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="section-card">
        <div className="section-header-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <span className="section-kicker">RECHERCHE ONZE CI</span>
            <h1 className="section-title" style={{ fontSize: 20 }}>
              {query ? `Résultats pour « ${query} »` : 'Explorer clubs, joueurs et matchs'}
            </h1>
          </div>
          <span className="club-position-pill tabular-nums">
            {clubResults.length + playerResults.length + matchResults.length} RÉSULTATS
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {clubResults.map((c) => (
            <Link key={c.id} to="/clubs/$clubSlug" params={{ clubSlug: c.slug }} className="editorial-mini-card" style={{ gridTemplateColumns: '44px minmax(0, 1fr) auto' }}>
              <ClubCrestBadge club={c} size={36} />
              <div style={{ minWidth: 0 }}>
                <h4>{c.name}</h4>
                <p>Club · {c.city}</p>
              </div>
              <ArrowUpRight size={16} style={{ color: '#00A651' }} />
            </Link>
          ))}
          {playerResults.map((p) => {
            const thumbnailUrl = getPlayerThumbnailUrl(p.portraitUrl)
            return (
            <Link key={p.id} to="/joueurs/$playerSlug" params={{ playerSlug: p.slug }} className="editorial-mini-card" style={{ gridTemplateColumns: '44px minmax(0, 1fr) auto' }}>
              <div className="squad-mini-avatar" style={{ margin: 0, width: 38, height: 38 }}>
                {thumbnailUrl ? (
                  <img
                    src={thumbnailUrl}
                    alt={p.name}
                    width={120}
                    height={122}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Users size={16} />
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <h4>{p.name}</h4>
                <p>
                  {p.positionLabel} · {p.clubName}
                </p>
              </div>
              <span className="rating-pill-green tabular-nums">{p.rating}</span>
            </Link>
            )
          })}
          {matchResults.map((m) => (
            <Link key={m.id} to="/matchs/$matchId" params={{ matchId: m.id }} className="editorial-mini-card" style={{ gridTemplateColumns: 'minmax(0, 1fr) auto' }}>
              <div style={{ minWidth: 0 }}>
                <h4>
                  {m.homeName} vs {m.awayName}
                </h4>
                <p>
                  {m.competition} · {m.dateLabel} · {m.venue}
                </p>
              </div>
              <ArrowUpRight size={16} style={{ color: '#F57C00' }} />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}

export function AdminSafeView() {
  const supabaseReady = isSupabaseConfigured()

  return (
    <div className="page-shell">
      <section className="section-card liquid-glass" style={{ maxWidth: 720, padding: 28 }}>
        <div
          style={{
            display: 'grid',
            placeItems: 'center',
            width: 48,
            height: 48,
            borderRadius: 12,
            background: 'rgba(0, 166, 81, 0.12)',
            color: '#00A651',
            marginBottom: 16,
          }}
        >
          <ShieldCheck size={24} />
        </div>
        <span className="section-kicker">ADMINISTRATION · EN PRÉPARATION</span>
        <h1 className="section-title" style={{ fontSize: 26, marginTop: 6, marginBottom: 10 }}>
          Espace administration indisponible.
        </h1>
        <p style={{ margin: '0 0 18px', color: '#5C645E', fontSize: 13.5, lineHeight: 1.65 }}>
          Cette route est actuellement en lecture seule. L&apos;authentification et les rôles côté serveur devront être
          configurés avant d&apos;exposer des outils éditoriaux ou des opérations d&apos;écriture.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <span className="club-meta-chip">
            <Check size={14} /> Aucune écriture exposée
          </span>
          <span className="club-meta-chip">
            <Database size={14} /> Variables Supabase : {supabaseReady ? 'Présentes' : 'En attente'}
          </span>
          <span className="club-meta-chip">
            <ShieldCheck size={14} /> Authentification à implémenter
          </span>
        </div>
      </section>
    </div>
  )
}
