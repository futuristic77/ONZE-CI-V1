import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { SiteShell } from '@/components/site-shell'
import { PwaRegistration } from '@/components/pwa-registration'
import { PublishedOverlayProvider } from '@/lib/published-context'
import '../styles.css'

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { name: 'theme-color', content: '#00A651' },
      { name: 'description', content: 'ONZE CI : le football ivoirien, autrement. Matchs, compétitions, clubs et joueurs.' },
      { property: 'og:site_name', content: 'ONZE CI' },
      { property: 'og:locale', content: 'fr_CI' },
    ],
    links: [
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/icons/icon-192.png', type: 'image/png' },
      { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
    ],
  }),
  component: RootDocument,
})

function RootDocument() {
  return (
    <html lang="fr" className="bg-background">
      <head><HeadContent /></head>
      <body className="font-sans antialiased">
        <PublishedOverlayProvider>
          <SiteShell><Outlet /></SiteShell>
        </PublishedOverlayProvider>
        <PwaRegistration />
        <Scripts />
      </body>
    </html>
  )
}
