import { createFileRoute } from '@tanstack/react-router'
import { PlayersPage } from '@/components/directory-pages'

export const Route = createFileRoute('/joueurs/')({
  head: () => ({ meta: [{ title: 'Joueurs — ONZE CI' }] }),
  component: PlayersPage,
})
