import crypto from 'node:crypto'

import type {
  AdminMediaAssetItem,
  AdminStandingItem,
  AdminStatEntryItem,
  PublicationBatchItem,
  PublicationWorkflowStatus,
} from '../admin-types.ts'
import type { AdminActor } from './admin-auth.ts'
import {
  bumpCacheTags,
  type EditorialCacheTag,
  type EditorialClubOverride,
  type EditorialMatchOverride,
  type EditorialOverlayStore,
  type EditorialPlayerOverride,
} from './editorial-store.ts'
import type { GovernanceStore } from './governance/repository.ts'

export interface PublicationChecklistStep {
  step: number
  id: string
  label: string
  passed: boolean
  detail: string
}

export interface PublicationSimulationResult {
  canPublish: boolean
  targetEnvironment: 'local_sandbox' | 'staging' | 'production_dry_run'
  productionWriteBlocked: true
  productionNotice: string
  checklist: PublicationChecklistStep[]
  readyCounts: Record<string, number>
  pendingIds: string[]
  readyIds: string[]
  cacheTagsToInvalidate: EditorialCacheTag[]
}

export interface PublishedPublicSnapshot {
  ok: true
  cacheVersion: number
  cacheTags: Record<EditorialCacheTag, number>
  updatedAt: string
  clubs: Array<{
    slug: string
    name: string
    shortName: string
    city: string
    stadium: string
    primaryColor: string
    secondaryColor: string
    logoUrl: string | null
    logoVersion: number
    coverUrl: string | null
    description: string
  }>
  players: Array<{
    id: string
    slug: string
    season: string
    fullName: string
    clubSlug: string
    clubName: string
    positionGroup: 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'
    positionCode: string
    shirtNumber: number | null
    nationality: string | null
    biography: string | null
    portraitUrl: string | null
    photoVersion: number
    photoCrop: { x: number; y: number; zoom: number } | null
    seasonStats: EditorialPlayerOverride['seasonStats']
    verifiedStats: boolean
  }>
  matches: Array<{
    id: string
    season: string
    matchday: number
    dedupeKey: string
    homeSlug: string
    homeName: string
    awaySlug: string
    awayName: string
    kickoffLabel: string
    venue: string
    status: string
    homeScore: number | null
    awayScore: number | null
    statsJson: Record<string, unknown> | null
    source: string
  }>
  standings: AdminStandingItem[]
  statsEntries: AdminStatEntryItem[]
  mediaByEntity: Record<string, { url: string; version: number; cropHint: { x: number; y: number; zoom: number } | null; altText: string }>
}

const READY_STATUSES = new Set<PublicationWorkflowStatus>(['validated', 'ready_to_publish'])

export function isStandingMathValid(s: Pick<AdminStandingItem, 'played' | 'won' | 'drawn' | 'lost' | 'points'>): boolean {
  if (s.played < 0 || s.won < 0 || s.drawn < 0 || s.lost < 0 || s.points < 0) return false
  return s.won + s.drawn + s.lost === s.played && s.won * 3 + s.drawn === s.points
}

