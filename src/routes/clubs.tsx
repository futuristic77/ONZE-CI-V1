import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/clubs')({
  head: () => ({ meta: [{ title: 'Clubs — ONZE CI' }] }),
  component: ClubsRoute,
})

function ClubsRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  return pathname === '/clubs' ? <SectionPage variant="clubs" eyebrow="LIGUE 1 · CÔTE D’IVOIRE" title="Les clubs." description="Les équipes, leurs villes et leur place dans notre championnat de démonstration." nextSteps={['Fiches club', 'Effectifs par saison', 'Rencontres associées']} /> : <Outlet />
}
