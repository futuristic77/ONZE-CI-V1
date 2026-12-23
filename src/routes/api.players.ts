import { createFileRoute } from '@tanstack/react-router'
import type { AdminPlayerGovernanceItem } from '../lib/admin-types.ts'
import { adaptValidatedGovernancePlayer, DEFAULT_SEASON, type PublicPlayerRecord } from '../lib/player-analytics.ts'
import { createGovernanceRepository, resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'

function sanitizePublicPlayer(player: PublicPlayerRecord): PublicPlayerRecord {
  // Ne jamais exposer publiquement d'e-mail ou d'identifiant interne d'administrateur.
  const hasActor = Boolean(player.evaluation.validatedBy)
  return {
    ...player,
    evaluation: {
      ...player.evaluation,
      validatedBy: hasActor ? 'Comité éditorial ONZE CI' : null,
      history: player.evaluation.history.map((h) => ({
        ...h,
        actor: h.actor ? 'Comité éditorial ONZE CI' : '',
      })),
    },
  }
}

export async function handlePublicPlayersGet(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  const url = new URL(request.url)
  const requestedSeason = url.searchParams.get('season')?.trim() || ''

  try {
    const effectiveEnv = resolveActivatedStagingRuntimeEnv(sourceEnv)
    const repo = createGovernanceRepository(effectiveEnv)
    const store = await repo.loadStore()

    // Filtrage strict : seuls les joueurs avec appartenance club + saison + statut 'validated' sont exposés.
    const validatedPlayers: PublicPlayerRecord[] = store.players
      .filter(
        (p: AdminPlayerGovernanceItem) =>
          p.validationStatus === 'validated' &&
          p.clubOwnershipVerified === true &&
          p.seasonVerified === true &&
          (!requestedSeason || p.season === requestedSeason),
      )
      .map((p) => adaptValidatedGovernancePlayer(p))
      .filter((p): p is PublicPlayerRecord => p !== null)
      .map(sanitizePublicPlayer)

    const availableSeasons = Array.from(
      new Set([DEFAULT_SEASON, store.season, ...validatedPlayers.map((p) => p.season)]),
    ).sort((a, b) => b.localeCompare(a))

    return new Response(
      JSON.stringify({
        ok: true,
        season: requestedSeason || store.season || DEFAULT_SEASON,
        availableSeasons,
        validatedCount: validatedPlayers.length,
        players: validatedPlayers,
        provenance: {
          mode: repo.environmentMode,
          quarantinedExcluded: true,
          note: 'Seuls les joueurs validés éditorialement avec vérification club et saison sont publiés.',
        },
      }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'cache-control': 'no-store',
        },
      },
    )
  } catch {
    return new Response(
      JSON.stringify({
        ok: false,
        season: requestedSeason || DEFAULT_SEASON,
        availableSeasons: [DEFAULT_SEASON],
        validatedCount: 0,
        players: [],
        error: 'Lecture des joueurs validés momentanément indisponible.',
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

export const Route = createFileRoute('/api/players')({
  server: {
    handlers: {
      GET: ({ request }) => handlePublicPlayersGet(request),
    },
  },
})