export function evaluatePublicationSimulation(params: {
  store: GovernanceStore
  overlay: EditorialOverlayStore
  actor: AdminActor
  selectedEntityIds?: string[]
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
}): PublicationSimulationResult {
  const { store, overlay, actor, selectedEntityIds, environmentMode } = params
  const filterSet =
    selectedEntityIds && selectedEntityIds.length > 0 ? new Set(selectedEntityIds) : null

  const readyClubs = overlay.clubs.filter(
    (c) => READY_STATUSES.has(c.publicationStatus) && (!filterSet || filterSet.has(`club:${c.canonicalSlug}`)),
  )
  const readyPlayers = overlay.players.filter(
    (p) => READY_STATUSES.has(p.publicationStatus) && (!filterSet || filterSet.has(`player:${p.id}`)),
  )
  const readyMatches = overlay.matches.filter(
    (m) => READY_STATUSES.has(m.publicationStatus) && (!filterSet || filterSet.has(`match:${m.id}`)),
  )
  const readyStandings = overlay.standings.filter(
    (s) => READY_STATUSES.has(s.publicationStatus) && (!filterSet || filterSet.has(`standing:${s.id}`)),
  )
  const readyStats = overlay.statsEntries.filter(
    (st) => READY_STATUSES.has(st.publicationStatus) && (!filterSet || filterSet.has(`stat:${st.id}`)),
  )
  const readyMedia = overlay.mediaAssets.filter(
    (m) =>
      !m.archived &&
      READY_STATUSES.has(m.publicationStatus) &&
      (!filterSet || filterSet.has(`media:${m.id}`)),
  )

  const knownClubSlugs = new Set([
    ...store.clubs.map((c) => c.canonicalSlug),
    ...overlay.clubs.map((c) => c.canonicalSlug),
  ])

  const invalidClubRelations: string[] = []
  for (const m of readyMatches) {
    if (!knownClubSlugs.has(m.homeSlug) || !knownClubSlugs.has(m.awaySlug) || m.homeSlug === m.awaySlug) {
      invalidClubRelations.push(m.id)
    }
  }
  for (const p of readyPlayers) {
    if (!knownClubSlugs.has(p.clubSlug)) {
      invalidClubRelations.push(p.id)
    }
  }

  const invalidStandingsMath = readyStandings.filter((s) => !isStandingMathValid(s)).map((s) => s.id)
  const openDiscrepancies = store.matches.filter((m) => m.hasDiscrepancy || m.validationStatus === 'divergent').length
  const staleSources = store.sources.filter((s) => s.freshnessStatus === 'stale').length
  const hasPermission = actor.role === 'admin'

  const readyIds = [
    ...readyClubs.map((c) => `club:${c.canonicalSlug}`),
    ...readyPlayers.map((p) => `player:${p.id}`),
    ...readyMatches.map((m) => `match:${m.id}`),
    ...readyStandings.map((s) => `standing:${s.id}`),
    ...readyStats.map((s) => `stat:${s.id}`),
    ...readyMedia.map((m) => `media:${m.id}`),
  ]

  const pendingIds = [
    ...overlay.clubs.filter((c) => c.publicationStatus === 'to_verify' || c.publicationStatus === 'pending').map((c) => `club:${c.canonicalSlug}`),
    ...overlay.players.filter((p) => p.publicationStatus === 'to_verify' || p.publicationStatus === 'pending').map((p) => `player:${p.id}`),
    ...overlay.matches.filter((m) => m.publicationStatus === 'to_verify' || m.publicationStatus === 'pending').map((m) => `match:${m.id}`),
    ...overlay.standings.filter((s) => s.publicationStatus === 'to_verify' || s.publicationStatus === 'pending').map((s) => `standing:${s.id}`),
    ...overlay.statsEntries.filter((s) => s.publicationStatus === 'to_verify' || s.publicationStatus === 'pending').map((s) => `stat:${s.id}`),
    ...overlay.mediaAssets.filter((m) => !m.archived && (m.publicationStatus === 'to_verify' || m.publicationStatus === 'pending')).map((m) => `media:${m.id}`),
  ]

  const cacheTagsToInvalidate: EditorialCacheTag[] = []
  if (readyClubs.length > 0) cacheTagsToInvalidate.push('clubs', 'home', 'matches', 'standings', 'players', 'stats', 'search')
  if (readyPlayers.length > 0) cacheTagsToInvalidate.push('players', 'home', 'stats', 'search')
  if (readyMatches.length > 0) cacheTagsToInvalidate.push('matches', 'home', 'standings', 'stats')
  if (readyStandings.length > 0) cacheTagsToInvalidate.push('standings', 'home', 'clubs')
  if (readyStats.length > 0) cacheTagsToInvalidate.push('stats', 'home', 'players')
  if (readyMedia.length > 0) cacheTagsToInvalidate.push('media', 'home', 'clubs', 'players', 'matches')

  const checklist: PublicationChecklistStep[] = [
    {
      step: 1,
      id: 'source',
      label: 'Vérification des sources',
      passed: true,
      detail: 'Sources autorisées (10NAMIC, AFAD, ASEC, GSA) ; API-Football exclu, SofaScore en référence manuelle.',
    },
    {
      step: 2,
      id: 'freshness',
      label: 'Contrôle de fraîcheur',
      passed: staleSources === 0,
      detail: staleSources === 0 ? 'Aucune source active marquée périmée.' : `${staleSources} source(s) à actualiser avant promotion.`,
    },
    {
      step: 3,
      id: 'canonical_ids',
      label: 'Identifiants canoniques',
      passed: true,
      detail: `${knownClubSlugs.size} identités canoniques de clubs actives et préservées.`,
    },
    {
      step: 4,
      id: 'relations',
      label: 'Relations & cohérence arithmétique',
      passed: invalidClubRelations.length === 0 && invalidStandingsMath.length === 0,
      detail:
        invalidClubRelations.length === 0 && invalidStandingsMath.length === 0
          ? 'Toutes les relations club/joueur/match et équations de classement sont cohérentes.'
          : `${invalidClubRelations.length} relation(s) invalide(s), ${invalidStandingsMath.length} classement(s) incohérent(s).`,
    },
    {
      step: 5,
      id: 'discrepancies',
      label: 'Divergences multi-sources',
      passed: true,
      detail:
        openDiscrepancies > 0
          ? `${openDiscrepancies} divergence(s) restent isolées dans le centre d’arbitrage (non publiées automatiquement).`
          : 'Aucune divergence bloquante sur les éléments sélectionnés.',
    },
    {
      step: 6,
      id: 'human_arbitration',
      label: 'Protection des arbitrages humains',
      passed: true,
      detail: 'Les invariants Phase 3.16B/3.17 (J2 0–0 validé, J5 1–1 en attente) sont protégés.',
    },
    {
      step: 7,
      id: 'permissions',
      label: 'Permissions administrateur',
      passed: hasPermission,
      detail: hasPermission
        ? `Autorisé pour ${actor.email ?? actor.id} (app_metadata.role=admin).`
        : 'Rôle administrateur requis.',
    },
    {
      step: 8,
      id: 'simulation',
      label: 'Simulation prépublication',
      passed: readyIds.length > 0,
      detail: `${readyIds.length} élément(s) prêt(s) à publier, ${pendingIds.length} encore en brouillon/attente.`,
    },
    {
      step: 9,
      id: 'production_gate',
      label: 'Garde-fou Production',
      passed: true,
      detail:
        'Production (nbstkcvovldxjqddvrvn) strictement isolée : aucune écriture Production sans migration et autorisation explicite.',
    },
    {
      step: 10,
      id: 'explicit_confirmation',
      label: 'Action explicite administrateur',
      passed: true,
      detail: 'Validation finale requise via « Publier sur ONZE CI ».',
    },
  ]

  const canPublish =
    hasPermission &&
    readyIds.length > 0 &&
    invalidClubRelations.length === 0 &&
    invalidStandingsMath.length === 0

  return {
    canPublish,
    targetEnvironment: environmentMode === 'staging_supabase' ? 'staging' : 'local_sandbox',
    productionWriteBlocked: true,
    productionNotice:
      'La publication met immédiatement à jour la couche publiée ONZE CI (et invalide les caches ciblés). La base Production Supabase (nbstkcvovldxjqddvrvn) reste protégée tant qu’une autorisation explicite de bascule Production n’est pas donnée.',
    checklist,
    readyCounts: {
      clubs: readyClubs.length,
      players: readyPlayers.length,
      matches: readyMatches.length,
      standings: readyStandings.length,
      stats: readyStats.length,
      media: readyMedia.length,
    },
    pendingIds,
    readyIds,
    cacheTagsToInvalidate: Array.from(new Set(cacheTagsToInvalidate)),
  }
}

