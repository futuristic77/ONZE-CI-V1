import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardList, MapPin, Shield } from 'lucide-react'
import { DataPage } from '@/components/data-page'
import { demoClubsBySlug, demoMatchesById, getMatchClubs } from '@/lib/demo-football'

export function MatchesPage() {
  return (
    <DataPage
      eyebrow="LIGUE 1 · CÔTE D’IVOIRE"
      title="Matchs & calendrier."
      description="Retrouvez le calendrier, les résultats et les feuilles de match, sans mélanger aperçu et données officielles."
      icon={CalendarDays}
      emptyTitle="Aucun match vérifié pour le moment."
      emptyDescription="Le calendrier apparaîtra ici dès que les rencontres auront été publiées et reliées à leur source."
    >
      <div className="empty-details" aria-label="Contenu disponible quand les données seront raccordées">
        <span><CalendarDays aria-hidden="true" size={16} /> Journées et horaires</span>
        <span><ClipboardList aria-hidden="true" size={16} /> Résultats et fiches</span>
      </div>
    </DataPage>
  )
}

export function MatchDetailPage({ matchId }: { matchId: string }) {
  const match = demoMatchesById[matchId]
  if (!match) return <DataPage eyebrow="FICHE MATCH" title="Rencontre non publiée." description="Une fiche de match n’est affichée qu’une fois ses informations vérifiées." icon={ClipboardList} emptyTitle="Cette rencontre n’est pas disponible." emptyDescription="Aucun détail, score ou événement n’a été inventé pour cette page. Revenez au calendrier pour consulter les rencontres publiées." backTo={{ label: 'Retour au calendrier', to: '/matchs' }} />
  const { home, away } = getMatchClubs(match)
  const clubs = [home, away]
  const finished = match.status === 'finished'
  const live = match.status === 'live'
  return <main className="club-profile match-detail-page">
    <p className="club-demo-notice"><Shield aria-hidden="true" size={15} /> Match fictif de démonstration · aucun résultat officiel</p>
    <header className="match-detail-header"><p className="eyebrow">FICHE MATCH · {match.competition}</p><h1>La rencontre.</h1><p>Un aperçu de la page match, reliée aux fiches des clubs concernés.</p></header>
    <section className="match-detail-scoreboard" aria-label="Résultat de démonstration"><span className={`club-match-state${live ? ' is-live' : finished ? '' : ' is-upcoming'}`}>{live ? 'En cours · démo' : finished ? 'Terminé · démo' : 'À venir · démo'}</span><div className="match-detail-teams">{clubs.map((club, index) => <Link key={club.id} to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="match-detail-team"><span className="player-club-crest" style={{ '--club-accent': club.accent } as React.CSSProperties}>{club.crestLabel}</span><strong>{club.name}</strong><small><MapPin aria-hidden="true" size={13} />{club.city}</small><span className="match-detail-score">{finished ? (index === 0 ? match.homeScore : match.awayScore) : '—'}</span></Link>)}</div><p>{new Date(match.kickoff).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {new Date(match.kickoff).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p><span className="club-data-caption">Rencontre entièrement fictive pour illustrer les liens entre pages.</span></section>
    <div className="match-detail-club-links">{clubs.map((club) => <Link key={club.id} to="/clubs/$clubSlug" params={{ clubSlug: club.slug }} className="club-inline-link">Voir {club.name} <ArrowRight aria-hidden="true" size={15} /></Link>)}</div>
    <Link to="/matchs" className="club-inline-link"><ArrowLeft aria-hidden="true" size={15} /> Retour au calendrier</Link>
  </main>
}
