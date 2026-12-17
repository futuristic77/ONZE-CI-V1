import { createFileRoute } from '@tanstack/react-router'
import { PlayersWatchlistView } from '@/components/views/players-watchlist-view'

export const Route = createFileRoute('/joueurs-a-suivre')({
  head: () => ({
    meta: [{ title: 'Joueurs à suivre — ONZE CI' }],
  }),
  component: JoueursASuivreRoute,
})

function JoueursASuivreRoute() {
  return <PlayersWatchlistView />
}
