import { createFileRoute } from '@tanstack/react-router'
import { CompetitionPage } from '@/components/competition-page'

export const Route = createFileRoute('/competition')({
  head: () => ({ meta: [{ title: 'Classement — ONZE CI' }] }),
  component: CompetitionPage,
})
