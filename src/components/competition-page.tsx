import { Trophy } from 'lucide-react'
import { DataPage } from '@/components/data-page'

const columns = ['RANG', 'CLUB', 'MJ', 'V', 'N', 'D', 'DIFF', 'PTS']

export function CompetitionPage() {
  return (
    <DataPage
      eyebrow="SAISON · LIGUE 1"
      title="Le classement."
      description="Une table lisible et vérifiable, mise à jour à partir des résultats publiés de la compétition."
      icon={Trophy}
      emptyTitle="Le classement sera publié ici."
      emptyDescription="Il n’y a pas encore de classement vérifié à afficher. Les rangs et les points restent volontairement vides jusqu’au raccordement des données de la saison."
    >
      <div className="standings-table-wrap">
        <table className="standings-table-full">
          <caption className="sr-only">Classement de la Ligue 1 ivoirienne. Aucune donnée officielle n’est encore disponible.</caption>
          <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
          <tbody><tr><td colSpan={columns.length} className="standings-empty-cell">Aucune ligne publiée</td></tr></tbody>
        </table>
      </div>
    </DataPage>
  )
}
