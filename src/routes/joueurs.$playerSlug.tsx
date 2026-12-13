import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/joueurs/$playerSlug')({
  head: () => ({ meta: [{ title: 'Profil joueur — ONZE CI' }] }),
  component: PlayerSlugPage,
})

function PlayerSlugPage() {
  const { playerSlug } = Route.useParams()
  return (
    <SectionPage
      variant="player"
      playerSlug={playerSlug}
      eyebrow="PROFIL JOUEUR"
      title="Le profil d’un talent."
      description="Statistiques, carrière et collection ONZE CI du joueur de la saison."
      nextSteps={['Club et saison', 'Statistiques', 'Carte joueur']}
    />
  )
}
