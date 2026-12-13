import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/competition')({
  head: () => ({ meta: [{ title: 'Compétition — ONZE CI' }] }),
  component: () => <SectionPage variant="competition" eyebrow="SAISON · LIGUE 1" title="Le classement." description="La hiérarchie du championnat ivoirien, avec ses clubs, résultats et statistiques de saison." nextSteps={['Général', 'Domicile', 'Extérieur']} />,
})
