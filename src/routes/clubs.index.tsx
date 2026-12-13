import { createFileRoute } from '@tanstack/react-router'
import { ClubsPage } from '@/components/directory-pages'

export const Route = createFileRoute('/clubs/')({
  head: () => ({ meta: [{ title: 'Clubs — ONZE CI' }] }),
  component: ClubsPage,
})
