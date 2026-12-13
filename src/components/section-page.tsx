import { Link } from '@tanstack/react-router'
import { ArrowUpRight, Database, ShieldCheck } from 'lucide-react'

export interface SectionPageProps {
  eyebrow: string
  title: string
  description: string
  nextSteps: string[]
  adminOnly?: boolean
}

export function SectionPage({ eyebrow, title, description, nextSteps, adminOnly = false }: SectionPageProps) {
  return (
    <section className="section-page" aria-labelledby="section-title">
      <div className="section-heading">
        <p className="eyebrow">{eyebrow}</p>
        <h1 id="section-title">{title}</h1>
        <p className="section-description">{description}</p>
      </div>
      <div className="section-empty">
        <div className="empty-mark" aria-hidden="true">{adminOnly ? <ShieldCheck size={24} /> : <Database size={24} />}</div>
        <p className="empty-kicker">{adminOnly ? 'ACCÈS À CONFIGURER' : 'FONDATION PRÉPARÉE'}</p>
        <h2>{adminOnly ? 'Espace réservé à l’équipe.' : 'Les données fiables avant tout.'}</h2>
        <p>{adminOnly ? 'Aucune action administrative n’est exposée pour le moment. L’authentification et les règles d’autorisation serveur devront être configurées avant toute administration.' : 'Cette section est prête à recevoir ses données Supabase. Aucun contenu sportif n’est simulé ou présenté comme réel.'}</p>
        <ul>{nextSteps.map((step) => <li key={step}>{step}</li>)}</ul>
        {!adminOnly && <Link to="/recherche" search={{ q: '' }} className="text-link">Rechercher dans ONZE CI <ArrowUpRight aria-hidden="true" size={16} /></Link>}
      </div>
    </section>
  )
}
