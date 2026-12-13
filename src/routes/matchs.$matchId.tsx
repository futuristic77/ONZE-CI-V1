import { createFileRoute } from '@tanstack/react-router'
import { MatchDetailPage } from '@/components/matches-page'

export const Route = createFileRoute('/matchs/$matchId')({
  head: () => ({ meta: [{ title: 'Fiche match — ONZE CI' }] }),
  component: MatchRoutePage,
})

function MatchRoutePage() {
  const { matchId } = Route.useParams()
  return <MatchDetailPage matchId={matchId} />
}
