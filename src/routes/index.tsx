import { createFileRoute } from '@tanstack/react-router'
import { HomeDashboard } from '@/components/home-dashboard'

export const Route = createFileRoute('/')({
  head: () => ({ meta: [{ title: 'ONZE CI — Le football autrement' }] }),
  component: HomePage,
})

function HomePage() {
  return <HomeDashboard />
}
