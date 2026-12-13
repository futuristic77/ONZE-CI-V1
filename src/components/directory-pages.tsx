import { ArrowUpRight, Shield, UserRound } from 'lucide-react'
import { DataPage } from '@/components/data-page'

export function ClubsPage() {
  return (
    <DataPage
      eyebrow="RÉFÉRENTIEL"
      title="Les clubs."
      description="Identités, effectifs par saison et rencontres associées, réunis dans un référentiel clair."
      icon={Shield}
      emptyTitle="Aucun club publié."
      emptyDescription="Les fiches club seront ajoutées après validation des noms, écussons et informations de saison."
    >
      <div className="empty-details"><span><Shield aria-hidden="true" size={16} /> Fiches vérifiées</span><span><ArrowUpRight aria-hidden="true" size={16} /> Effectifs par saison</span></div>
    </DataPage>
  )
}

export function ClubDetailPage() {
  return (
    <DataPage
      eyebrow="FICHE CLUB"
      title="Fiche club indisponible."
      description="Les informations d’un club doivent être confirmées avant leur publication."
      icon={Shield}
      emptyTitle="Ce club n’a pas encore de fiche."
      emptyDescription="Aucune identité, statistique ou rencontre n’est affichée sans source vérifiée."
      backTo={{ label: 'Retour aux clubs', to: '/clubs' }}
    />
  )
}

export function PlayersPage() {
  return (
    <DataPage
      eyebrow="PROFILS JOUEURS"
      title="Les joueurs."
      description="Des profils documentés, liés à leurs clubs, saisons et statistiques de compétition."
      icon={UserRound}
      emptyTitle="Aucun profil publié."
      emptyDescription="Aucun nom, portrait ou statistique de joueur fictif n’est utilisé dans cette démonstration."
    >
      <div className="empty-details"><span><UserRound aria-hidden="true" size={16} /> Profils validés</span><span><Shield aria-hidden="true" size={16} /> Clubs et saisons associés</span></div>
    </DataPage>
  )
}

export function PlayerDetailPage() {
  return (
    <DataPage
      eyebrow="PROFIL JOUEUR"
      title="Profil non disponible."
      description="Les profils seront publiés uniquement avec des informations vérifiées et attribuées à une source."
      icon={UserRound}
      emptyTitle="Aucun profil joueur à afficher."
      emptyDescription="Cette démonstration ne crée pas de joueurs fictifs ni de statistiques personnelles inventées."
      backTo={{ label: 'Retour aux joueurs', to: '/joueurs' }}
    />
  )
}
