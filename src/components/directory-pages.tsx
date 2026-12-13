import { Link } from '@tanstack/react-router'
import { ArrowRight, MapPin, Shield, UserRound } from 'lucide-react'
import { ClubProfilePage, ClubsDirectory } from '@/components/club-profile-page'
import { allDemoPlayers, demoClubsById, demoClubsBySlug, demoPlayersBySlug, getClubForPlayer } from '@/lib/demo-football'

export function ClubsPage() {
  return <ClubsDirectory />
}

export function ClubDetailPage({ clubSlug }: { clubSlug: string }) {
  return <ClubProfilePage clubSlug={clubSlug} />
}

export function PlayersPage() {
  return <main className="club-directory player-directory">
    <div className="club-demo-notice"><Shield aria-hidden="true" size={15} /> Profils fictifs de démonstration · aucune donnée officielle</div>
    <header className="club-directory-heading"><p className="eyebrow">RÉFÉRENTIEL DES JOUEURS</p><h1>Les joueurs<span>.</span></h1><p>Profils de démonstration reliés à leur club et à leur effectif de saison.</p></header>
    <div className="club-roster player-directory-roster">{allDemoPlayers.map((player) => {
      const club = getClubForPlayer(player)
      return <Link key={player.id} to="/joueurs/$playerSlug" params={{ playerSlug: player.slug }} className="club-player-row"><span className="club-player-number">{String(player.number).padStart(2, '0')}</span><img src="/placeholder-user.jpg" alt="Portrait fictif de démonstration" /><span className="club-player-name"><strong>{player.name}</strong><small>{player.position} · {player.nationality}</small></span>{club && <span className="player-club-link" onClick={(event) => event.stopPropagation()}>{club.shortName}</span>}<ArrowRight aria-hidden="true" size={16} /></Link>
    })}</div>
  </main>
}

export function PlayerDetailPage({ playerSlug }: { playerSlug: string }) {
  const player = demoPlayersBySlug[playerSlug]
  const club = player ? demoClubsById[player.clubId] : undefined
  const clubRecord = club ? demoClubsBySlug[club.slug] : undefined
  if (!player || !club || !clubRecord) return <main className="club-profile club-not-found"><p className="eyebrow">FICHE JOUEUR</p><h1>Profil introuvable.</h1><p>Ce profil n’existe pas dans le jeu de données de démonstration.</p><Link to="/joueurs" className="club-inline-link">Explorer les joueurs <ArrowRight aria-hidden="true" size={16} /></Link></main>
  return <main className="club-profile player-profile" style={{ '--club-accent': club.accent } as React.CSSProperties}>
    <div className="club-demo-notice"><Shield aria-hidden="true" size={15} /> Profil fictif de démonstration · aucune donnée officielle</div>
    <header className="player-profile-hero"><img src="/placeholder-user.jpg" alt="Portrait fictif de démonstration" /><div><p className="eyebrow">FICHE JOUEUR · DÉMO</p><h1>{player.name}</h1><p>{player.position} · Maillot n° {player.number}</p><span>{player.status}</span></div></header>
    <section className="club-panel player-profile-card"><p className="eyebrow">IDENTITÉ SPORTIVE</p><dl><div><dt>Nationalité</dt><dd>{player.nationality}</dd></div><div><dt>Poste</dt><dd>{player.position}</dd></div><div><dt>Statut</dt><dd>{player.status}</dd></div><div><dt>Statistiques</dt><dd>Non disponibles · jeu de démonstration</dd></div></dl></section>
    <section className="club-panel player-current-club"><p className="eyebrow">CLUB ACTUEL · FICHE DÉMO</p><Link to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="player-current-club-link"><span className="player-club-crest" style={{ '--club-accent': club.accent } as React.CSSProperties}>{club.crestLabel}</span><span><strong>{club.name}</strong><small><MapPin aria-hidden="true" size={13} />{club.city}</small></span><ArrowRight aria-hidden="true" size={17} /></Link><Link to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} hash="squad" className="club-inline-link">Retrouver dans l’effectif <ArrowRight aria-hidden="true" size={15} /></Link></section>
    <Link to="/joueurs" className="club-inline-link">Retour aux joueurs <ArrowRight aria-hidden="true" size={15} /></Link>
  </main>
}
