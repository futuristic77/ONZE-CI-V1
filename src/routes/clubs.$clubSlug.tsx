import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/clubs/$clubSlug')({
  head: () => ({ meta: [{ title: 'Fiche club — ONZE CI' }] }),
  component: () => <SectionPage variant="club" eyebrow="FICHE CLUB" title="Club · Saison 2026/27" description="Identité, effectif et derniers résultats du club." nextSteps={['Effectif', 'Saison', 'Matchs']} />,
})
