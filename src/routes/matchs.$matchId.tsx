import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/matchs/$matchId')({
  head: () => ({ meta: [{ title: 'Fiche match — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="FICHE MATCH" title="Match." description="Cette route accueillera la feuille de match, les événements et les liens vers les clubs concernés." nextSteps={['Clubs associés', 'Événements', 'Journée']} />,
})
