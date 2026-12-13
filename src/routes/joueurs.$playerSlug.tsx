import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/joueurs/$playerSlug')({
  head: () => ({ meta: [{ title: 'Profil joueur — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="PROFIL JOUEUR" title="Joueur." description="Cette route reliera le profil, les appartenances aux clubs, les statistiques et les cartes du joueur." nextSteps={['Club et saison', 'Statistiques', 'Carte joueur']} />,
})
