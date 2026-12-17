import { createFileRoute } from '@tanstack/react-router'
import { AdminWorkspace } from '@/components/admin/admin-workspace'

export const Route = createFileRoute('/administration')({
  head: () => ({ meta: [{ title: 'Administration — ONZE CI' }] }),
  component: AdminWorkspace,
})
