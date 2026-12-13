import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/clubs')({
  head: () => ({ meta: [{ title: 'Clubs — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="RÉFÉRENTIEL" title="Les clubs." description="Les identités, effectifs et saisons des clubs engagés dans la Ligue 1 ivoirienne." nextSteps={['Fiches club', 'Effectifs par saison', 'Rencontres associées']} />,
})
