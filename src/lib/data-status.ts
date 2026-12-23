export type PublicDataStatus =
  | 'official_verified'
  | 'external_unconfirmed'
  | 'historical'
  | 'demo'
  | 'unavailable'

export interface PublicDataStatusMeta {
  status: PublicDataStatus
  label: string
  shortLabel: string
  defaultDetail: string
  bannerVariant: 'is-validated' | 'is-demo' | 'is-external' | 'is-historical' | 'is-unavailable'
}

export const PUBLIC_DATA_STATUS_LABELS: Record<PublicDataStatus, string> = {
  official_verified: 'Donnée officielle vérifiée',
  external_unconfirmed: "Donnée issue d'une source externe non encore confirmée",
  historical: 'Donnée historique',
  demo: 'Donnée de démonstration',
  unavailable: 'Donnée indisponible',
}

export function getPublicDataStatusMeta(
  status: PublicDataStatus,
  detail?: string,
): PublicDataStatusMeta {
  switch (status) {
    case 'official_verified':
      return {
        status,
        label: PUBLIC_DATA_STATUS_LABELS.official_verified,
        shortLabel: 'OFFICIEL VÉRIFIÉ',
        defaultDetail:
          detail ||
          'Issue du cycle de gouvernance ONZE CI après vérification de saison, de provenance et arbitrage humain.',
        bannerVariant: 'is-validated',
      }
    case 'external_unconfirmed':
      return {
        status,
        label: PUBLIC_DATA_STATUS_LABELS.external_unconfirmed,
        shortLabel: 'SOURCE EXTERNE NON CONFIRMÉE',
        defaultDetail:
          detail ||
          'Collectée depuis une source publique mais toujours en attente de confirmation ou de réconciliation éditoriale.',
        bannerVariant: 'is-external',
      }
    case 'historical':
      return {
        status,
        label: PUBLIC_DATA_STATUS_LABELS.historical,
        shortLabel: 'ARCHIVE HISTORIQUE',
        defaultDetail:
          detail ||
          "Donnée d'archive rattachée à une saison antérieure, clairement distinguée de la saison active.",
        bannerVariant: 'is-historical',
      }
    case 'unavailable':
      return {
        status,
        label: PUBLIC_DATA_STATUS_LABELS.unavailable,
        shortLabel: 'INDISPONIBLE',
        defaultDetail:
          detail ||
          "Aucune source gratuite vérifiée ne fournit cette statistique pour le moment ; aucune valeur n'est inventée.",
        bannerVariant: 'is-unavailable',
      }
    case 'demo':
    default:
      return {
        status: 'demo',
        label: PUBLIC_DATA_STATUS_LABELS.demo,
        shortLabel: 'DÉMONSTRATION',
        defaultDetail:
          detail ||
          'Jeu de démonstration éditoriale ONZE CI, strictement séparé des enregistrements officiels de STAGING.',
        bannerVariant: 'is-demo',
      }
  }
}

export interface PublicSectionStatusSummary {
  section: string
  status: PublicDataStatus
  label: string
  note: string
}
