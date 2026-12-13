import { createFileRoute, Outlet } from '@tanstack/react-router'

export const Route = createFileRoute('/matchs')({
  head: () => ({ meta: [{ title: 'Matchs & calendrier — ONZE CI' }] }),
  component: () => <Outlet />,
})
