import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/joueurs')({
  head: () => ({ meta: [{ title: 'Joueurs, Classements & Notes — ONZE CI' }] }),
  component: PlayersRoute,
})

function PlayersRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  return pathname === '/joueurs' ? <SectionPage variant="players" eyebrow="PROFILS JOUEURS" title="Les talents du championnat." description="Découvrez les profils, statistiques de saison et parcours des joueurs à suivre." nextSteps={['Profils joueurs', 'Clubs', 'Statistiques de saison']} /> : <Outlet />
}
