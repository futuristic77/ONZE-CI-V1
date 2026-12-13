import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/competition')({
  head: () => ({ meta: [{ title: 'Compétition — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="SAISON · LIGUE 1" title="La compétition." description="Une lecture claire du championnat ivoirien, de ses journées à son classement." nextSteps={['Saisons', 'Classement', 'Journées']} />,
})
