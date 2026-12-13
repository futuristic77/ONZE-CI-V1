import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/matchs/$matchId')({
  head: () => ({ meta: [{ title: 'Fiche match — ONZE CI' }] }),
  component: () => <SectionPage variant="match" eyebrow="FICHE MATCH" title="La feuille de match." description="Score, temps forts et statistiques de cette rencontre de démonstration." nextSteps={['Clubs associés', 'Événements', 'Journée']} />,
})
