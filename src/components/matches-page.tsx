import { CalendarDays, ClipboardList } from 'lucide-react'
import { DataPage } from '@/components/data-page'

export function MatchesPage() {
  return (
    <DataPage
      eyebrow="LIGUE 1 · CÔTE D’IVOIRE"
      title="Matchs & calendrier."
      description="Retrouvez le calendrier, les résultats et les feuilles de match, sans mélanger aperçu et données officielles."
      icon={CalendarDays}
      emptyTitle="Aucun match vérifié pour le moment."
      emptyDescription="Le calendrier apparaîtra ici dès que les rencontres auront été publiées et reliées à leur source."
    >
      <div className="empty-details" aria-label="Contenu disponible quand les données seront raccordées">
        <span><CalendarDays aria-hidden="true" size={16} /> Journées et horaires</span>
        <span><ClipboardList aria-hidden="true" size={16} /> Résultats et fiches</span>
      </div>
    </DataPage>
  )
}

export function MatchDetailPage() {
  return (
    <DataPage
      eyebrow="FICHE MATCH"
      title="Rencontre non publiée."
      description="Une fiche de match n’est affichée qu’une fois ses informations vérifiées."
      icon={ClipboardList}
      emptyTitle="Cette rencontre n’est pas disponible."
      emptyDescription="Aucun détail, score ou événement n’a été inventé pour cette page. Revenez au calendrier pour consulter les rencontres publiées."
      backTo={{ label: 'Retour au calendrier', to: '/matchs' }}
    />
  )
}