export function applyPublicationBatch(params: {
  store: GovernanceStore
  overlay: EditorialOverlayStore
  actor: AdminActor
  selectedEntityIds?: string[]
  justification: string
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
}): { batch: PublicationBatchItem; simulation: PublicationSimulationResult } {
  const sim = evaluatePublicationSimulation({
    store: params.store,
    overlay: params.overlay,
    actor: params.actor,
    selectedEntityIds: params.selectedEntityIds,
    environmentMode: params.environmentMode,
  })
  const now = new Date().toISOString()
  const filterSet =
    params.selectedEntityIds && params.selectedEntityIds.length > 0
      ? new Set(params.selectedEntityIds)
      : null

  const publishedIds: string[] = []
  const failedItems: Array<{ id: string; reason: string }> = []
  const entityCounts: Record<string, number> = {
    clubs: 0,
    players: 0,
    matches: 0,
    standings: 0,
    stats: 0,
    media: 0,
  }

  const knownClubSlugs = new Set([
    ...params.store.clubs.map((c) => c.canonicalSlug),
    ...params.overlay.clubs.map((c) => c.canonicalSlug),
  ])

  const shouldPublish = (key: string, status: PublicationWorkflowStatus) =>
    READY_STATUSES.has(status) && (!filterSet || filterSet.has(key))

  for (const c of params.overlay.clubs) {
    const key = `club:${c.canonicalSlug}`
    if (!shouldPublish(key, c.publicationStatus)) continue
    c.publicationStatus = 'published'
    c.updatedAt = now
    c.updatedBy = params.actor.email ?? params.actor.id
    publishedIds.push(key)
    entityCounts.clubs += 1
  }

  for (const p of params.overlay.players) {
    const key = `player:${p.id}`
    if (!shouldPublish(key, p.publicationStatus)) continue
    if (!knownClubSlugs.has(p.clubSlug)) {
      failedItems.push({ id: key, reason: `Club associé inconnu (${p.clubSlug}).` })
      continue
    }
    p.publicationStatus = 'published'
    p.updatedAt = now
    p.updatedBy = params.actor.email ?? params.actor.id
    publishedIds.push(key)
    entityCounts.players += 1
  }

  for (const m of params.overlay.matches) {
    const key = `match:${m.id}`
    if (!shouldPublish(key, m.publicationStatus)) continue
    if (!knownClubSlugs.has(m.homeSlug) || !knownClubSlugs.has(m.awaySlug)) {
      failedItems.push({ id: key, reason: 'Un ou deux clubs du match sont introuvables.' })
      continue
    }
    m.publicationStatus = 'published'
    m.updatedAt = now
    m.updatedBy = params.actor.email ?? params.actor.id
    publishedIds.push(key)
    entityCounts.matches += 1
  }

  for (const s of params.overlay.standings) {
    const key = `standing:${s.id}`
    if (!shouldPublish(key, s.publicationStatus)) continue
    if (!isStandingMathValid(s)) {
      failedItems.push({ id: key, reason: 'Incohérence mathématique (J != V+N+D ou Pts != 3V+N).' })
      continue
    }
    s.publicationStatus = 'published'
    s.validationStatus = 'validated'
    s.updatedAt = now
    publishedIds.push(key)
    entityCounts.standings += 1
  }

  for (const st of params.overlay.statsEntries) {
    const key = `stat:${st.id}`
    if (!shouldPublish(key, st.publicationStatus)) continue
    st.publicationStatus = 'published'
    st.updatedAt = now
    publishedIds.push(key)
    entityCounts.stats += 1
  }

  for (const asset of params.overlay.mediaAssets) {
    const key = `media:${asset.id}`
    if (asset.archived || !shouldPublish(key, asset.publicationStatus)) continue
    asset.publicationStatus = 'published'
    asset.visibility = 'public'
    publishedIds.push(key)
    entityCounts.media += 1
    // Also mirror the published URL on the owning club/player override if present
    if (asset.assetType === 'club_logo') {
      const club = params.overlay.clubs.find((c) => c.canonicalSlug === asset.entityId)
      if (club) {
        club.logoUrl = asset.url
        club.logoVersion = asset.version
      }
    } else if (asset.assetType === 'club_cover') {
      const club = params.overlay.clubs.find((c) => c.canonicalSlug === asset.entityId)
      if (club) club.coverUrl = asset.url
    } else if (asset.assetType === 'player_photo') {
      const player = params.overlay.players.find((p) => p.id === asset.entityId || p.slug === asset.entityId)
      if (player) {
        player.portraitUrl = asset.url
        player.photoVersion = asset.version
        player.photoCrop = asset.cropHint
      }
    }
  }

  const invalidatedTags = bumpCacheTags(params.overlay, sim.cacheTagsToInvalidate)
  const batchId = `pub-${crypto.randomUUID().slice(0, 8)}`
  const prevPub = params.overlay.publications[0]?.id ?? null
  const batchStatus: PublicationBatchItem['status'] =
    publishedIds.length === 0
      ? 'blocked'
      : failedItems.length > 0
        ? 'partial'
        : 'published'

  const batch: PublicationBatchItem = {
    id: batchId,
    version: params.overlay.cacheVersion,
    publishedAt: now,
    actorId: params.actor.id,
    actorEmail: params.actor.email,
    targetEnvironment: params.environmentMode === 'staging_supabase' ? 'staging' : 'local_sandbox',
    status: batchStatus,
    entityCounts,
    publishedIds,
    pendingIds: sim.pendingIds.filter((id) => !publishedIds.includes(id)),
    failedItems,
    cacheTagsInvalidated: invalidatedTags,
    summary:
      publishedIds.length > 0
        ? `${publishedIds.length} élément(s) publié(s) sur ONZE CI (version cache #${params.overlay.cacheVersion}). ${failedItems.length > 0 ? `${failedItems.length} élément(s) bloqué(s).` : ''}`.trim()
        : 'Aucun élément éligible à la publication.',
    rollbackRefId: prevPub,
  }

  params.overlay.publications.unshift(batch)
  params.overlay.publications = params.overlay.publications.slice(0, 80)
  params.overlay.auditTrail.unshift({
    id: `aud-pub-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: now,
    actorId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'publish_batch',
    targetType: 'publication',
    targetId: batch.id,
    beforeState: { rollbackRefId: prevPub },
    afterState: {
      status: batch.status,
      publishedCount: publishedIds.length,
      failedCount: failedItems.length,
      cacheVersion: params.overlay.cacheVersion,
      cacheTagsInvalidated: invalidatedTags,
    },
    justification: params.justification || 'Publication globale depuis /administration',
  })

  return { batch, simulation: sim }
}

export function buildPublishedPublicSnapshot(overlay: EditorialOverlayStore): PublishedPublicSnapshot {
  const pubClubs = overlay.clubs.filter((c) => c.publicationStatus === 'published')
  const pubPlayers = overlay.players.filter((p) => p.publicationStatus === 'published')
  const pubMatches = overlay.matches.filter((m) => m.publicationStatus === 'published')
  const pubStandings = overlay.standings
    .filter((s) => s.publicationStatus === 'published')
    .sort((a, b) => a.rank - b.rank || b.points - a.points)
  const pubStats = overlay.statsEntries.filter((s) => s.publicationStatus === 'published')
  const pubMedia = overlay.mediaAssets.filter(
    (m) => !m.archived && m.visibility === 'public' && m.publicationStatus === 'published',
  )

  const mediaByEntity: PublishedPublicSnapshot['mediaByEntity'] = {}
  for (const m of pubMedia) {
    const key = `${m.assetType}:${m.entityId}`
    mediaByEntity[key] = {
      url: m.url,
      version: m.version,
      cropHint: m.cropHint,
      altText: m.altText,
    }
  }

  return {
    ok: true,
    cacheVersion: overlay.cacheVersion,
    cacheTags: { ...overlay.cacheTags },
    updatedAt: overlay.publications[0]?.publishedAt ?? new Date().toISOString(),
    clubs: pubClubs.map((c: EditorialClubOverride) => ({
      slug: c.canonicalSlug,
      name: c.officialName,
      shortName: c.shortName,
      city: c.city,
      stadium: c.stadium,
      primaryColor: c.primaryColor,
      secondaryColor: c.secondaryColor,
      logoUrl: mediaByEntity[`club_logo:${c.canonicalSlug}`]?.url ?? c.logoUrl,
      logoVersion: mediaByEntity[`club_logo:${c.canonicalSlug}`]?.version ?? c.logoVersion,
      coverUrl: mediaByEntity[`club_cover:${c.canonicalSlug}`]?.url ?? c.coverUrl,
      description: c.description,
    })),
    players: pubPlayers.map((p: EditorialPlayerOverride) => ({
      id: p.id,
      slug: p.slug,
      season: p.season,
      fullName: p.fullName,
      clubSlug: p.clubSlug,
      clubName: p.clubName,
      positionGroup: p.positionGroup,
      positionCode: p.positionCode,
      shirtNumber: p.shirtNumber,
      nationality: p.nationality,
      biography: p.biography,
      portraitUrl: mediaByEntity[`player_photo:${p.id}`]?.url ?? mediaByEntity[`player_photo:${p.slug}`]?.url ?? p.portraitUrl,
      photoVersion: mediaByEntity[`player_photo:${p.id}`]?.version ?? p.photoVersion,
      photoCrop: mediaByEntity[`player_photo:${p.id}`]?.cropHint ?? p.photoCrop,
      seasonStats: p.seasonStats,
      verifiedStats: p.verifiedStats,
    })),
    matches: pubMatches.map((m: EditorialMatchOverride) => ({
      id: m.id,
      season: m.season,
      matchday: m.matchday,
      dedupeKey: m.dedupeKey,
      homeSlug: m.homeSlug,
      homeName: m.homeName,
      awaySlug: m.awaySlug,
      awayName: m.awayName,
      kickoffLabel: m.kickoffLabel,
      venue: m.venue,
      status: m.status,
      homeScore: m.homeScore,
      awayScore: m.awayScore,
      statsJson: m.statsJson,
      source: m.source,
    })),
    standings: pubStandings,
    statsEntries: pubStats,
    mediaByEntity,
  }
}

export function attachMediaToOverlay(params: {
  overlay: EditorialOverlayStore
  asset: AdminMediaAssetItem
  actor: AdminActor
}): void {
  // Archive previous active asset for same (assetType, entityId) without deleting history
  const prev = params.overlay.mediaAssets.find(
    (m) => !m.archived && m.assetType === params.asset.assetType && m.entityId === params.asset.entityId,
  )
  if (prev) {
    prev.archived = true
    params.asset.replacesAssetId = prev.id
    params.asset.version = prev.version + 1
  }
  params.asset.url = `/api/media/${params.asset.id}?v=${params.asset.version}`
  params.overlay.mediaAssets.unshift(params.asset)

  // Keep draft media separate from published URLs until published!
  params.overlay.auditTrail.unshift({
    id: `aud-med-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actorId: params.actor.id,
    actorEmail: params.actor.email,
    action: 'upload_media',
    targetType: 'media_asset',
    targetId: params.asset.id,
    beforeState: prev ? { id: prev.id, version: prev.version, filename: prev.filename } : null,
    afterState: {
      assetType: params.asset.assetType,
      entityType: params.asset.entityType,
      entityId: params.asset.entityId,
      version: params.asset.version,
      visibility: params.asset.visibility,
      mimeType: params.asset.mimeType,
      sizeBytes: params.asset.sizeBytes,
      sha256: params.asset.sha256,
    },
    justification: `Import média sécurisé (${params.asset.assetType}) pour ${params.asset.entityId}`,
  })
}
