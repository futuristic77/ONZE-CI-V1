import { createFileRoute } from '@tanstack/react-router'
import { PlayerDetailPage } from '@/components/directory-pages'

export const Route = createFileRoute('/joueurs/$playerSlug')({
  head: () => ({ meta: [{ title: 'Profil joueur — ONZE CI' }] }),
  component: PlayerDetailPage,
})
