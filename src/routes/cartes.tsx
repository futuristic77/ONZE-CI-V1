import { createFileRoute } from '@tanstack/react-router'
import { CardsPage } from '@/components/cards-page'

export const Route = createFileRoute('/cartes')({
  head: () => ({ meta: [{ title: 'Cartes joueurs — ONZE CI' }] }),
  component: CardsPage,
})
