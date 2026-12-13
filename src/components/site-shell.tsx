import { Link, useRouterState } from '@tanstack/react-router'
import { Activity, ArrowUpRight, ClipboardList, Home, Search, Shield, Trophy } from 'lucide-react'
import { useRef, type ReactNode } from 'react'

const sections = [
  { to: '/', label: 'Accueil', icon: Home },
  { to: '/matchs', label: 'Matchs', icon: Activity },
  { to: '/competition', label: 'Classement', icon: Trophy },
  { to: '/joueurs', label: 'Joueurs', icon: Activity },
  { to: '/clubs', label: 'Clubs', icon: Shield },
  { to: '/cartes', label: 'Cartes', icon: ClipboardList },
  { to: '/recherche', label: 'Recherche', icon: Search },
] as const

const mobileSections = sections.filter(({ to }) => to !== '/recherche' && to !== '/cartes')

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const searchInput = useRef<HTMLInputElement>(null)

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="site-header">
        <div className="header-inner">
          <Link to="/" className="brand-lockup" aria-label="ONZE CI, accueil">
            <span className="brand-lockup-image"><img src="/onze-ci-logo-reference.png" alt="Éléphant ONZE CI" /></span>
          </Link>
          <nav className="desktop-nav" aria-label="Navigation principale">
            {sections.map(({ to, label }) => (
              <Link key={to} to={to} className="nav-link" activeProps={{ className: 'nav-link is-active' }} activeOptions={{ exact: to === '/' }}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="header-actions">
            <form action="/recherche" method="get" role="search" className="search-form">
              <button className="search-toggle" type="button" aria-label="Ouvrir la recherche" onClick={() => searchInput.current?.focus()}><Search aria-hidden="true" size={17} /></button>
              <label className="sr-only" htmlFor="site-search">Rechercher sur ONZE CI</label>
              <input ref={searchInput} id="site-search" name="q" type="search" placeholder="Rechercher" />
              <button className="search-submit" type="submit" aria-label="Lancer la recherche"><ArrowUpRight aria-hidden="true" size={16} /></button>
            </form>
            <Link to="/administration" className="admin-link"><ClipboardList aria-hidden="true" size={16} /><span>Espace admin</span></Link>
          </div>
        </div>
      </header>

      <main className="site-main">{children}</main>

      <footer className="site-footer">
        <p className="footer-brand"><img src="/onze-ci-logo-reference.png" alt="Éléphant ONZE CI" /></p>
        <p>Plateforme indépendante consacrée au football ivoirien.</p>
        <p className="footer-note">ONZE CI n&apos;est pas un organisme officiel ni un partenaire de la FIF.</p>
      </footer>

      <nav className="mobile-nav" aria-label="Navigation mobile">
        {mobileSections.map(({ to, label, icon: Icon }) => {
          const active = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
          return (
            <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={`mobile-nav-item${active ? ' is-active' : ''}`}>
              <Icon aria-hidden="true" size={19} strokeWidth={active ? 2.4 : 1.8} />
              <span>{label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
