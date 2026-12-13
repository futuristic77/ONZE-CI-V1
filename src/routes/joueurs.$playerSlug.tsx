import { createFileRoute } from '@tanstack/react-router'
import { PlayerDetailPage } from '@/components/directory-pages'

export const Route = createFileRoute('/joueurs/$playerSlug')({
  head: () => ({ meta: [{ title: 'Profil joueur — ONZE CI' }] }),
  component: PlayerRoutePage,
})

function PlayerRoutePage() {
  const { playerSlug } = Route.useParams()
  return <PlayerDetailPage playerSlug={playerSlug} />
}
