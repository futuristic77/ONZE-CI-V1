import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/joueurs')({
  head: () => ({ meta: [{ title: 'Joueurs — ONZE CI' }] }),
  component: () => <Outlet />,
})
