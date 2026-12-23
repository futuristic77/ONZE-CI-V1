import { createFileRoute } from '@tanstack/react-router'
import { PUBLIC_DATA_STATUS_LABELS, type PublicDataStatus } from '../lib/data-status.ts'
import { createGovernanceRepository, resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'

export async function handlePublicDataStatusGet(
  _request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  try {
    const effectiveEnv = resolveActivatedStagingRuntimeEnv(sourceEnv)
    const repo = createGovernanceRepository(effectiveEnv)
    const store = await repo.loadStore()

    const validatedMatchesCount = store.matches.filter((m) => m.validationStatus === 'validated').length
    const pendingMatchesCount = store.matches.filter((m) => m.validationStatus !== 'validated').length
    const validatedPlayersCount = store.players.filter(
      (p) =>
        p.validationStatus === 'validated' &&
        p.clubOwnershipVerified === true &&
        p.seasonVerified === true,
    ).length
    const standingsValidatedCount = store.supervisionTelemetry?.standingLifecycle?.validated ?? 0

    const sectionStatus = (validatedCount: number, demoFallbackNote: string): {
      status: PublicDataStatus
      label: string
      validatedCount: number
      note: string
    } => {
      if (validatedCount > 0) {
        return {
          status: 'official_verified',
          label: PUBLIC_DATA_STATUS_LABELS.official_verified,
          validatedCount,
          note: `${validatedCount} enregistrement(s) validé(s) disponible(s) en gouvernance ; aucune promotion automatique.`,
        }
      }
      return {
        status: 'demo',
        label: PUBLIC_DATA_STATUS_LABELS.demo,
        validatedCount: 0,
        note: demoFallbackNote,
      }
    }

    const payload = {
      ok: true,
      season: store.season,
      environmentMode: repo.environmentMode,
      realPublicationActive: false,
      labels: PUBLIC_DATA_STATUS_LABELS,
      counts: {
        canonicalClubs: store.clubs.length,
        validatedMatches: validatedMatchesCount,
        pendingOrBlockedMatches: pendingMatchesCount,
        validatedPlayers: validatedPlayersCount,
        validatedStandings: standingsValidatedCount,
      },
      sections: {
        accueil: sectionStatus(
          0,
          'Vitrine publique actuellement en mode démonstration séparée (données STAGING non publiées automatiquement).',
        ),
        matchs: sectionStatus(
          0,
          `Calendrier public en mode démonstration (${validatedMatchesCount} match(s) validé(s) en gouvernance STAGING, ${pendingMatchesCount} en attente/bloqué(s)).`,
        ),
        classement: sectionStatus(
          0,
          `Classement public en mode démonstration (${standingsValidatedCount} ligne(s) validée(s) en gouvernance STAGING).`,
        ),
        clubs: sectionStatus(
          0,
          `Annuaire public des clubs en mode démonstration (${store.clubs.length} identités canoniques en gouvernance).`,
        ),
        joueurs: {
          status: (validatedPlayersCount > 0 ? 'official_verified' : 'demo') as PublicDataStatus,
          label:
            validatedPlayersCount > 0
              ? PUBLIC_DATA_STATUS_LABELS.official_verified
              : PUBLIC_DATA_STATUS_LABELS.demo,
          validatedCount: validatedPlayersCount,
          note:
            validatedPlayersCount > 0
              ? `${validatedPlayersCount} fiche(s) joueur validée(s) disponible(s) via /api/players (bascule explicite Démonstration / Validées).`
              : 'Mode Démonstration actif par défaut ; aucune fiche non validée ou en quarantaine n’est exposée.',
        },
        statistiquesAvancees: {
          status: 'unavailable' as PublicDataStatus,
          label: PUBLIC_DATA_STATUS_LABELS.unavailable,
          validatedCount: 0,
          note: 'Les statistiques détaillées gratuites (passes décisives, possession, xG) restent marquées indisponibles sans estimation fictive.',
        },
      },
    }

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
      },
    })
  } catch {
    return new Response(
      JSON.stringify({
        ok: false,
        realPublicationActive: false,
        labels: PUBLIC_DATA_STATUS_LABELS,
        error: 'Statut de provenance momentanément indisponible.',
      }),
      {
        status: 503,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
      },
    )
  }
}

export const Route = createFileRoute('/api/public-data-status')({
  server: {
    handlers: {
      GET: ({ request }) => handlePublicDataStatusGet(request),
    },
  },
})
