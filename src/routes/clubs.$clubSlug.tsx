import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/clubs/$clubSlug')({
  head: () => ({
    meta: [{ title: 'Fiche club — ONZE CI' }],
    links: [{ rel: 'preload', as: 'image', href: '/onze-match-hero.webp', fetchPriority: 'high' }],
  }),
  component: ClubSlugPage,
})

function ClubSlugPage() {
  const { clubSlug } = Route.useParams()
  return (
    <SectionPage
      variant="club"
      clubSlug={clubSlug}
      eyebrow="FICHE CLUB"
      title="Club · Saison 2026/27"
      description="Identité, effectif et derniers résultats du club."
      nextSteps={['Effectif', 'Saison', 'Matchs']}
    />
  )
}
