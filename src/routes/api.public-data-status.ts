import { createFileRoute } from '@tanstack/react-router'
import { PUBLIC_DATA_STATUS_LABELS, type PublicDataStatus } from '../lib/data-status.ts'
import { createGovernanceRepository, resolveActivatedStagingRuntimeEnv } from '../lib/server/admin-governance.ts'
import { loadPublishedPublicSnapshotAsync } from '../lib/server/staging-editorial-adapter.ts'

export async function handlePublicDataStatusGet(
  _request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<Response> {
  try {
    const effectiveEnv = resolveActivatedStagingRuntimeEnv(sourceEnv)
    const repo = createGovernanceRepository(effectiveEnv)
    const [store, snapshot] = await Promise.all([
      repo.loadStore(),
      loadPublishedPublicSnapshotAsync(effectiveEnv).catch(() => null),
    ])

    const validatedMatchesCount = store.matches.filter((m) => m.validationStatus === 'validated').length
    const pendingMatchesCount = store.matches.filter((m) => m.validationStatus !== 'validated').length
    const validatedPlayersCount = store.players.filter(
      (p) =>
        p.validationStatus === 'validated' &&
        p.clubOwnershipVerified === true &&
        p.seasonVerified === true,
    ).length
    const standingsValidatedCount =
      store.supervisionTelemetry?.standingLifecycle?.validated ??
      (store.standings ?? []).filter((s) => s.validationStatus === 'validated').length

    const pubClubsCount = snapshot?.clubs?.length ?? 0
    const pubMatchesCount = snapshot?.matches?.length ?? 0
    const pubStandingsCount = snapshot?.standings?.length ?? 0
    const pubPlayersCount = snapshot?.players?.length ?? 0
    const pubVerifiedScorersCount = (snapshot?.statsEntries ?? []).filter(
      (st) => st.category === 'scorer' && st.verified === true,
    ).length
    const pubVerifiedAssistsCount = (snapshot?.statsEntries ?? []).filter(
      (st) => st.category === 'assist' && st.verified === true,
    ).length
    const realPublicationActive =
      pubClubsCount > 0 || pubMatchesCount > 0 || pubStandingsCount > 0 || pubPlayersCount > 0

    const sectionStatus = (
      publishedCount: number,
      validatedCount: number,
      publishedNote: string,
      demoFallbackNote: string,
    ): {
      status: PublicDataStatus
      label: string
      validatedCount: number
      publishedCount: number
      note: string
    } => {
      if (publishedCount > 0) {
        return {
          status: 'official_verified',
          label: PUBLIC_DATA_STATUS_LABELS.official_verified,
          validatedCount,
          publishedCount,
          note: publishedNote,
        }
      }
      return {
        status: 'demo',
        label: PUBLIC_DATA_STATUS_LABELS.demo,
        validatedCount,
        publishedCount: 0,
        note: demoFallbackNote,
      }
    }

    const latestCollected =
      snapshot?.freshness?.lastCollectedAt ??
      store.sources
        .map((s) => s.lastCollectedAt)
        .filter((d): d is string => Boolean(d) && !Number.isNaN(Date.parse(d)))
        .sort((a, b) => Date.parse(b) - Date.parse(a))[0] ??
      null

    const payload = {
      ok: true,
      season: snapshot?.freshness?.season || store.season,
      environmentMode: repo.environmentMode,
      realPublicationActive,
      cacheVersion: snapshot?.cacheVersion ?? 0,
      freshness: {
        lastCollectedAt: latestCollected,
        lastVerifiedAt: snapshot?.freshness?.lastVerifiedAt ?? null,
        publishedAt: realPublicationActive ? (snapshot?.freshness?.publishedAt ?? snapshot?.updatedAt ?? null) : null,
        activeSources: snapshot?.freshness?.activeSources ?? store.sources.filter((s) => s.mode === 'scraper' && s.healthStatus !== 'blocked' && (s.observationsCount ?? 0) > 0).map((s) => s.source),
        liveMatchEnabled: false,
        autoPublishEnabled: false,
      },
      labels: PUBLIC_DATA_STATUS_LABELS,
      counts: {
        canonicalClubs: store.clubs.length,
        validatedMatches: validatedMatchesCount,
        pendingOrBlockedMatches: pendingMatchesCount,
        validatedPlayers: validatedPlayersCount,
        validatedStandings: standingsValidatedCount,
        publishedClubs: pubClubsCount,
        publishedMatches: pubMatchesCount,
        publishedStandings: pubStandingsCount,
        publishedPlayers: pubPlayersCount,
        publishedVerifiedScorers: pubVerifiedScorersCount,
        publishedVerifiedAssists: pubVerifiedAssistsCount,
      },
      sections: {
        accueil: sectionStatus(
          pubMatchesCount + pubStandingsCount + pubClubsCount,
          validatedMatchesCount + standingsValidatedCount + store.clubs.length,
          `Vitrine publique alimentée par la publication STAGING (${pubClubsCount} clubs, ${pubMatchesCount} matchs, ${pubStandingsCount} lignes de classement, ${pubPlayersCount} joueurs).`,
          'Vitrine publique actuellement en mode démonstration séparée (données STAGING non publiées automatiquement).',
        ),
        matchs: sectionStatus(
          pubMatchesCount,
          validatedMatchesCount,
          `${pubMatchesCount} rencontre(s) publiée(s) après validation humaine (${pendingMatchesCount} encore en attente ou arbitrable(s)).`,
          `Calendrier public en mode démonstration (${validatedMatchesCount} match(s) validé(s) en gouvernance STAGING, ${pendingMatchesCount} en attente/bloqué(s)).`,
        ),
        classement: sectionStatus(
          pubStandingsCount,
          standingsValidatedCount,
          `Classement officiel publié (${pubStandingsCount} équipe(s) vérifiées mathématiquement).`,
          `Classement public en mode démonstration (${standingsValidatedCount} ligne(s) validée(s) en gouvernance STAGING).`,
        ),
        clubs: sectionStatus(
          pubClubsCount,
          store.clubs.length,
          `Annuaire public alimenté par ${pubClubsCount} club(s) canonique(s) publié(s).`,
          `Annuaire public des clubs en mode démonstration (${store.clubs.length} identités canoniques en gouvernance).`,
        ),
        joueurs: {
          status: (pubPlayersCount > 0 || validatedPlayersCount > 0 ? 'official_verified' : 'demo') as PublicDataStatus,
          label:
            pubPlayersCount > 0 || validatedPlayersCount > 0
              ? PUBLIC_DATA_STATUS_LABELS.official_verified
              : PUBLIC_DATA_STATUS_LABELS.demo,
          validatedCount: validatedPlayersCount,
          publishedCount: pubPlayersCount,
          note:
            pubPlayersCount > 0
              ? `${pubPlayersCount} fiche(s) joueur publiée(s) et ${validatedPlayersCount} validée(s) dans STAGING (aucune fiche non vérifiée ou en quarantaine exposée).`
              : validatedPlayersCount > 0
                ? `${validatedPlayersCount} fiche(s) joueur validée(s) disponible(s) via /api/players (bascule explicite Démonstration / Validées).`
                : 'Mode Démonstration actif par défaut ; aucune fiche non validée ou en quarantaine n’est exposée.',
        },
        statistiquesAvancees: {
          status: (pubVerifiedScorersCount > 0 ? 'official_verified' : 'unavailable') as PublicDataStatus,
          label:
            pubVerifiedScorersCount > 0
              ? PUBLIC_DATA_STATUS_LABELS.official_verified
              : PUBLIC_DATA_STATUS_LABELS.unavailable,
          validatedCount: pubVerifiedScorersCount + pubVerifiedAssistsCount,
          publishedCount: pubVerifiedScorersCount + pubVerifiedAssistsCount,
          note:
            pubVerifiedScorersCount > 0
              ? `${pubVerifiedScorersCount} buteur(s) vérifié(s) publié(s). Passes décisives (${pubVerifiedAssistsCount}), possession et xG restent indisponibles sans source gratuite vérifiée.`
              : 'Les statistiques détaillées gratuites (passes décisives, possession, xG) restent marquées indisponibles sans estimation fictive.',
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
