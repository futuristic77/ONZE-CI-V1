import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/matchs/$matchId')({
  head: () => ({ meta: [{ title: 'Fiche match — ONZE CI' }] }),
  component: MatchIdPage,
})

function MatchIdPage() {
  const { matchId } = Route.useParams()
  return (
    <SectionPage
      variant="match"
      matchId={matchId}
      eyebrow="FICHE MATCH"
      title="La feuille de match."
      description="Score, temps forts et statistiques de cette rencontre."
      nextSteps={['Clubs associés', 'Événements', 'Journée']}
    />
  )
}
