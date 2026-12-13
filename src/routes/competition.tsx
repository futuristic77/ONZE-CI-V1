import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/competition')({
  head: () => ({ meta: [{ title: 'Compétition — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="SAISON · LIGUE 1" title="Le classement." description="La table de la Ligue 1 ivoirienne et ses filtres domicile et extérieur seront publiés après vérification des données de la saison." nextSteps={['Général', 'Domicile', 'Extérieur']} />,
})
