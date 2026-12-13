import { createFileRoute, Link } from '@tanstack/react-router'
import { ArrowRight, ArrowUpRight, CalendarDays, Database, ShieldCheck } from 'lucide-react'

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'ONZE CI — Le football autrement' }] }),
  component: HomePage,
})

function HomePage() {
  return (
    <div className="home-page">
      <section className="hero-section" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow"><span className="live-dot" /> FOOTBALL IVOIRIEN · LIGUE 1</p>
          <h1 id="hero-title" className="font-serif">Le football<br /><span>autrement.</span></h1>
          <p className="hero-description">Clubs, joueurs et compétition : les repères du football ivoirien, réunis dans une plateforme indépendante.</p>
          <div className="hero-actions">
            <Link to="/matchs" className="button-primary">Explorer les matchs <ArrowRight aria-hidden="true" size={17} /></Link>
            <Link to="/clubs" className="text-link">Découvrir les clubs <ArrowUpRight aria-hidden="true" size={16} /></Link>
          </div>
          <div className="hero-principles" aria-label="Principes de la plateforme">
            <span><ShieldCheck aria-hidden="true" size={16} /> Indépendant</span>
            <span><Database aria-hidden="true" size={16} /> Données sourcées</span>
          </div>
        </div>
        <figure className="brand-board-frame">
          <img src="/onze-ci-brand-board.png" alt="Planche d’identité officielle ONZE CI présentant l’emblème éléphant et 11, le logotype et les variantes de la marque." />
          <figcaption><span>IDENTITÉ DE MARQUE</span><span>ABIDJAN · CÔTE D’IVOIRE</span></figcaption>
        </figure>
      </section>

      <section className="foundation-strip" aria-label="Fondations de la plateforme">
        <div><span className="strip-index">01</span><CalendarDays aria-hidden="true" size={20} /><strong>Compétition</strong><span>Calendrier & résultats</span></div>
        <div><span className="strip-index">02</span><ShieldCheck aria-hidden="true" size={20} /><strong>Référentiel</strong><span>Clubs & joueurs</span></div>
        <div><span className="strip-index">03</span><Database aria-hidden="true" size={20} /><strong>Sources</strong><span>Données vérifiables</span></div>
      </section>

      <section className="data-note" aria-labelledby="data-title">
        <div>
          <p className="eyebrow">UNE BASE QUI SE CONSTRUIT</p>
          <h2 id="data-title">Le jeu, sans données inventées.</h2>
        </div>
        <p>Les calendriers, scores et classements apparaîtront après configuration des sources sportives dans Supabase. Aucun résultat fictif n’est présenté comme réel.</p>
        <Link to="/competition" className="text-link">Voir la compétition <ArrowUpRight aria-hidden="true" size={16} /></Link>
      </section>
    </div>
  )
}
