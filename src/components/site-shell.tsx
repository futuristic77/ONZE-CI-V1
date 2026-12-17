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
  const routerStatus = useRouterState({ select: (state) => state.status })
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')
  const [navScrolled, setNavScrolled] = useState(false)
  const isMatchDetail = pathname.startsWith('/matchs/')

  const activeMobileNavIndex = MOBILE_BOTTOM_NAV.findIndex(({ to }) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`),
  )

  const handleSearch = (event: FormEvent) => {
    event.preventDefault()
    setDrawerOpen(false)
    navigate({ to: '/recherche', search: { q: searchValue.trim() } })
  }

  useEffect(() => {
    setDrawerOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!drawerOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [drawerOpen])

  useEffect(() => {
    if (typeof window === 'undefined') return
    let frameId = 0
    const updateScrollState = () => {
      frameId = 0
      const scrolled = window.scrollY > 28
      setNavScrolled((prev) => (prev === scrolled ? prev : scrolled))
    }
    const onScroll = () => {
      if (frameId === 0) {
        frameId = window.requestAnimationFrame(updateScrollState)
      }
    }
    updateScrollState()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (frameId !== 0) window.cancelAnimationFrame(frameId)
    }
  }, [])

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
            <Link to="/joueurs" className={`mobile-drawer-link${pathname === '/joueurs' || pathname.startsWith('/joueurs/') ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Users size={16} /> Joueurs
            </Link>
            <Link to="/joueurs-a-suivre" className={`mobile-drawer-link${pathname === '/joueurs-a-suivre' ? ' is-active' : ''}`} onClick={() => setDrawerOpen(false)}>
              <Award size={16} /> Joueurs à suivre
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
            <Link to="/joueurs-a-suivre">Joueurs à suivre</Link>
            <Link to="/cartes">Cartes</Link>
            <Link to="/administration">Administration</Link>
          </div>
          <span>Données de démonstration fictives · ONZE CI 2026 — Plateforme indépendante non affiliée à la FIF.</span>
        </div>
      </footer>

      <nav
        className={`mobile-bottom-nav${navScrolled ? ' is-scrolled' : ''}${routerStatus === 'pending' ? ' is-navigating' : ''}`}
        aria-label="Navigation mobile"
      >
        <div className="mobile-bottom-track">
          <span
            className={`mobile-bottom-indicator${activeMobileNavIndex >= 0 ? ' is-visible' : ''}`}
            aria-hidden="true"
            style={
              activeMobileNavIndex >= 0
                ? { transform: `translate3d(${activeMobileNavIndex * 100}%, 0, 0)` }
                : undefined
            }
          >
            <span className="mobile-bottom-indicator-pill" />
          </span>

          {MOBILE_BOTTOM_NAV.map(({ to, label, icon: Icon }, idx) => {
            const active = idx === activeMobileNavIndex
            return (
              <Link
                key={to}
                to={to}
                aria-current={active ? 'page' : undefined}
                className={`mobile-bottom-item${active ? ' is-active' : ''}`}
              >
                <span className="mobile-bottom-icon" aria-hidden="true">
                  <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span className="mobile-bottom-label">{label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
