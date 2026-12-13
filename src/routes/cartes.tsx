import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/cartes')({
  head: () => ({ meta: [{ title: 'Cartes joueurs — ONZE CI' }] }),
  component: () => <SectionPage variant="cards" eyebrow="COLLECTION ONZE CI" title="Les cartes joueurs." description="Les talents de la Ligue 1 ivoirienne prennent vie en cartes de collection." nextSteps={['Modèles de carte', 'Attributs', 'Versions par saison']} />,
})
