import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/clubs')({
  head: () => ({ meta: [{ title: 'Clubs — ONZE CI' }] }),
  component: () => <Outlet />,
})
