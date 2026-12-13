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
        eyebrow="RECHERCHE"
        title={q ? `« ${q} »` : 'Rechercher.'}
        description="La recherche est prête à être reliée aux clubs, joueurs et matchs du référentiel Supabase."
        nextSteps={['Clubs', 'Joueurs', 'Matchs']}
      />
    </div>
  )
}
