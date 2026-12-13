import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/matchs')({
  head: () => ({ meta: [{ title: 'Matchs — ONZE CI' }] }),
  component: MatchesRoute,
})

function MatchesRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  return pathname === '/matchs' ? <SectionPage variant="matches" eyebrow="LIGUE 1 · CÔTE D’IVOIRE" title="Matchs & calendrier." description="Tous les rendez-vous du championnat, les résultats et les temps forts de la journée." nextSteps={['Calendrier des journées', 'Résultats', 'Fiches de match']} /> : <Outlet />
}
