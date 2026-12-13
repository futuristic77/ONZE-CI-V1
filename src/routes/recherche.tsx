import { createFileRoute } from '@tanstack/react-router'
import { SectionPage } from '@/components/section-page'

export const Route = createFileRoute('/recherche')({
  validateSearch: (search: Record<string, unknown>) => ({
    q: typeof search.q === 'string' ? search.q.slice(0, 120) : '',
  }),
  head: () => ({ meta: [{ title: 'Recherche — ONZE CI' }] }),
  component: SearchPage,
})

function SearchPage() {
  const { q } = Route.useSearch()

  return (
    <div className="search-results">
      <SectionPage
        variant="search"
        query={q}
        eyebrow="RECHERCHE"
        title={q ? `« ${q} »` : 'À découvrir.'}
        description="Parcourez les clubs et profils joueurs de notre univers de démonstration."
        nextSteps={['Clubs', 'Joueurs', 'Matchs']}
      />
    </div>
  )
}
