import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/matchs')({
  head: () => ({ meta: [{ title: 'Matchs — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="LIGUE 1 · CÔTE D’IVOIRE" title="Les matchs." description="Le calendrier et les résultats de la compétition, réunis au même endroit." nextSteps={['Calendrier des journées', 'Résultats vérifiés', 'Fiches de match']} />,
})
