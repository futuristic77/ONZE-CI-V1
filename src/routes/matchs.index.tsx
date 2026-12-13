import { createFileRoute } from '@tanstack/react-router'
import { MatchesPage } from '@/components/matches-page'

export const Route = createFileRoute('/matchs/')({
  head: () => ({ meta: [{ title: 'Matchs & calendrier — ONZE CI' }] }),
  component: MatchesPage,
})
