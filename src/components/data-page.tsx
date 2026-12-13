import { Link } from '@tanstack/react-router'
import { ArrowLeft, ArrowUpRight, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type AppPath = '/' | '/matchs' | '/competition' | '/clubs' | '/joueurs' | '/cartes'

interface DataPageProps {
  eyebrow: string
  title: string
  description: string
  icon: LucideIcon
  emptyTitle: string
  emptyDescription: string
  backTo?: { label: string; to: AppPath }
  children?: ReactNode
}

export function DataPage({
  eyebrow,
  title,
  description,
  icon: Icon,
  emptyTitle,
  emptyDescription,
  backTo,
  children,
}: DataPageProps) {
  return (
    <div className="data-page">
      <div className="demo-banner"><span className="demo-pulse" /> MODE DÉMO <span aria-hidden="true">·</span> aucune donnée sportive n&apos;est présentée comme officielle</div>
      <header className="data-page-heading">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="section-description">{description}</p>
      </header>
      <section className="data-empty" aria-labelledby="data-empty-title">
        <div className="data-empty-icon"><Icon aria-hidden="true" size={23} /></div>
        <p className="data-empty-label">ÉTAT DES DONNÉES</p>
        <h2 id="data-empty-title">{emptyTitle}</h2>
        <p>{emptyDescription}</p>
        {children}
        {backTo && (
          <Link to={backTo.to} className="data-back-link"><ArrowLeft aria-hidden="true" size={16} />{backTo.label}</Link>
        )}
      </section>
      <p className="data-page-note"><ArrowUpRight aria-hidden="true" size={15} /> Les résultats et fiches seront affichés après raccordement aux données vérifiées.</p>
    </div>
  )
}
