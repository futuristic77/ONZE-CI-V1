import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/clubs/$clubSlug')({
  head: () => ({ meta: [{ title: 'Fiche club — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="FICHE CLUB" title="Club." description="Cette route accueillera l’identité du club, son effectif saisonnier et ses rencontres." nextSteps={['Effectif', 'Saison', 'Matchs']} />,
})
