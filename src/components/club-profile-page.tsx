import { Link } from '@tanstack/react-router'
import { Activity, ArrowRight, CalendarDays, ChevronRight, CircleHelp, MapPin, Shield, ShieldCheck, Trophy, UsersRound } from 'lucide-react'
import { demoClubRecords, demoClubsBySlug, getMatchClubs, type ClubDemoRecord, type DemoMatch } from '@/lib/demo-football'

const sections = [
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'squad', label: 'Effectif' },
  { id: 'fixtures', label: 'Matchs' },
  { id: 'standings', label: 'Classement' },
  { id: 'statistics', label: 'Statistiques' },
  { id: 'news', label: 'Actualités' },
]

function DemoNotice({ compact = false }: { compact?: boolean }) {
  return <p className={`club-demo-notice${compact ? ' is-compact' : ''}`}><ShieldCheck aria-hidden="true" size={15} /> Données de démonstration fictives · aucune donnée officielle</p>
}

function ClubCrest({ record, large = false }: { record: ClubDemoRecord; large?: boolean }) {
  return <span className={`club-profile-crest${large ? ' is-large' : ''}`} style={{ '--club-accent': record.club.accent } as React.CSSProperties} aria-label={`Écusson de démonstration ${record.club.name}`}><Shield aria-hidden="true" /><b>{record.club.crestLabel}</b></span>
}

function MatchRow({ match, clubId }: { match: DemoMatch; clubId: string }) {
  const { home, away } = getMatchClubs(match)
  const scheduled = match.status === 'scheduled'
  const live = match.status === 'live'
  const isHome = match.homeClubId === clubId
  return (
    <Link to="/matchs/$matchId" params={{ matchId: match.id }} className="club-fixture-row">
      <span className={`club-match-state${live ? ' is-live' : scheduled ? ' is-upcoming' : ''}`}>{live ? 'En cours · démo' : scheduled ? 'À venir · démo' : 'Terminé · démo'}</span>
      <span className="club-fixture-detail"><span className="club-fixture-date">{new Date(match.kickoff).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })} · {match.competition}</span><strong>{home.shortName} <span>—</span> {away.shortName}</strong></span>
      <span className="club-fixture-score">{scheduled ? '—' : `${match.homeScore} : ${match.awayScore}`}<small>{isHome ? 'Domicile' : 'Extérieur'}</small></span>
      <ChevronRight aria-hidden="true" size={16} />
    </Link>
  )
}

function StandingsPreview({ record }: { record: ClubDemoRecord }) {
  const { standing } = record
  if (!standing) return <p className="club-empty-line">Aucun classement disponible.</p>
  return <div className="club-standing-preview"><span className="club-standing-rank">{String(standing.position).padStart(2, '0')}</span><div><strong>Position de démonstration</strong><span>{standing.played} matchs · {standing.won} V · {standing.drawn} N · {standing.lost} D</span></div><span className="club-standing-goals">{standing.goalsFor}–{standing.goalsAgainst}<small>Buts</small></span></div>
}

