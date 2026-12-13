import { Link } from '@tanstack/react-router'
import { ArrowRight, CalendarDays, ClipboardList, ShieldCheck, Trophy, UsersRound } from 'lucide-react'

const sections = [
  { to: '/matchs' as const, label: 'Matchs & calendrier', description: 'Rencontres et fiches publiées après vérification.', icon: CalendarDays },
  { to: '/competition' as const, label: 'Classement', description: 'Rangs et points affichés dès que les résultats sont fiables.', icon: Trophy },
  { to: '/clubs' as const, label: 'Clubs & joueurs', description: 'Fiches et effectifs renseignés depuis le référentiel.', icon: UsersRound },
]

export function HomeDashboard() {
  return (
    <div className="dashboard-page">
      <div className="demo-banner"><span className="demo-pulse" /> MODE DÉMO <span aria-hidden="true">·</span> les données sportives restent masquées tant qu’elles ne sont pas vérifiées</div>
      <section className="home-intro" aria-labelledby="home-title">
        <div className="home-intro-copy">
          <p className="eyebrow"><span className="live-dot" /> FOOTBALL IVOIRIEN · ONZE CI</p>
          <h1 id="home-title">Le football<br /><span>ivoirien, autrement.</span></h1>
          <p className="home-intro-description">Matchs, compétitions, clubs et joueurs réunis dans une plateforme indépendante, conçue pour présenter les informations avec clarté et provenance.</p>
          <div className="home-intro-actions"><Link to="/matchs" className="button-primary">Explorer les matchs <ArrowRight aria-hidden="true" size={16} /></Link><Link to="/clubs" className="text-link">Découvrir les clubs <ArrowRight aria-hidden="true" size={15} /></Link></div>
        </div>
        <aside className="home-integrity" aria-label="État de publication">
          <div className="integrity-icon"><ShieldCheck aria-hidden="true" size={24} /></div>
          <p className="eyebrow">ENGAGEMENT ÉDITORIAL</p>
          <h2>Données réelles.<br />Toujours sourcées.</h2>
          <p>Les fiches clubs et joueurs d’exemple sont explicitement fictives. Toute donnée réelle attend une source et une validation avant publication.</p>
          <span className="integrity-status"><span /> Données vérifiées en attente</span>
        </aside>
      </section>

      <section className="home-sections" aria-label="Sections de la plateforme">
        <div className="home-section-heading"><div><p className="eyebrow">LA PLATEFORME</p><h2>Tout est prêt pour les données.</h2></div><p>Les parcours sont en place. Le raccordement Supabase viendra quand le schéma sécurisé sera prêt.</p></div>
        <div className="home-section-grid">{sections.map(({ to, label, description, icon: Icon }) => <Link to={to} className="home-section-card" key={to}><span className="home-card-icon"><Icon aria-hidden="true" size={20} /></span><span className="home-card-title">{label}</span><span className="home-card-description">{description}</span><span className="home-card-empty"><ClipboardList aria-hidden="true" size={14} /> Aucune donnée publiée</span><span className="home-card-arrow" aria-hidden="true"><ArrowRight size={17} /></span></Link>)}</div>
      </section>

      <section className="demo-disclaimer"><ShieldCheck aria-hidden="true" size={18} /><p><strong>Les fiches clubs et joueurs sont fictives et balisées Démo.</strong> Aucun nom, résultat ou statistique de club réel n’est simulé ni présenté comme officiel.</p></section>
    </div>
  )
}
