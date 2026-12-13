import { createFileRoute } from '@tanstack/react-router'
import { ClubDetailPage } from '@/components/directory-pages'

export const Route = createFileRoute('/clubs/$clubSlug')({
  head: () => ({ meta: [{ title: 'Fiche club — ONZE CI' }] }),
  component: ClubDetailPage,
})
