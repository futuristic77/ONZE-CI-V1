import { createFileRoute, Outlet, useRouterState } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'
import type { PlayersHubTab } from '@/components/views/players-hub-view'

const VALID_TABS: readonly PlayersHubTab[] = [
  'overview',
  'scorers',
  'assists',
  'decisive',
  'goalkeepers',
  'ratings',
  'directory',
]

export const Route = createFileRoute('/joueurs')({
  validateSearch: (search: Record<string, unknown>): { tab?: PlayersHubTab } => {
    const raw = typeof search.tab === 'string' ? search.tab : undefined
    return raw && VALID_TABS.includes(raw as PlayersHubTab)
      ? { tab: raw as PlayersHubTab }
      : {}
  },
  head: () => ({ meta: [{ title: 'Joueurs, Classements & Notes — ONZE CI' }] }),
  component: PlayersRoute,
})

function PlayersRoute() {
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const { tab } = Route.useSearch()
  return pathname === '/joueurs' ? (
    <SectionPage
      variant="players"
      initialTab={tab ?? 'overview'}
      eyebrow="PROFILS JOUEURS"
      title="Les talents du championnat."
      description="Découvrez les profils, statistiques de saison et parcours des joueurs à suivre."
      nextSteps={['Profils joueurs', 'Clubs', 'Statistiques de saison']}
    />
  ) : (
    <Outlet />
  )
}