function ClubStats({ record }: { record: ClubDemoRecord }) {
  const { standing } = record
  if (!standing) return <p className="club-empty-line">Les statistiques s’afficheront quand une source confirmée sera disponible.</p>
  const stats = [
    ['Joués', standing.played], ['Victoires', standing.won], ['Nuls', standing.drawn], ['Défaites', standing.lost],
    ['Buts marqués', standing.goalsFor], ['Buts encaissés', standing.goalsAgainst], ['Différence', standing.goalsFor - standing.goalsAgainst], ['Position', standing.position],
  ]
  return <div className="club-stats-grid">{stats.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
}

function FeaturedPlayer({ player }: { player: ClubDemoRecord['players'][number] }) {
  return <Link to="/joueurs/$playerSlug" params={{ playerSlug: player.slug }} className="club-featured-player"><img src="/placeholder-user.jpg" alt="Portrait fictif de démonstration" /><span><small>JOUEUR DISTINGUÉ · DÉMO</small><strong>{player.name}</strong><span>{player.position} · N° {player.number}</span></span><ArrowRight aria-hidden="true" size={16} /></Link>
}

function ClubRoster({ record }: { record: ClubDemoRecord }) {
  if (record.players.length === 0) return <p className="club-empty-line">Aucun joueur renseigné pour cette fiche.</p>
  return <div className="club-roster">{record.players.map((player) => <Link key={player.id} to="/joueurs/$playerSlug" params={{ playerSlug: player.slug }} className="club-player-row"><span className="club-player-number">{String(player.number).padStart(2, '0')}</span><img src="/placeholder-user.jpg" alt="Portrait fictif de démonstration" /><span className="club-player-name"><strong>{player.name}</strong><small>{player.position} · {player.nationality}</small></span><span className="club-player-status">Démo</span><ChevronRight aria-hidden="true" size={16} /></Link>)}</div>
}

function ClubNews({ record }: { record: ClubDemoRecord }) {
  if (record.news.length === 0) return <div className="club-news-empty"><CircleHelp aria-hidden="true" size={18} /><p>Aucune actualité reliée à ce club.</p><span>Les articles apparaîtront après publication éditoriale vérifiée.</span></div>
  return <ul className="club-news-list">{record.news.map((story) => <li key={story}>{story}</li>)}</ul>
}

export function ClubsDirectory() {
  return <main className="club-directory">
    <DemoNotice />
    <header className="club-directory-heading"><p className="eyebrow">RÉFÉRENTIEL DES CLUBS</p><h1>Les clubs<span>.</span></h1><p>Parcourez les fiches de démonstration et leurs connexions avec les effectifs, matchs et compétitions.</p></header>
    <div className="club-directory-grid">{demoClubRecords.map((record) => <Link key={record.club.id} to="/clubs/$clubSlug" params={{ clubSlug: record.club.slug }} className="club-directory-card" style={{ '--club-accent': record.club.accent } as React.CSSProperties}><div className="club-directory-art"><ClubCrest record={record} /><span>FICHE DÉMO</span></div><div className="club-directory-card-info"><div><h2>{record.club.name}</h2><span><MapPin aria-hidden="true" size={13} />{record.club.city}</span></div><ArrowRight aria-hidden="true" size={17} /></div><p>{record.club.competition}</p></Link>)}</div>
  </main>
}

export function ClubProfilePage({ clubSlug }: { clubSlug: string }) {
  const record = demoClubsBySlug[clubSlug]
  if (!record) return <main className="club-profile club-not-found"><DemoNotice /><p className="eyebrow">FICHE CLUB</p><h1>Club introuvable.</h1><p>Cette fiche n’existe pas dans le jeu de données de démonstration.</p><Link to="/clubs" className="club-inline-link">Explorer les clubs <ArrowRight aria-hidden="true" size={16} /></Link></main>
  const { club } = record
  const featuredPlayers = record.players.filter((player) => player.standout).slice(0, 2)
  return <main className="club-profile" style={{ '--club-accent': club.accent } as React.CSSProperties}>
    <DemoNotice />
    <header className="club-profile-hero">
      <div className="club-profile-hero-copy"><p className="eyebrow">FICHE CLUB <span>·</span> {club.competition}</p><h1>{club.name}</h1><p className="club-profile-summary">{club.description}</p><div className="club-profile-meta"><span><MapPin aria-hidden="true" size={15} />{club.city}</span><span>{club.colors.join(' · ')}</span><span>{club.founded ? `Fondé en ${club.founded}` : 'Fondation non renseignée'}</span></div><span className="club-profile-status"><ShieldCheck aria-hidden="true" size={15} />{club.status}</span></div>
      <div className="club-profile-emblem"><ClubCrest record={record} large /><span>ÉCUSSON<br />DE DÉMONSTRATION</span></div>
      <nav className="club-profile-nav" aria-label="Navigation de la fiche club">{sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.label}</a>)}</nav>
    </header>
    <section className="club-overview section-anchor" id="overview" aria-labelledby="overview-title"><div className="club-section-heading"><div><p className="eyebrow">LA FICHE</p><h2 id="overview-title">Repères du club</h2></div><span className="club-demo-tag">DÉMO</span></div><p className="club-overview-copy">{club.description}</p><div className="club-overview-bottom"><span><Trophy aria-hidden="true" size={16} />{club.competition}</span><Link to="/competition" className="club-inline-link">Voir la compétition <ArrowRight aria-hidden="true" size={15} /></Link></div></section>
    <div className="club-content-grid">
      <section className="club-panel section-anchor" id="fixtures" aria-labelledby="fixtures-title"><div className="club-section-heading"><div><p className="eyebrow">CALENDRIER & RÉSULTATS</p><h2 id="fixtures-title"><CalendarDays aria-hidden="true" size={19} /> Matchs du club</h2></div><Link to="/matchs" className="club-panel-link">Tous les matchs <ArrowRight aria-hidden="true" size={14} /></Link></div><div className="club-fixtures">{record.matches.length ? record.matches.map((match) => <MatchRow key={match.id} match={match} clubId={club.id} />) : <p className="club-empty-line">Aucun match renseigné.</p>}</div></section>
      <section className="club-panel section-anchor" id="standings" aria-labelledby="standings-title"><div className="club-section-heading"><div><p className="eyebrow">SAISON · DÉMO</p><h2 id="standings-title"><Trophy aria-hidden="true" size={19} /> Classement</h2></div><Link to="/competition" className="club-panel-link">Compétition <ArrowRight aria-hidden="true" size={14} /></Link></div><StandingsPreview record={record} /><p className="club-data-caption">Repères entièrement fictifs, affichés à titre de démonstration.</p></section>
      <section className="club-panel section-anchor" id="statistics" aria-labelledby="statistics-title"><div className="club-section-heading"><div><p className="eyebrow">SAISON · DÉMO</p><h2 id="statistics-title"><Activity aria-hidden="true" size={19} /> Statistiques collectives</h2></div></div><ClubStats record={record} /><p className="club-data-caption">Aucune statistique réelle n’est présentée.</p></section>
      <section className="club-panel club-featured-panel" aria-labelledby="featured-title"><div className="club-section-heading"><div><p className="eyebrow">COUPS DE PROJECTEUR</p><h2 id="featured-title"><UsersRound aria-hidden="true" size={19} /> Joueurs distingués</h2></div><a href="#squad" className="club-panel-link">Voir l’effectif <ArrowRight aria-hidden="true" size={14} /></a></div><div className="club-featured-list">{featuredPlayers.length ? featuredPlayers.map((player) => <FeaturedPlayer key={player.id} player={player} />) : <p className="club-empty-line">Aucun joueur distingué.</p>}</div></section>
      <section className="club-panel club-squad-panel section-anchor" id="squad" aria-labelledby="squad-title"><div className="club-section-heading"><div><p className="eyebrow">EFFECTIF · DONNÉES FICTIVES</p><h2 id="squad-title"><UsersRound aria-hidden="true" size={19} /> L’effectif</h2></div><span className="club-demo-tag">{record.players.length} PROFILS DÉMO</span></div><ClubRoster record={record} /><DemoNotice compact /></section>
      <section className="club-panel section-anchor" id="news" aria-labelledby="news-title"><div className="club-section-heading"><div><p className="eyebrow">LE CLUB DANS L’ACTUALITÉ</p><h2 id="news-title">Actualités récentes</h2></div></div><ClubNews record={record} /></section>
    </div>
    <footer className="club-profile-footer"><Link to="/clubs" className="club-inline-link">Retour aux clubs <ArrowRight aria-hidden="true" size={15} /></Link><span>Cette démonstration ne décrit aucun club réel.</span></footer>
  </main>
}

export function ClubRecordCount() {
  return <span>{demoClubRecords.length} fiches de démonstration</span>
}
