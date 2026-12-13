import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Activity,
  ArrowLeft,
  Award,
  Home,
  Menu,
  MoreHorizontal,
  Search,
  Shield,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { OnzeLogoLockup } from '@/components/onze-visuals'
import { OfflineIndicator, PWAInstallButton } from '@/components/pwa-controls'

const DESKTOP_NAV = [
  { to: '/', label: 'Accueil' },
  { to: '/matchs', label: 'Matchs' },
  { to: '/competition', label: 'Classement' },
  { to: '/clubs', label: 'Clubs' },
  { to: '/joueurs', label: 'Joueurs' },
  { to: '/cartes', label: 'Cartes' },
] as const

const MOBILE_BOTTOM_NAV = [
  { to: '/', label: 'Accueil', icon: Home },
  { to: '/matchs', label: 'Matchs', icon: Activity },
  { to: '/competition', label: 'Classement', icon: Trophy },
  { to: '/clubs', label: 'Clubs', icon: Shield },
  { to: '/cartes', label: 'Plus', icon: MoreHorizontal },
] as const

export function SiteShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const isMatchDetail = pathname.startsWith('/matchs/')

  const handleSearch = (event: FormEvent) => {
    event.preventDefault()
    setDrawerOpen(false)
    navigate({ to: '/recherche', search: { q: searchValue.trim() } })
  }

  useEffect(() => {
    if (!drawerOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [drawerOpen])

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className={`site-header${isMatchDetail ? ' is-match-detail' : ''}`}>
        <div className={`header-inner${isMatchDetail ? ' is-match-detail' : ''}`}>
          <div className="header-left-group">
            {isMatchDetail ? (
              <Link
                to="/matchs"
                className="mobile-menu-trigger match-header-back"
                aria-label="Retour aux matchs"
              >
                <ArrowLeft size={20} />
              </Link>
            ) : (
              <button
                type="button"
                className="mobile-menu-trigger"
                aria-label={drawerOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
                aria-expanded={drawerOpen}
                aria-controls="mobile-primary-menu"
                onClick={() => setDrawerOpen((prev) => !prev)}
              >
                {drawerOpen ? <X size={21} /> : <Menu size={21} />}
              </button>
            )}

            <Link
              to="/"
              className={`brand-lockup${isMatchDetail ? ' match-brand-lockup' : ''}`}
              aria-label="ONZE CI — Accueil"
              onClick={() => setDrawerOpen(false)}
            >
              <OnzeLogoLockup />
            </Link>
          </div>

          <nav className="desktop-nav" aria-label="Navigation principale">
            {DESKTOP_NAV.map(({ to, label }) => {
              const isActive = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
              return (
                <Link key={to} to={to} className={`nav-link${isActive ? ' is-active' : ''}`}>
                  {label}
                </Link>
              )
            })}
          </nav>

          <div className="header-actions">
            <form onSubmit={handleSearch} role="search" className="header-search">
              <label className="sr-only" htmlFor="onze-global-search">
                Rechercher un joueur, club
              </label>
              <input
                id="onze-global-search"
                type="search"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
                placeholder="Rechercher un joueur, club..."
              />
              <button type="submit" className="header-search-btn" aria-label="Lancer la recherche">
                <Search size={15} />
              </button>
            </form>

            {!isMatchDetail && <PWAInstallButton compact />}

            {!isMatchDetail && (
              <Link to="/matchs/$matchId" params={{ matchId: 'asec-afad-j12' }} className="live-nav-pill" title="Match en direct">
                <span className="dot" aria-hidden="true" />
                <span>EN DIRECT - 67e&apos;</span>
              </Link>
            )}

            {isMatchDetail && (
              <Link
                to="/recherche"
                search={{ q: '' }}
                className="mobile-icon-circle match-search-trigger"
                aria-label="Recherche"
              >
                <Search size={17} />
              </Link>
            )}

            <Link to="/administration" className="header-account-btn" aria-label="Espace administration" title="Espace administration">
              <User size={17} />
            </Link>
          </div>
        </div>

        <div className={`league-substrip${isMatchDetail ? ' match-detail-substrip' : ''}`}>
          <div className="league-substrip-inner">
            <span className="league-substrip-center">
              <Trophy size={13} />
              <span>LIGUE 1 LONACI — DIRECT &amp; ACTUALITÉS</span>
            </span>
          </div>
        </div>

        <div id="mobile-primary-menu" className={`mobile-drawer${drawerOpen ? ' is-open' : ''}`}>
          <form onSubmit={handleSearch} role="search" className="header-search" style={{ display: 'flex', width: '100%', marginBottom: 12 }}>
            <label className="sr-only" htmlFor="onze-mobile-search">Rechercher un joueur ou un club</label>
            <input
              id="onze-mobile-search"
              type="search"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Rechercher un joueur, club..."
            />
            <button type="submit" className="header-search-btn" aria-label="Rechercher">
              <Search size={16} />
            </button>
          </form>
          <div className="mobile-drawer-links">
            <Link to="/" className={`mobile-drawer-link${pathname === '/' ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Home size={16} /> Accueil
            </Link>
            <Link to="/matchs" className={`mobile-drawer-link${pathname.startsWith('/matchs') ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Activity size={16} /> Matchs
            </Link>
            <Link to="/competition" className={`mobile-drawer-link${pathname === '/competition' ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Trophy size={16} /> Classement
            </Link>
            <Link to="/clubs" className={`mobile-drawer-link${pathname.startsWith('/clubs') ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Shield size={16} /> Clubs
            </Link>
            <Link to="/joueurs" className={`mobile-drawer-link${pathname.startsWith('/joueurs') ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Users size={16} /> Joueurs
            </Link>
            <Link to="/cartes" className={`mobile-drawer-link${pathname === '/cartes' ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Award size={16} /> Cartes ONZE CI
            </Link>
          </div>
          <div className="mobile-drawer-pwa">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="site-main">{children}</main>

      <OfflineIndicator />

      <footer className="site-footer">
        <div className="site-footer-inner">
          <OnzeLogoLockup />
          <div className="footer-links">
            <Link to="/">Accueil</Link>
            <Link to="/matchs">Matchs</Link>
            <Link to="/competition">Classement</Link>
            <Link to="/clubs">Clubs</Link>
            <Link to="/joueurs">Joueurs</Link>
            <Link to="/cartes">Cartes</Link>
            <Link to="/administration">Administration</Link>
          </div>
          <span>Données de démonstration fictives · ONZE CI 2026 — Plateforme indépendante non affiliée à la FIF.</span>
        </div>
      </footer>

      <nav className="mobile-bottom-nav" aria-label="Navigation mobile">
        {MOBILE_BOTTOM_NAV.map(({ to, label, icon: Icon }) => {
          const active = to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? 'page' : undefined}
              className={`mobile-bottom-item${active ? ' is-active' : ''}`}
            >
              <Icon size={20} strokeWidth={active ? 2.2 : 1.75} />
              <span>{label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
