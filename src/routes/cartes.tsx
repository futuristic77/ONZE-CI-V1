import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/cartes')({
  head: () => ({ meta: [{ title: 'Cartes joueurs — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="COLLECTION ONZE CI" title="Les cartes joueurs." description="Un format original pour mettre en valeur les joueurs de la Ligue 1 ivoirienne." nextSteps={['Modèles de carte', 'Attributs documentés', 'Versions par saison']} />,
})
