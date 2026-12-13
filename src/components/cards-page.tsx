import { Layers3, ShieldCheck, UserRound } from 'lucide-react'
import { DataPage } from '@/components/data-page'

export function CardsPage() {
  return (
    <DataPage
      eyebrow="COLLECTION ONZE CI"
      title="Les cartes joueurs."
      description="Une collection éditoriale à construire à partir de profils autorisés, sourcés et rattachés à une saison."
      icon={Layers3}
      emptyTitle="La collection attend ses profils vérifiés."
      emptyDescription="Aucune carte nominative ou statistique fictive n’est affichée. Le gabarit sera alimenté quand les profils joueurs auront été validés."
    >
      <div className="card-template" aria-label="Gabarit de carte joueur sans profil">
        <div className="card-template-top"><ShieldCheck aria-hidden="true" size={18} /><span>GABARIT · SANS PROFIL</span></div>
        <div className="card-template-body"><div className="card-template-avatar"><UserRound aria-hidden="true" size={32} /></div><div><strong>Carte joueur</strong><span>Nom et club après validation</span></div></div>
        <div className="card-template-bottom"><span>SAISON À CONFIRMER</span><span>ONZE CI</span></div>
      </div>
    </DataPage>
  )
}
