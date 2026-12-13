import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/joueurs')({
  head: () => ({ meta: [{ title: 'Joueurs — ONZE CI' }] }),
  component: () => <SectionPage eyebrow="PROFILS JOUEURS" title="Les joueurs." description="Des profils documentés, liés à leurs clubs, saisons et statistiques vérifiées." nextSteps={['Profils joueurs', 'Appartenances club', 'Statistiques de saison']} />,
})
