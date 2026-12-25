import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type {
  AdminGovernanceState,
  AdminMatchItem,
  AdminPlayerGovernanceItem,
  AnomalyProposalItem,
  BlockingReasonSummary,
  CadencePolicySummary,
  CanonicalClubItem,
  ClubAliasItem,
  LifecycleSummary,
  MatchArbitrationAction,
} from '../../admin-types.ts'
import {
  EXPECTED_STAGING_PROJECT_REF,
  isStrongCollectorToken,
  resolveStrictStagingAuthConfig,
  type AdminActor,
} from '../admin-auth.ts'
import {
  buildPythonChildEnv,
  redactSecrets,
  runReadOnlyStagingCheck,
  runStagingPipelineFromServer,
} from '../python-scraper-bridge.ts'
import {
  comparePlayerNames,
  detectAliasCollision,
  normalizeAliasKey,
  playerTokenSignature,
} from './canonical-aliases.ts'
import {
  GovernanceError,
  type ApprovedAliasRow,
  type GovernanceRepository,
  type GovernanceStore,
  type StorageMode,
} from './repository.ts'
import { SandboxGovernanceRepository, loadSandboxStoreSync } from './sandbox-repository.ts'
import { StagingSupabaseGovernanceRepository, type FetchLike } from './staging-repository.ts'

export { GovernanceError, normalizeAliasKey }
export type { GovernanceRepository, GovernanceStore, StorageMode }

export function resolveAdminStorageMode(sourceEnv: NodeJS.ProcessEnv = process.env): StorageMode {
  const raw = (sourceEnv.ONZE_ADMIN_STORAGE_MODE ?? '').trim().toLowerCase()
  if (raw === 'staging' || raw === 'staging_supabase') {
    return 'staging'
  }
  return 'sandbox'
}

/**
 * Automatically enables `ONZE_ADMIN_STORAGE_MODE=staging` and `ONZE_ADMIN_USE_ATOMIC_RPCS=1`
 * for live server route execution ONLY when `ONZE_ADMIN_STORAGE_MODE` is unset AND all
 * isolated STAGING credentials + a strong collector token are verified in runtime env.
 * Never activates on Production collisions, local mock URLs, or partial configs.
 */
export function resolveActivatedStagingRuntimeEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  if ((sourceEnv.ONZE_ADMIN_STORAGE_MODE ?? '').trim()) {
    return sourceEnv
  }
  const stagingCfg = resolveStrictStagingAuthConfig(sourceEnv)
  if (
    stagingCfg.ok &&
    !stagingCfg.isLocalMock &&
    stagingCfg.projectRef === EXPECTED_STAGING_PROJECT_REF &&
    isStrongCollectorToken(sourceEnv.ONZE_INTERNAL_COLLECTOR_TOKEN)
  ) {
    return {
      ...sourceEnv,
      ONZE_ADMIN_STORAGE_MODE: 'staging',
      ONZE_ADMIN_USE_ATOMIC_RPCS: (sourceEnv.ONZE_ADMIN_USE_ATOMIC_RPCS ?? '').trim() || '1',
    }
  }
  return sourceEnv
}

/**
 * Resolves the active repository based strictly on `ONZE_ADMIN_STORAGE_MODE`.
 * - Default (`sandbox` / unset): `SandboxGovernanceRepository` (non-destructive local JSON).
 * - Explicit `staging`: `StagingSupabaseGovernanceRepository` — FAILS CLOSED if STAGING
 *   variables are absent, invalid, or collide with Production. NEVER falls back to sandbox!
 */
export function createGovernanceRepository(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { fetchImpl?: FetchLike; allowLocalMockOrigin?: boolean } = {},
): GovernanceRepository {
  const mode = resolveAdminStorageMode(sourceEnv)
  if (mode === 'staging') {
    return new StagingSupabaseGovernanceRepository(sourceEnv, options)
  }
  return new SandboxGovernanceRepository(sourceEnv)
}

function normalizePlayerNameKey(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const UNLOCK_CONDITION_BY_CODE: Record<string, string> = {
  NOT_VALIDATED_PENDING: "Valider l'entité dans /administration > Arbitrage éditorial après vérification.",
  PENDING_CLUB_ALIAS: 'Approuver ou rejeter l’alias dynamique de club proposé dans /administration > Clubs & alias.',
  REJECTED_STATUS: 'Confirmer si la fiche reste hors périmètre ou émettre une décision éditoriale tracée.',
  QUARANTINED_RECORD: 'Confirmer si l’archive historique reste hors périmètre ou émettre une décision éditoriale tracée.',
  SEASON_CONFLICTING: 'Exclure les données d’une autre saison ou aligner la source sur la saison cible.',
  SEASON_INFERRED_UNCONFIRMED: 'Obtenir une mention explicite de saison dans la source ou confirmer manuellement la saison.',
  SEASON_UNKNOWN: 'Collecter une page portant explicitement la saison cible avant toute validation.',
  OPEN_DISCREPANCY: 'Arbitrer la divergence multi-sources dans /administration > Divergences et arbitrage.',
  PLAYER_OWNERSHIP_UNVERIFIED: 'Collecter la fiche joueur depuis le site officiel du club propriétaire.',
  PLAYER_CROSS_CLUB_CONFLICT: "Trancher l'appartenance exacte du joueur entre les clubs en conflit.",
  OPEN_BLOCKING_ANOMALY: 'Traiter la proposition d’anomalie correspondante dans /administration > Sources & anomalies.',
  STALE_DATA: 'Relancer le collecteur de la source concernée puis re-évaluer la prévalidation.',
}

export const DEFAULT_CADENCE_POLICIES: CadencePolicySummary[] = [
  {
    scope: 'live_match',
    labelFr: 'Suivi match en direct',
    enabled: false,
    mode: 'disabled_no_realtime_source',
    normalIntervalSeconds: null,
    matchdayIntervalSeconds: null,
    staleAfterSeconds: 900,
    supportsLiveFeed: false,
    noteFr:
      'Désactivé honnêtement : aucune source gratuite ne fournit de flux temps réel minute-par-minute fiable pour la Ligue 1 ivoirienne.',
  },
  {
    scope: 'calendar',
    labelFr: 'Calendrier et journées',
    enabled: true,
    mode: 'adaptive',
    normalIntervalSeconds: 21600,
    matchdayIntervalSeconds: 3600,
    staleAfterSeconds: 86400,
    supportsLiveFeed: false,
    noteFr: 'Actualisation toutes les 6h hors journée, resserrée à 1h en fenêtre de journée.',
  },
  {
    scope: 'results',
    labelFr: 'Résultats et scores finaux',
    enabled: true,
    mode: 'adaptive',
    normalIntervalSeconds: 14400,
    matchdayIntervalSeconds: 900,
    staleAfterSeconds: 21600,
    supportsLiveFeed: false,
    noteFr: 'Actualisation toutes les 4h hors journée, resserrée à 15min les jours de match.',
  },
  {
    scope: 'standings',
    labelFr: 'Classement Ligue 1',
    enabled: true,
    mode: 'adaptive',
    normalIntervalSeconds: 21600,
    matchdayIntervalSeconds: 1800,
    staleAfterSeconds: 43200,
    supportsLiveFeed: false,
    noteFr: 'Actualisation toutes les 6h hors journée, resserrée à 30min après les rencontres.',
  },
  {
    scope: 'players_stats',
    labelFr: 'Effectifs et statistiques joueurs',
    enabled: true,
    mode: 'periodic',
    normalIntervalSeconds: 86400,
    matchdayIntervalSeconds: 43200,
    staleAfterSeconds: 172800,
    supportsLiveFeed: false,
    noteFr: 'Actualisation quotidienne (24h) des pages officielles clubs et effectifs.',
  },
]

function evaluateGovernanceLifecycle(store: GovernanceStore): {
  matches: AdminMatchItem[]
  players: AdminPlayerGovernanceItem[]
  lifecycle: LifecycleSummary
} {
  const pendingAliasSlugs = new Set(
    store.aliases.filter((a) => a.validationStatus === 'proposed').map((a) => a.canonicalSlug),
  )
  const openAnomalyKeys = new Set(
    store.anomalies
      .filter((a) => a.proposalStatus === 'pending_review' && a.dedupeKey)
      .map((a) => String(a.dedupeKey)),
  )

  const playerClubsBySig = new Map<string, Set<string>>()
  const activePlayers = store.players.filter(
    (p) => p.validationStatus !== 'rejected' && p.duplicateResolution !== 'quarantined_duplicate',
  )
  for (const p of activePlayers) {
    if (p.duplicateResolution === 'homonym_confirmed' || p.duplicateResolution === 'transfer_recorded') continue
    const sig = playerTokenSignature(p.fullName)
    if (!sig) continue
    const set = playerClubsBySig.get(sig) ?? new Set<string>()
    if (p.clubSlug) set.add(p.clubSlug)
    playerClubsBySig.set(sig, set)
  }

  const reasonBuckets = new Map<
    string,
    { label: string; count: number; entityTypes: Set<'match' | 'player' | 'standing' | 'club' | 'alias' | 'anomaly'> }
  >()
  const bumpReason = (
    code: string,
    label: string,
    entityType: 'match' | 'player' | 'standing' | 'club' | 'alias' | 'anomaly',
  ) => {
    const existing = reasonBuckets.get(code)
    if (existing) {
      existing.count += 1
      existing.entityTypes.add(entityType)
    } else {
      reasonBuckets.set(code, { label, count: 1, entityTypes: new Set([entityType]) })
    }
  }

  let verifiedSeason = 0
  let inferredSeason = 0
  let unknownSeason = 0
  let conflictingSeason = 0
  let pending = 0
  let divergent = 0
  let rejected = 0
  let validated = 0
  let arbitrated = 0
  let publishEligible = 0
  let blocked = 0

  const matches: AdminMatchItem[] = store.matches.map((m) => {
    const mSeasonVerified =
      typeof m.seasonVerified === 'boolean' ? m.seasonVerified : m.validationStatus === 'validated'
    const mSeasonStatus: 'verified' | 'inferred' | 'unknown' | 'conflicting' =
      m.seasonStatus ?? (mSeasonVerified ? 'verified' : 'unknown')

    if (mSeasonStatus === 'verified') verifiedSeason += 1
    else if (mSeasonStatus === 'inferred') inferredSeason += 1
    else if (mSeasonStatus === 'conflicting') conflictingSeason += 1
    else unknownSeason += 1

    if (m.validationStatus === 'validated') validated += 1
    else if (m.validationStatus === 'divergent') divergent += 1
    else if (m.validationStatus === 'rejected') rejected += 1
    else pending += 1

    if (m.priorDecisions.length > 0) arbitrated += 1

    const reasons: string[] = []
    if (m.validationStatus === 'rejected' || m.quarantineReason) {
      const lbl = m.quarantineReason
        ? `Quarantaine / rejeté : ${m.quarantineReason}`
        : 'Enregistrement rejeté'
      reasons.push(lbl)
      bumpReason('QUARANTINED_RECORD', 'Enregistrement en quarantaine ou rejeté', 'match')
    }
    if (!mSeasonVerified || mSeasonStatus !== 'verified') {
      if (mSeasonStatus === 'conflicting') {
        reasons.push('Saison contradictoire')
        bumpReason('SEASON_CONFLICTING', 'Saison contradictoire', 'match')
      } else if (mSeasonStatus === 'inferred') {
        reasons.push('Saison inférée non confirmée')
        bumpReason('SEASON_INFERRED_UNCONFIRMED', 'Saison inférée non confirmée', 'match')
      } else {
        reasons.push('Saison non vérifiée')
        bumpReason('SEASON_UNKNOWN', 'Saison inconnue / non vérifiée', 'match')
      }
    }
    if (m.hasDiscrepancy || m.validationStatus === 'divergent') {
      reasons.push('Divergence multi-sources non arbitrée')
      bumpReason('OPEN_DISCREPANCY', 'Divergence multi-sources ouverte', 'match')
    } else if (m.validationStatus !== 'validated' && m.validationStatus !== 'rejected') {
      reasons.push('Validation éditoriale humaine requise')
      bumpReason('NOT_VALIDATED_PENDING', 'Validation éditoriale humaine requise', 'match')
    }
    if (pendingAliasSlugs.has(m.homeSlug) || pendingAliasSlugs.has(m.awaySlug)) {
      reasons.push('Alias de club associé en attente de validation')
      bumpReason('PENDING_CLUB_ALIAS', 'Alias de club en attente de validation humaine', 'match')
    }
    if (openAnomalyKeys.has(m.dedupeKey)) {
      reasons.push('Anomalie ouverte sur cette rencontre')
      bumpReason('OPEN_BLOCKING_ANOMALY', 'Anomalie éditoriale ouverte non résolue', 'match')
    }

    const isEligible = reasons.length === 0
    if (isEligible) publishEligible += 1
    else blocked += 1

    return {
      ...m,
      seasonVerified: mSeasonVerified,
      seasonStatus: mSeasonStatus,
      publishEligible: isEligible,
      blockingReasons: reasons,
    }
  })

  const players: AdminPlayerGovernanceItem[] = store.players.map((p) => {
    const pSeasonStatus: 'verified' | 'inferred' | 'unknown' | 'conflicting' =
      p.seasonStatus ??
      (p.seasonVerified
        ? 'verified'
        : p.detectedSeason && p.detectedSeason !== p.season
          ? 'conflicting'
          : p.detectedSeason === p.season
            ? 'inferred'
            : 'unknown')

    if (pSeasonStatus === 'verified') verifiedSeason += 1
    else if (pSeasonStatus === 'inferred') inferredSeason += 1
    else if (pSeasonStatus === 'conflicting') conflictingSeason += 1
    else unknownSeason += 1

    if (p.validationStatus === 'validated') validated += 1
    else if (p.validationStatus === 'divergent') divergent += 1
    else if (p.validationStatus === 'rejected') rejected += 1
    else pending += 1

    const duplicateCandidates: NonNullable<AdminPlayerGovernanceItem['duplicateCandidates']> = []
    const crossSourceCorroboration: NonNullable<AdminPlayerGovernanceItem['crossSourceCorroboration']> = []
    for (const other of store.players) {
      if (other.id === p.id) continue
      if (other.duplicateResolution === 'quarantined_duplicate') continue
      if (other.validationStatus === 'rejected' && (!other.seasonVerified || other.season !== p.season)) continue
      const cmp = comparePlayerNames(p.fullName, other.fullName)
      if (cmp.kind === 'none') continue
      if (other.clubSlug === p.clubSlug && other.source !== p.source && (cmp.kind === 'exact' || cmp.kind === 'token_reordered' || cmp.kind === 'subset_tokens')) {
        crossSourceCorroboration.push({
          playerId: other.id,
          source: other.source,
          fullName: other.fullName,
          clubSlug: other.clubSlug,
          validationStatus: other.validationStatus,
          goals: other.seasonStats?.goals ?? null,
          url: other.sourceUrl,
        })
      } else if (
        cmp.kind === 'exact' ||
        cmp.kind === 'token_reordered' ||
        (cmp.kind === 'subset_tokens' && other.clubSlug === p.clubSlug)
      ) {
        duplicateCandidates.push({
          playerId: other.id,
          fullName: other.fullName,
          clubSlug: other.clubSlug,
          clubName: other.clubName,
          source: other.source,
          confidence: cmp.confidence,
          matchKind: cmp.kind,
        })
      }
    }

    const missingFields: string[] = []
    let score = 0
    if (p.clubOwnershipVerified) score += 20
    else missingFields.push('Appartenance club')
    if (pSeasonStatus === 'verified') score += 20
    else missingFields.push('Saison 2026-2027')
    if (p.positionCode || (p.positionLabel && p.positionLabel !== '—')) score += 15
    else missingFields.push('Poste')
    if (typeof p.shirtNumber === 'number') score += 10
    else missingFields.push('Numéro')
    if (p.nationality) score += 10
    else missingFields.push('Nationalité')
    if (typeof p.age === 'number' || p.dateOfBirth) score += 10
    else missingFields.push('Âge / naissance')
    if (
      p.seasonStats &&
      Object.values(p.seasonStats).some((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      score += 15
    } else {
      missingFields.push('Statistiques saison')
    }
    const completeness: NonNullable<AdminPlayerGovernanceItem['completeness']> = {
      score,
      tier: score >= 75 ? 'complete' : score >= 45 ? 'partial' : 'minimal',
      missingFields,
    }

    const reasons: string[] = []
    if (p.validationStatus === 'rejected' || p.quarantineReason) {
      reasons.push(p.quarantineReason ? `Quarantaine : ${p.quarantineReason}` : 'Enregistrement rejeté')
      bumpReason('QUARANTINED_RECORD', 'Enregistrement en quarantaine ou rejeté', 'player')
    }
    if (!p.clubOwnershipVerified) {
      reasons.push('Appartenance club non vérifiée')
      bumpReason('PLAYER_OWNERSHIP_UNVERIFIED', 'Appartenance club du joueur non vérifiée', 'player')
    }
    if (!p.seasonVerified || pSeasonStatus !== 'verified') {
      if (pSeasonStatus === 'conflicting') {
        reasons.push(`Saison détectée (${p.detectedSeason ?? 'autre'}) différente de ${p.season}`)
        bumpReason('SEASON_CONFLICTING', 'Saison contradictoire', 'player')
      } else if (pSeasonStatus === 'inferred') {
        reasons.push('Saison inférée non confirmée')
        bumpReason('SEASON_INFERRED_UNCONFIRMED', 'Saison inférée non confirmée', 'player')
      } else {
        reasons.push('Métadonnée de saison non confirmée')
        bumpReason('SEASON_UNKNOWN', 'Saison inconnue / non vérifiée', 'player')
      }
    }
    if (p.validationStatus !== 'validated' && p.validationStatus !== 'rejected') {
      reasons.push('Validation éditoriale humaine requise')
      bumpReason('NOT_VALIDATED_PENDING', 'Validation éditoriale humaine requise', 'player')
    }
    const sig = playerTokenSignature(p.fullName)
    if (
      p.duplicateResolution !== 'homonym_confirmed' &&
      p.duplicateResolution !== 'transfer_recorded' &&
      sig &&
      (playerClubsBySig.get(sig)?.size ?? 0) > 1
    ) {
      reasons.push('Conflit identité multi-clubs')
      bumpReason('PLAYER_CROSS_CLUB_CONFLICT', 'Conflit d’identité joueur multi-clubs', 'player')
    }
    if (pendingAliasSlugs.has(p.clubSlug)) {
      reasons.push('Alias de club associé en attente de validation')
      bumpReason('PENDING_CLUB_ALIAS', 'Alias de club en attente de validation humaine', 'player')
    }
    if (openAnomalyKeys.has(p.dedupeKey)) {
      reasons.push('Anomalie ouverte sur cette fiche joueur')
      bumpReason('OPEN_BLOCKING_ANOMALY', 'Anomalie éditoriale ouverte non résolue', 'player')
    }

    const isEligible = reasons.length === 0
    if (isEligible) publishEligible += 1
    else blocked += 1

    return {
      ...p,
      seasonStatus: pSeasonStatus,
      completeness,
      ...(duplicateCandidates.length > 0 ? { duplicateCandidates } : {}),
      ...(crossSourceCorroboration.length > 0 ? { crossSourceCorroboration } : {}),
      publishEligible: isEligible,
      blockingReasons: reasons,
    }
  })

  const stLife = store.supervisionTelemetry?.standingLifecycle
  if (stLife) {
    verifiedSeason += stLife.verifiedSeason
    inferredSeason += stLife.inferredSeason
    unknownSeason += stLife.unknownSeason
    conflictingSeason += stLife.conflictingSeason
    pending += stLife.pending
    divergent += stLife.divergent
    rejected += stLife.rejected
    validated += stLife.validated
    publishEligible += stLife.validated
    blocked += Math.max(0, stLife.total - stLife.validated)
    if (stLife.pending > 0) {
      for (let i = 0; i < stLife.pending; i += 1) {
        bumpReason('NOT_VALIDATED_PENDING', 'Validation éditoriale humaine requise', 'standing')
      }
    }
    if (stLife.divergent > 0) {
      for (let i = 0; i < stLife.divergent; i += 1) {
        bumpReason('OPEN_DISCREPANCY', 'Divergence multi-sources ouverte', 'standing')
      }
    }
    if (stLife.rejected > 0) {
      for (let i = 0; i < stLife.rejected; i += 1) {
        bumpReason('QUARANTINED_RECORD', 'Enregistrement en quarantaine ou rejeté', 'standing')
      }
    }
  }

  for (const al of store.aliases) {
    if (al.validationStatus === 'proposed') {
      bumpReason('PENDING_CLUB_ALIAS', 'Alias de club en attente de validation humaine', 'alias')
    }
  }
  for (const anom of store.anomalies) {
    if (anom.proposalStatus === 'pending_review') {
      bumpReason('OPEN_BLOCKING_ANOMALY', 'Anomalie éditoriale ouverte non résolue', 'anomaly')
    }
  }

  const telemetry = store.supervisionTelemetry
  const totalFromEntities = matches.length + players.length + (stLife?.total ?? 0)
  const collected = Math.max(telemetry?.collectedRecordsCount ?? 0, totalFromEntities)
  const normalized =
    telemetry?.normalizedRecordsCount ??
    matches.filter((m) => m.validationStatus !== 'rejected').length +
      players.filter((p) => p.validationStatus !== 'rejected').length +
      ((stLife?.total ?? 0) - (stLife?.rejected ?? 0))

  const blockingReasons: BlockingReasonSummary[] = Array.from(reasonBuckets.entries())
    .map(([code, data]) => ({
      code,
      label: data.label,
      count: data.count,
      entityTypes: Array.from(data.entityTypes),
      unlockCondition:
        UNLOCK_CONDITION_BY_CODE[code] ?? 'Examiner et corriger le blocage dans /administration.',
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))

  return {
    matches,
    players,
    lifecycle: {
      collected,
      normalized,
      verifiedSeason,
      inferredSeason,
      unknownSeason,
      conflictingSeason,
      pending,
      divergent,
      rejected,
      validated,
      arbitrated,
      publishEligible,
      blocked,
      blockingReasons,
    },
  }
}

function buildGovernanceState(
  repo: GovernanceRepository,
  store: GovernanceStore,
): AdminGovernanceState {
  const proposedAliasesCount = store.aliases.filter((a) => a.validationStatus === 'proposed').length
  const openAnomaliesCount = store.anomalies.filter((a) => a.proposalStatus === 'pending_review').length
  const pendingOrDivergentMatchesCount = store.matches.filter(
    (m) => m.validationStatus === 'pending' || m.validationStatus === 'divergent',
  ).length
  const fallbackCollected = store.matches.length + store.players.length
  const fallbackNormalized =
    store.matches.filter((m) => m.validationStatus !== 'rejected').length +
    store.players.filter((p) => p.validationStatus !== 'rejected').length
  const fallbackUnverifiedSeason = store.players.filter((p) => !p.seasonVerified).length
  const fallbackDiscrepancies = store.matches.filter((m) => m.hasDiscrepancy).length
  const telemetry = store.supervisionTelemetry
  const evaluated = evaluateGovernanceLifecycle(store)

  const freshnessCounts = { fresh: 0, aging: 0, stale: 0, unknown: 0 }
  for (const s of store.sources) {
    const f = s.freshnessStatus ?? 'unknown'
    freshnessCounts[f] += 1
  }
  const derivedAlerts = store.sources
    .filter((s) => (s.consecutiveFailures ?? 0) >= 3)
    .map((s) => ({
      source: s.source,
      scope: 'results',
      consecutiveFailures: s.consecutiveFailures ?? 0,
      lastError: s.lastErrorMessage ?? s.note,
      lastSuccessAt: s.lastSuccessAt ?? null,
      lastRunAt: s.lastCollectedAt || null,
      alertLevel: (s.consecutiveFailures ?? 0) >= 5 ? 'critical' : 'warning',
      messageFr: `Source '${s.source}' en échec prolongé : ${s.consecutiveFailures} échec(s) consécutif(s).`,
    }))

  return {
    environmentMode: repo.environmentMode,
    season: store.season,
    stagingWritesDisabled: repo.stagingWritesDisabled,
    productionWritesDisabled: true,
    clubs: store.clubs,
    aliases: store.aliases,
    anomalies: store.anomalies,
    matches: evaluated.matches,
    players: evaluated.players,
    standings: store.standings ?? [],
    sources: store.sources,
    recentRuns: store.recentRuns ?? [],
    auditLogs: store.auditLogs,
    lastDryRunSummary: store.lastDryRunSummary,
    lifecycle: evaluated.lifecycle,
    cadencePolicies: telemetry?.cadencePolicies ?? DEFAULT_CADENCE_POLICIES,
    freshnessSummary: telemetry?.freshnessSummary ?? {
      sourcesByFreshness: freshnessCounts,
      sourcesTotal: store.sources.length,
      matchdayWindowActive: false,
    },
    sourceAlerts:
      telemetry?.sourceAlerts && telemetry.sourceAlerts.length > 0 ? telemetry.sourceAlerts : derivedAlerts,
    summary: {
      canonicalClubsCount: store.clubs.length,
      approvedAliasesCount: store.aliases.filter((a) => a.validationStatus === 'approved').length,
      proposedAliasesCount,
      openAnomaliesCount,
      pendingOrDivergentMatchesCount,
      quarantinedPlayersCount: store.players.filter(
        (p) => !p.seasonVerified || !p.clubOwnershipVerified || p.validationStatus === 'rejected',
      ).length,
      blockedSourcesCount: store.sources.filter((s) => s.healthStatus === 'blocked').length,
      auditEntriesCount: store.auditLogs.length,
      collectedRecordsCount: telemetry?.collectedRecordsCount ?? fallbackCollected,
      normalizedRecordsCount: telemetry?.normalizedRecordsCount ?? fallbackNormalized,
      unverifiedSeasonCount: telemetry?.unverifiedSeasonCount ?? fallbackUnverifiedSeason,
      openDiscrepanciesCount: telemetry?.openDiscrepanciesCount ?? fallbackDiscrepancies,
      pendingArbitrationCount: proposedAliasesCount + openAnomaliesCount + pendingOrDivergentMatchesCount,
    },
  }
}

export async function getAdminGovernanceStateWithRepo(
  repo: GovernanceRepository,
): Promise<AdminGovernanceState> {
  const store = await repo.loadStore()
  return buildGovernanceState(repo, store)
}

export async function getAdminGovernanceStateAsync(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { fetchImpl?: FetchLike; allowLocalMockOrigin?: boolean } = {},
): Promise<AdminGovernanceState> {
  const repo = createGovernanceRepository(sourceEnv, options)
  return getAdminGovernanceStateWithRepo(repo)
}

/**
 * Synchronous helper preserved for existing sandbox tests and callers.
 * Refuses to silently serve sandbox data when `ONZE_ADMIN_STORAGE_MODE=staging`.
 */
export function getAdminGovernanceState(sourceEnv: NodeJS.ProcessEnv = process.env): AdminGovernanceState {
  if (resolveAdminStorageMode(sourceEnv) === 'staging') {
    throw new GovernanceError(
      500,
      'getAdminGovernanceStateAsync() est requis lorsque ONZE_ADMIN_STORAGE_MODE=staging.',
    )
  }
  const store = loadSandboxStoreSync(sourceEnv)
  const sandboxRepo = new SandboxGovernanceRepository(sourceEnv)
  return buildGovernanceState(sandboxRepo, store)
}

export async function getApprovedAliasesPayloadWithRepo(
  repo: GovernanceRepository,
): Promise<{
  season: string
  count: number
  aliases: ApprovedAliasRow[]
}> {
  const { season, aliases } = await repo.loadApprovedAliases()
  return {
    season,
    count: aliases.length,
    aliases,
  }
}

export async function getApprovedAliasesPayloadAsync(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { fetchImpl?: FetchLike; allowLocalMockOrigin?: boolean } = {},
): Promise<{
  season: string
  count: number
  aliases: ApprovedAliasRow[]
}> {
  const repo = createGovernanceRepository(sourceEnv, options)
  return getApprovedAliasesPayloadWithRepo(repo)
}

export function getApprovedAliasesPayload(sourceEnv: NodeJS.ProcessEnv = process.env): {
  season: string
  count: number
  aliases: ApprovedAliasRow[]
} {
  if (resolveAdminStorageMode(sourceEnv) === 'staging') {
    throw new GovernanceError(
      500,
      'getApprovedAliasesPayloadAsync() est requis lorsque ONZE_ADMIN_STORAGE_MODE=staging.',
    )
  }
  const store = loadSandboxStoreSync(sourceEnv)
  const clubsBySlug = new Map(store.clubs.map((c) => [c.canonicalSlug, c]))
  const approved: ApprovedAliasRow[] = store.aliases
    .filter((a) => a.validationStatus === 'approved')
    .map((a) => {
      const club = clubsBySlug.get(a.canonicalSlug)
      return {
        id: a.id,
        canonical_slug: a.canonicalSlug,
        official_name: club?.officialName ?? a.canonicalSlug,
        short_name: club?.shortName ?? a.canonicalSlug.toUpperCase(),
        raw_alias: a.rawAlias,
        normalized_alias: a.normalizedAlias,
        provenance: a.provenance,
        validation_status: 'approved',
        decided_by: a.decidedBy,
        decided_at: a.decidedAt,
        source_sample: a.sourceSample,
      }
    })
  return { season: store.season, count: approved.length, aliases: approved }
}

function assertAliasNoCollision(
  store: GovernanceStore,
  candidateAlias: string,
  targetSlug: string,
  excludeAliasId?: string,
): string {
  const check = detectAliasCollision(store.clubs, store.aliases, candidateAlias, targetSlug, excludeAliasId)
  if (check.collision) {
    if (!check.normalizedAlias) {
      throw new GovernanceError(400, check.reason ?? "L'alias normalisé ne peut pas être vide.")
    }
    if (!check.existingSlug) {
      throw new GovernanceError(404, check.reason ?? `Club canonique inconnu : ${targetSlug}.`)
    }
    throw new GovernanceError(409, check.reason ?? 'Collision d’alias détectée.', {
      collisionTargetSlug: check.existingSlug,
      conflictingAliasId: check.existingAliasId,
    })
  }
  return check.normalizedAlias
}

export type AdminGovernanceActionPayload =
  | {
      action: 'add_alias' | 'attach_alias'
      canonicalSlug: string
      rawAlias: string
      provenance?: string
      sourceSample?: string
      status?: 'proposed' | 'approved'
      justification?: string
    }
  | {
      action: 'update_alias'
      aliasId: string
      rawAlias: string
      provenance?: string
      justification: string
    }
  | {
      action: 'validate_alias'
      aliasId: string
      justification?: string
    }
  | {
      action: 'reject_alias' | 'deactivate_alias'
      aliasId: string
      justification: string
    }
  | {
      action: 'delete_alias'
      aliasId: string
      justification?: string
    }
  | {
      action: 'update_club_identity'
      canonicalSlug: string
      officialName: string
      shortName: string
      city?: string
      stadium?: string
      justification: string
    }
  | {
      action: 'merge_clubs'
      sourceSlug: string
      targetSlug: string
    }
  | {
      action: 'review_anomaly'
      proposalId: string
      decision: 'accept' | 'reject' | 'dismiss'
      justification: string
    }
  | {
      action: 'run_anomaly_scan'
      probeClubLabel?: string
    }
  | {
      action: 'arbitrate_match'
      matchId: string
      arbitrationAction: MatchArbitrationAction
      selectedSource?: string
      homeScore?: number | null
      awayScore?: number | null
      matchStatus?: string
      justification: string
      derivedFromStandingsOnly?: boolean
    }
  | {
      action: 'arbitrate_standing'
      standingId: string
      arbitrationAction: MatchArbitrationAction
      selectedSource?: string
      rank?: number
      played?: number
      won?: number
      drawn?: number
      lost?: number
      goalsFor?: number
      goalsAgainst?: number
      points?: number
      justification: string
    }
  | {
      action: 'arbitrate_player'
      playerId: string
      arbitrationAction: 'accept_source' | 'reject_proposal' | 'keep_pending'
      fullName?: string
      shirtNumber?: number | null
      positionCode?: string | null
      positionLabel?: string | null
      nationality?: string | null
      dateOfBirth?: string | null
      age?: number | null
      height?: string | null
      weight?: string | null
      clubSlug?: string | null
      transferNote?: string | null
      duplicateResolution?: 'homonym_confirmed' | 'transfer_recorded' | 'quarantined_duplicate' | null
      seasonStats?: {
        appearances?: number | null
        starts?: number | null
        minutes?: number | null
        goals?: number | null
        assists?: number | null
        yellowCards?: number | null
        redCards?: number | null
        saves?: number | null
        goalsConceded?: number | null
        cleanSheets?: number | null
        shotsOnTargetFaced?: number | null
      } | null
      clubOwnershipVerified?: boolean
      seasonVerified?: boolean
      justification: string
    }
  | {
      action: 'run_dry_collection'
      season?: string
    }
  | {
      action: 'check_staging_readonly'
    }

function runPythonAnomalyProbe(
  store: GovernanceStore,
  probeClubLabel?: string,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): AnomalyProposalItem[] {
  const pendingAliases = store.aliases.filter((a) => a.validationStatus === 'proposed').map((a) => a.rawAlias)
  const approvedPayload = store.aliases
    .filter((a) => a.validationStatus === 'approved')
    .map((a) => ({
      canonical_slug: a.canonicalSlug,
      raw_alias: a.rawAlias,
      normalized_alias: a.normalizedAlias,
      provenance: a.provenance,
      validation_status: 'approved',
    }))

  const script = `
import json, sys
from onze_scraper.anomalies import detect_anomalies
from onze_scraper.canonical import build_runtime_alias_registry, _parse_alias_payload_rows
from onze_scraper.contracts import CollectionBundle, ErrorLogRecord, MatchRecord, PlayerRecord, StandingRecord
from onze_scraper.reconciliation import reconcile_bundles

payload = json.loads(sys.stdin.read())
reg = build_runtime_alias_registry(
    _parse_alias_payload_rows(payload.get("approved", [])),
    pending_keys=payload.get("pending", []),
)
season = payload.get("season", "2026-2027")
b1 = CollectionBundle(source="10namic", season=season)
b1.standings.append(
    StandingRecord(
        source="10namic", url="https://10namic.ci/competitions/ligue-1", season=season,
        club_slug="sol-fc", club_name=payload.get("probe_label") or "Stars Olympic Football Club Dabobo",
        dedupe_key=f"standing:{season}:sol-fc", payload_hash="probe-1",
        rank=6, played=9, won=3, drawn=3, lost=3, goals_for=10, goals_against=10, goal_diff=0, points=12,
        season_verified=True, detected_season=season,
    )
)
b1.matches.append(
    MatchRecord(
        source="10namic", url="https://10namic.ci/competitions/ligue-1", season=season,
        matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo",
        away_club_slug="rca", away_club_name="RCA",
        status="finished", home_score=2, away_score=1,
        dedupe_key=f"match:{season}:j8:co-korhogo-vs-rca", payload_hash="m-10-j8",
        season_verified=True, detected_season=season,
    )
)
b2 = CollectionBundle(source="afad", season=season)
b2.matches.append(
    MatchRecord(
        source="afad", url="https://afad.ci/club/co-korhogo/", season=season,
        matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo",
        away_club_slug="rca", away_club_name="RCA",
        status="finished", home_score=1, away_score=1,
        dedupe_key=f"match:{season}:j8:co-korhogo-vs-rca", payload_hash="m-afad-j8",
        season_verified=True, detected_season=season,
    )
)
b2.players.append(
    PlayerRecord(
        source="asec", url="https://www.asec.ci/season/team", season=season,
        club_slug="asec-mimosas", club_name="ASEC Mimosas", full_name="Ayayi Charles Folly",
        dedupe_key=f"player:{season}:asec-mimosas:ayayi-charles-folly", payload_hash="p-asec",
        club_ownership_verified=True, ownership_note="asec.ci", season_verified=False,
    )
)
b2.errors.append(
    ErrorLogRecord(
        source="fifciv", url="https://www.fifciv.com/", stage="fetch",
        error_type="HTTP403", error_message="HTTP 403 Forbidden sur fifciv.com",
    )
)
rep = reconcile_bundles([b1, b2], auto_validate_uncontested=False)
anomalies = [a.to_dict() for a in detect_anomalies([b1, b2], rep, requested_season=season, registry=reg)]
print(json.dumps({"anomalies": anomalies}, ensure_ascii=False))
`

  const res = spawnSync('python3', ['-c', script], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    input: JSON.stringify({
      season: store.season,
      approved: approvedPayload,
      pending: pendingAliases,
      probe_label: probeClubLabel ?? '',
    }),
    encoding: 'utf-8',
    timeout: 15_000,
    maxBuffer: 512 * 1024,
  })

  if (res.error || res.status !== 0) {
    throw new GovernanceError(
      500,
      redactSecrets(`Erreur lors du scan Python des anomalies : ${res.stderr || res.error?.message || 'exit non-zéro'}`, sourceEnv),
    )
  }

  const parsed = JSON.parse(res.stdout || '{}') as { anomalies?: Array<Record<string, unknown>> }
  const now = new Date().toISOString()
  return (parsed.anomalies ?? []).map((item) => ({
    proposalId: String(item.proposal_id),
    season: String(item.season || store.season),
    entityType: item.entity_type as AnomalyProposalItem['entityType'],
    anomalyType: item.anomaly_type as AnomalyProposalItem['anomalyType'],
    dedupeKey: item.dedupe_key ? String(item.dedupe_key) : null,
    source: String(item.source || 'python_scanner'),
    title: String(item.title || 'Anomalie détectée'),
    description: String(item.description || ''),
    confidence: Number(item.confidence ?? 0.5),
    evidence: Array.isArray(item.evidence) ? (item.evidence as Array<Record<string, unknown>>) : [],
    suggestedAction:
      item.suggested_action && typeof item.suggested_action === 'object'
        ? (item.suggested_action as Record<string, unknown>)
        : {},
    proposalStatus: 'pending_review',
    editorialValidated: false,
    requiresHumanValidation: true,
    reviewedBy: null,
    reviewedAt: null,
    reviewReason: null,
    detectedAt: now,
  }))
}

/**
 * Storage-independent business service executing all ONZE CI governance actions.
 */
export async function executeAdminGovernanceActionWithRepo(
  repo: GovernanceRepository,
  payload: AdminGovernanceActionPayload,
  actor: AdminActor,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<{
  ok: true
  message: string
  extra?: Record<string, unknown>
  state: AdminGovernanceState
}> {
  if (payload.action === 'check_staging_readonly') {
    // Strictly read-only: NEVER write to sandbox store or STAGING.
    const report = runReadOnlyStagingCheck(sourceEnv)
    const state = await getAdminGovernanceStateWithRepo(repo)
    return {
      ok: true,
      message: report.connection_ok
        ? 'Contrôle lecture seule STAGING réussi.'
        : `Contrôle lecture seule STAGING : ${report.blocking_reason ?? 'non configuré localement'}.`,
      extra: { stagingStatus: report },
      state,
    }
  }

  if (payload.action === 'merge_clubs') {
    throw new GovernanceError(
      400,
      'Fusion automatique interdite : ONZE CI ne fusionne jamais deux clubs canoniques automatiquement. Utilisez les alias rattachés manuellement.',
    )
  }

  const store = await repo.loadStore()
  const now = new Date().toISOString()
  let message = 'Action enregistrée.'
  let extra: Record<string, unknown> | undefined

  switch (payload.action) {
    case 'add_alias':
    case 'attach_alias': {
      const rawAlias = (payload.rawAlias ?? '').trim()
      const status = payload.status === 'proposed' ? 'proposed' : 'approved'
      const normalized = assertAliasNoCollision(store, rawAlias, payload.canonicalSlug)
      const reason = (payload.justification ?? `Ajout alias '${rawAlias}' → ${payload.canonicalSlug}`).trim()
      const newAlias: ClubAliasItem = {
        id: `al-${crypto.randomUUID().slice(0, 8)}`,
        canonicalSlug: payload.canonicalSlug,
        rawAlias,
        normalizedAlias: normalized,
        provenance: (payload.provenance ?? 'manual_admin').trim() || 'manual_admin',
        sourceSample: (payload.sourceSample ?? rawAlias).trim() || rawAlias,
        validationStatus: status,
        confidence: status === 'approved' ? 1 : 0.9,
        decidedBy: status === 'approved' ? (actor.email ?? actor.id) : null,
        decidedAt: status === 'approved' ? now : null,
        deactivatedAt: null,
        deactivationReason: null,
        createdAt: now,
      }
      const saved = await repo.insertAlias(
        newAlias,
        {
          aliasId: newAlias.id,
          action: status === 'approved' ? 'approved' : 'proposed',
          canonicalSlug: newAlias.canonicalSlug,
          normalizedAlias: newAlias.normalizedAlias,
          previousState: null,
          newState: { ...newAlias },
          actor,
          reason,
        },
        actor,
        {
          action: payload.action,
          targetType: 'club_alias',
          targetId: newAlias.id,
          beforeState: null,
          afterState: { ...newAlias },
          justification: reason,
        },
      )
      message = `Alias « ${rawAlias} » (${normalized}) enregistré pour ${payload.canonicalSlug}.`
      extra = { aliasId: saved.id }
      break
    }

    case 'update_alias': {
      const current = store.aliases.find((a) => a.id === payload.aliasId)
      if (!current) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour modifier un alias.')
      }
      const nextRaw = (payload.rawAlias ?? '').trim()
      const nextNorm = assertAliasNoCollision(store, nextRaw, current.canonicalSlug, current.id)
      const before = { ...current }
      const updated: ClubAliasItem = {
        ...current,
        rawAlias: nextRaw,
        normalizedAlias: nextNorm,
        provenance: payload.provenance?.trim() || current.provenance,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
      }
      await repo.updateAlias(
        updated,
        {
          aliasId: updated.id,
          action: 'edited',
          canonicalSlug: updated.canonicalSlug,
          normalizedAlias: updated.normalizedAlias,
          previousState: before,
          newState: { ...updated },
          actor,
          reason: justification,
        },
        actor,
        {
          action: 'update_alias',
          targetType: 'club_alias',
          targetId: updated.id,
          beforeState: before,
          afterState: { ...updated },
          justification,
        },
      )
      message = `Alias mis à jour : « ${nextRaw} » (${nextNorm}).`
      break
    }

    case 'validate_alias': {
      const current = store.aliases.find((a) => a.id === payload.aliasId)
      if (!current) {
        throw new GovernanceError(404, 'Proposition d’alias introuvable.')
      }
      assertAliasNoCollision(store, current.normalizedAlias, current.canonicalSlug, current.id)
      const justification =
        payload.justification?.trim() || `Validation éditoriale de ${current.normalizedAlias} → ${current.canonicalSlug}`
      const before = { ...current }
      const updated: ClubAliasItem = {
        ...current,
        validationStatus: 'approved',
        confidence: 1,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        deactivatedAt: null,
        deactivationReason: null,
      }
      const relatedAnomalies = store.anomalies
        .filter(
          (anom) =>
            anom.anomalyType === 'probable_alias' &&
            anom.proposalStatus === 'pending_review' &&
            (anom.suggestedAction.alias_id === current.id ||
              anom.suggestedAction.normalized_alias === current.normalizedAlias),
        )
        .map((anom) => ({
          ...anom,
          proposalStatus: 'accepted' as const,
          reviewedBy: actor.email ?? actor.id,
          reviewedAt: now,
          reviewReason: justification,
        }))

      await repo.updateAlias(
        updated,
        {
          aliasId: updated.id,
          action: 'approved',
          canonicalSlug: updated.canonicalSlug,
          normalizedAlias: updated.normalizedAlias,
          previousState: before,
          newState: { ...updated },
          actor,
          reason: justification,
        },
        actor,
        {
          action: 'validate_alias',
          targetType: 'club_alias',
          targetId: updated.id,
          beforeState: before,
          afterState: { ...updated },
          justification,
        },
        relatedAnomalies,
      )
      message = `Alias « ${current.normalizedAlias} → ${current.canonicalSlug} » validé et actif.`
      break
    }

    case 'reject_alias':
    case 'deactivate_alias': {
      const current = store.aliases.find((a) => a.id === payload.aliasId)
      if (!current) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour désactiver ou rejeter un alias.')
      }
      const before = { ...current }
      const nextStatus = payload.action === 'reject_alias' ? 'rejected' : 'deactivated'
      const updated: ClubAliasItem = {
        ...current,
        validationStatus: nextStatus,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        deactivatedAt: now,
        deactivationReason: justification,
      }
      await repo.updateAlias(
        updated,
        {
          aliasId: updated.id,
          action: nextStatus === 'rejected' ? 'rejected' : 'deactivated',
          canonicalSlug: updated.canonicalSlug,
          normalizedAlias: updated.normalizedAlias,
          previousState: before,
          newState: { ...updated },
          actor,
          reason: justification,
        },
        actor,
        {
          action: payload.action,
          targetType: 'club_alias',
          targetId: updated.id,
          beforeState: before,
          afterState: { ...updated },
          justification,
        },
      )
      message = `Alias « ${current.rawAlias} » marqué comme ${nextStatus} (historique conservé).`
      break
    }

    case 'delete_alias': {
      const current = store.aliases.find((a) => a.id === payload.aliasId)
      if (!current) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      if (current.validationStatus === 'approved' || current.provenance === 'canonical_baseline') {
        const reason = (payload.justification ?? 'Désactivation avec conservation historique').trim()
        const before = { ...current }
        const deactivated: ClubAliasItem = {
          ...current,
          validationStatus: 'deactivated',
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
          deactivatedAt: now,
          deactivationReason: reason,
        }
        await repo.updateAlias(
          deactivated,
          {
            aliasId: deactivated.id,
            action: 'deactivated',
            canonicalSlug: deactivated.canonicalSlug,
            normalizedAlias: deactivated.normalizedAlias,
            previousState: before,
            newState: { ...deactivated },
            actor,
            reason,
          },
          actor,
          {
            action: 'deactivate_alias_history_preserved',
            targetType: 'club_alias',
            targetId: current.id,
            beforeState: before,
            afterState: { ...deactivated },
            justification: reason,
          },
        )
        message = `Règle d'historique : l'alias « ${current.rawAlias} » a été désactivé sans suppression d'historique.`
      } else {
        const reason = (payload.justification ?? 'Suppression brouillon / proposition non approuvée').trim()
        const before = { ...current }
        await repo.deleteDraftAlias(
          current.id,
          {
            aliasId: current.id,
            action: 'deleted',
            canonicalSlug: current.canonicalSlug,
            normalizedAlias: current.normalizedAlias,
            previousState: before,
            newState: null,
            actor,
            reason,
          },
          actor,
          {
            action: 'delete_alias',
            targetType: 'club_alias',
            targetId: current.id,
            beforeState: before,
            afterState: null,
            justification: reason,
          },
        )
        message = `Brouillon d'alias « ${current.rawAlias} » supprimé.`
      }
      break
    }

    case 'update_club_identity': {
      const targetClub = store.clubs.find((c) => c.canonicalSlug === payload.canonicalSlug)
      if (!targetClub) {
        throw new GovernanceError(404, `Club canonique introuvable : ${payload.canonicalSlug}.`)
      }
      const nextOfficial = (payload.officialName ?? '').trim()
      const nextShort = (payload.shortName ?? '').trim()
      const nextCity = (payload.city ?? '').trim()
      const nextStadium = (payload.stadium ?? '').trim()
      const justification = (payload.justification ?? '').trim()

      if (nextOfficial.length < 2 || nextShort.length < 2) {
        throw new GovernanceError(400, 'Le nom officiel et le nom court (≥ 2 caractères) sont obligatoires.')
      }
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification (≥ 4 caractères) est obligatoire pour modifier une fiche club.')
      }

      const normOfficial = normalizeAliasKey(nextOfficial)
      const normShort = normalizeAliasKey(nextShort)
      const duplicateClub = store.clubs.find(
        (c) =>
          c.canonicalSlug !== targetClub.canonicalSlug &&
          (normalizeAliasKey(c.officialName) === normOfficial || normalizeAliasKey(c.shortName) === normShort),
      )
      if (duplicateClub) {
        throw new GovernanceError(
          409,
          `Conflit d'identité : « ${nextOfficial} » / « ${nextShort} » chevauche le club canonique ${duplicateClub.officialName} (${duplicateClub.canonicalSlug}).`,
          { collisionTargetSlug: duplicateClub.canonicalSlug },
        )
      }

      const before: Record<string, unknown> = {
        canonicalSlug: targetClub.canonicalSlug,
        officialName: targetClub.officialName,
        shortName: targetClub.shortName,
        city: targetClub.city,
        stadium: targetClub.stadium,
      }
      const updatedClub: CanonicalClubItem = {
        ...targetClub,
        officialName: nextOfficial,
        shortName: nextShort,
        city: nextCity,
        stadium: nextStadium,
      }
      await repo.updateClubIdentity(updatedClub, actor, {
        action: 'update_club_identity',
        targetType: 'club',
        targetId: updatedClub.canonicalSlug,
        beforeState: before,
        afterState: {
          canonicalSlug: updatedClub.canonicalSlug,
          officialName: updatedClub.officialName,
          shortName: updatedClub.shortName,
          city: updatedClub.city,
          stadium: updatedClub.stadium,
        },
        justification,
      })
      message = `Fiche club « ${updatedClub.officialName} » (${updatedClub.canonicalSlug}) mise à jour.`
      extra = { canonicalSlug: updatedClub.canonicalSlug }
      break
    }

    case 'run_anomaly_scan': {
      const detected = runPythonAnomalyProbe(store, payload.probeClubLabel, sourceEnv)
      const semanticKey = (item: Pick<AnomalyProposalItem, 'season' | 'anomalyType' | 'source' | 'dedupeKey' | 'title'>) =>
        `${item.season}|${item.anomalyType}|${item.source}|${item.dedupeKey ?? ''}|${item.title.trim().toLowerCase()}`
      const existingIds = new Set(store.anomalies.map((a) => a.proposalId))
      const existingSemanticKeys = new Set(store.anomalies.map(semanticKey))
      const newOnes = detected.filter(
        (item) => !existingIds.has(item.proposalId) && !existingSemanticKeys.has(semanticKey(item)),
      )
      await repo.upsertAnomalies(newOnes, actor, {
        action: 'run_anomaly_scan',
        targetType: 'anomaly_scanner',
        targetId: store.season,
        beforeState: null,
        afterState: { detectedCount: detected.length, newlyQueuedCount: newOnes.length },
        justification: `Analyse automatique des anomalies exécutée (${detected.length} détectées, ${newOnes.length} ajoutées).`,
      })
      message = `Scan Python terminé : ${detected.length} proposition(s) analysée(s), ${newOnes.length} nouvelle(s) ajoutée(s).`
      extra = { detectedCount: detected.length, newlyQueuedCount: newOnes.length }
      break
    }

    case 'review_anomaly': {
      const anom = store.anomalies.find((a) => a.proposalId === payload.proposalId)
      if (!anom) {
        throw new GovernanceError(404, 'Proposition d’anomalie introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est obligatoire pour statuer sur une anomalie.')
      }
      const before = { proposalStatus: anom.proposalStatus }
      const updatedAnom: AnomalyProposalItem = {
        ...anom,
        proposalStatus:
          payload.decision === 'accept' ? 'accepted' : payload.decision === 'reject' ? 'rejected' : 'dismissed',
        reviewedBy: actor.email ?? actor.id,
        reviewedAt: now,
        reviewReason: justification,
      }

      let approvedAlias:
        | { alias: ClubAliasItem; history: Parameters<GovernanceRepository['updateAlias']>[1] }
        | undefined
      if (payload.decision === 'accept' && anom.anomalyType === 'probable_alias') {
        const targetAliasId = anom.suggestedAction.alias_id
        if (typeof targetAliasId === 'string') {
          const al = store.aliases.find((a) => a.id === targetAliasId)
          if (al && al.validationStatus === 'proposed') {
            assertAliasNoCollision(store, al.normalizedAlias, al.canonicalSlug, al.id)
            const alBefore = { ...al }
            const alUpdated: ClubAliasItem = {
              ...al,
              validationStatus: 'approved',
              confidence: 1,
              decidedBy: actor.email ?? actor.id,
              decidedAt: now,
            }
            approvedAlias = {
              alias: alUpdated,
              history: {
                aliasId: alUpdated.id,
                action: 'approved',
                canonicalSlug: alUpdated.canonicalSlug,
                normalizedAlias: alUpdated.normalizedAlias,
                previousState: alBefore,
                newState: { ...alUpdated },
                actor,
                reason: justification,
              },
            }
          }
        }
      }

      await repo.updateAnomalyReview(
        updatedAnom,
        actor,
        {
          action: `anomaly_${payload.decision}`,
          targetType: 'anomaly_proposal',
          targetId: updatedAnom.proposalId,
          beforeState: before,
          afterState: { proposalStatus: updatedAnom.proposalStatus, reviewedBy: updatedAnom.reviewedBy },
          justification,
        },
        approvedAlias,
      )
      message = `Proposition ${updatedAnom.proposalId} marquée « ${updatedAnom.proposalStatus} ».`
      break
    }

    case 'arbitrate_match': {
      const match = store.matches.find((m) => m.id === payload.matchId || m.dedupeKey === payload.matchId)
      if (!match) {
        throw new GovernanceError(404, 'Rencontre introuvable dans le centre d’arbitrage.')
      }
      if (match.phase317Protected) {
        throw new GovernanceError(
          403,
          match.protectionNotice ||
            `Décision protégée (Phase 3.17) : ${match.dedupeKey} ne peut pas être modifié pendant le développement.`,
        )
      }
      if (payload.derivedFromStandingsOnly) {
        throw new GovernanceError(
          400,
          'Validation automatique refusée : un score de match ne peut jamais être validé sur la seule base des calculs de classement.',
        )
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour tout arbitrage.')
      }

      const before = {
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        validationStatus: match.validationStatus,
      }
      const updatedMatch = {
        ...match,
        versionHistory: [...match.versionHistory],
        priorDecisions: [...match.priorDecisions],
      }

      let setValidated = false
      if (payload.arbitrationAction === 'accept_source') {
        const chosen =
          match.sources.find((s) => s.source === payload.selectedSource) ?? match.sources[0]
        if (!chosen) {
          throw new GovernanceError(400, 'Aucune observation source disponible pour cette rencontre.')
        }
        const chosenStatus = chosen.status === 'unknown' ? 'finished' : chosen.status
        if (
          chosenStatus === 'finished' &&
          (chosen.homeScore === null || chosen.homeScore < 0 || chosen.awayScore === null || chosen.awayScore < 0)
        ) {
          throw new GovernanceError(
            400,
            'Transition refusée : impossible de valider un match terminé sans scores valides sur la source sélectionnée.',
          )
        }
        updatedMatch.homeScore = chosen.homeScore
        updatedMatch.awayScore = chosen.awayScore
        updatedMatch.status = chosenStatus
        updatedMatch.validationStatus = 'validated'
        updatedMatch.hasDiscrepancy = false
        updatedMatch.discrepancySummary = null
        setValidated = true
      } else if (payload.arbitrationAction === 'correct_score') {
        const hs = payload.homeScore
        const as = payload.awayScore
        if (typeof hs !== 'number' || !Number.isInteger(hs) || hs < 0 || typeof as !== 'number' || !Number.isInteger(as) || as < 0) {
          throw new GovernanceError(400, 'Scores valides (entiers ≥ 0) requis pour corriger le résultat.')
        }
        updatedMatch.homeScore = hs
        updatedMatch.awayScore = as
        updatedMatch.status = payload.matchStatus?.trim() || 'finished'
        updatedMatch.validationStatus = 'validated'
        updatedMatch.hasDiscrepancy = false
        updatedMatch.discrepancySummary = null
        setValidated = true
      } else if (payload.arbitrationAction === 'reject_proposal') {
        updatedMatch.validationStatus = 'rejected'
      } else if (payload.arbitrationAction === 'keep_pending') {
        updatedMatch.validationStatus = 'pending'
      } else {
        throw new GovernanceError(400, 'Action d’arbitrage non reconnue.')
      }

      const nextVersion = Math.max(0, ...updatedMatch.versionHistory.map((v) => v.version)) + 1
      updatedMatch.versionHistory.push({
        version: nextVersion,
        updatedAt: now,
        actor: actor.email ?? actor.id,
        status: updatedMatch.status,
        homeScore: updatedMatch.homeScore,
        awayScore: updatedMatch.awayScore,
        validationStatus: updatedMatch.validationStatus,
        note: justification,
      })

      const decisionId = `DEC-ADMIN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      const priorId = match.priorDecisions[0]?.decisionId ?? null
      updatedMatch.priorDecisions.unshift({
        decisionId,
        actionType: payload.arbitrationAction,
        retainedScore:
          updatedMatch.homeScore !== null && updatedMatch.awayScore !== null
            ? `${updatedMatch.homeScore}–${updatedMatch.awayScore}`
            : '—',
        retainedStatus: updatedMatch.status,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        justification,
        evidenceUrls: match.sources.map((s) => s.url),
      })

      await repo.recordMatchArbitration(
        updatedMatch,
        {
          decisionId,
          season: updatedMatch.season,
          entityType: 'match',
          dedupeKey: updatedMatch.dedupeKey,
          targetSources: updatedMatch.sources.map((s) => s.source),
          actionType: payload.arbitrationAction,
          expectedRawValues: before,
          retainedValues: {
            status: updatedMatch.status,
            home_score: updatedMatch.homeScore,
            away_score: updatedMatch.awayScore,
          },
          setValidated,
          justification,
          evidenceUrls: updatedMatch.sources.map((s) => s.url),
          provenanceNotes: {
            derived_from_standings_only: false,
            environment: repo.environment,
            source_observations: updatedMatch.sources.map((s) => ({
              source: s.source,
              status: s.status,
              home_score: s.homeScore,
              away_score: s.awayScore,
            })),
          },
          supersedesDecisionId: priorId && priorId.startsWith('DEC-ADMIN-') ? priorId : null,
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
        },
        actor,
        {
          action: `arbitrate_match:${payload.arbitrationAction}`,
          targetType: 'match',
          targetId: updatedMatch.dedupeKey,
          beforeState: before,
          afterState: {
            status: updatedMatch.status,
            homeScore: updatedMatch.homeScore,
            awayScore: updatedMatch.awayScore,
            validationStatus: updatedMatch.validationStatus,
            decisionId,
          },
          justification,
        },
      )
      message = `Arbitrage enregistré (${decisionId}) pour ${updatedMatch.homeName} – ${updatedMatch.awayName}.`
      extra = { decisionId }
      break
    }

    case 'arbitrate_standing': {
      const standing = (store.standings ?? []).find(
        (s) => s.id === payload.standingId || s.dedupeKey === payload.standingId || s.clubSlug === payload.standingId,
      )
      if (!standing) {
        throw new GovernanceError(404, 'Ligne de classement introuvable dans STAGING.')
      }
      if (!repo.recordEditorialDecision) {
        throw new GovernanceError(501, 'Arbitrage de classement non pris en charge par ce dépôt.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour valider un classement.')
      }
      const nextRank = payload.rank ?? standing.rank
      const nextPlayed = payload.played ?? standing.played
      const nextWon = payload.won ?? standing.won
      const nextDrawn = payload.drawn ?? standing.drawn
      const nextLost = payload.lost ?? standing.lost
      const nextGf = payload.goalsFor ?? standing.goalsFor
      const nextGa = payload.goalsAgainst ?? standing.goalsAgainst
      const nextPts = payload.points ?? standing.points
      const setValidated =
        payload.arbitrationAction === 'accept_source' || payload.arbitrationAction === 'correct_score'
      if (
        setValidated &&
        (nextPlayed < 0 ||
          nextWon < 0 ||
          nextDrawn < 0 ||
          nextLost < 0 ||
          nextPts < 0 ||
          nextWon + nextDrawn + nextLost !== nextPlayed ||
          nextWon * 3 + nextDrawn !== nextPts)
      ) {
        throw new GovernanceError(
          400,
          `Validation refusée : incohérence arithmétique pour ${standing.clubName} (J=${nextPlayed}, V+N+D=${nextWon + nextDrawn + nextLost}, Pts=${nextPts}, 3V+N=${nextWon * 3 + nextDrawn}).`,
        )
      }
      const decisionId = `DEC-STD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      const dedupeKey = standing.dedupeKey || `standing:${standing.season}:${standing.clubSlug}`
      const retainedSource = payload.selectedSource?.trim() || standing.source
      await repo.recordEditorialDecision(
        {
          decisionId,
          season: standing.season,
          entityType: 'standing',
          dedupeKey,
          targetSources: [retainedSource],
          actionType: payload.arbitrationAction,
          expectedRawValues: {
            rank: standing.rank,
            played: standing.played,
            won: standing.won,
            drawn: standing.drawn,
            lost: standing.lost,
            goals_for: standing.goalsFor,
            goals_against: standing.goalsAgainst,
            points: standing.points,
            validation_status: standing.validationStatus,
          },
          retainedValues: {
            source: retainedSource,
            rank: nextRank,
            played: nextPlayed,
            won: nextWon,
            drawn: nextDrawn,
            lost: nextLost,
            goals_for: nextGf,
            goals_against: nextGa,
            points: nextPts,
          },
          setValidated,
          justification,
          evidenceUrls: [],
          provenanceNotes: {
            environment: repo.environment,
            club_slug: standing.clubSlug,
          },
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
        },
        actor,
        {
          action: `arbitrate_standing:${payload.arbitrationAction}`,
          targetType: 'standing',
          targetId: dedupeKey,
          beforeState: {
            rank: standing.rank,
            played: standing.played,
            points: standing.points,
            validationStatus: standing.validationStatus,
          },
          afterState: {
            rank: nextRank,
            played: nextPlayed,
            points: nextPts,
            validationStatus: setValidated
              ? 'validated'
              : payload.arbitrationAction === 'reject_proposal'
                ? 'rejected'
                : 'pending',
            decisionId,
          },
          justification,
        },
      )
      message = `Arbitrage classement enregistré (${decisionId}) pour ${standing.clubName}.`
      extra = { decisionId }
      break
    }

    case 'arbitrate_player': {
      const player = store.players.find(
        (p) => p.id === payload.playerId || p.dedupeKey === payload.playerId,
      )
      if (!player) {
        throw new GovernanceError(404, 'Fiche joueur introuvable dans la file de gouvernance.')
      }
      if (!repo.recordEditorialDecision) {
        throw new GovernanceError(501, 'Arbitrage joueur non pris en charge par ce dépôt.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour statuer sur une fiche joueur.')
      }
      const ownershipOk =
        typeof payload.clubOwnershipVerified === 'boolean'
          ? payload.clubOwnershipVerified
          : player.clubOwnershipVerified
      const seasonOk =
        typeof payload.seasonVerified === 'boolean'
          ? payload.seasonVerified
          : player.seasonVerified
      const setValidated = payload.arbitrationAction === 'accept_source'
      if (setValidated && (!ownershipOk || !seasonOk)) {
        throw new GovernanceError(
          400,
          `Validation refusée pour ${player.fullName} : l’appartenance au club et la saison ${player.season} doivent être vérifiées.`,
        )
      }

      const nextClubSlug =
        typeof payload.clubSlug === 'string' && payload.clubSlug.trim()
          ? payload.clubSlug.trim()
          : player.clubSlug
      const targetClub = store.clubs.find((c) => c.canonicalSlug === nextClubSlug)
      if (!targetClub) {
        throw new GovernanceError(404, `Club canonique inconnu : ${nextClubSlug}.`)
      }

      const existingHistory = Array.isArray(player.clubTransferHistory) ? [...player.clubTransferHistory] : []
      if (nextClubSlug !== player.clubSlug || (payload.transferNote && payload.transferNote.trim())) {
        existingHistory.push({
          fromClubSlug: player.clubSlug,
          fromClubName: player.clubName,
          toClubSlug: targetClub.canonicalSlug,
          toClubName: targetClub.officialName,
          season: player.season,
          recordedAt: now,
          note: (payload.transferNote ?? justification).trim(),
        })
      }

      const sanitizeOptionalInt = (val: unknown, fallback: number | null | undefined, min = 0, max = 99999): number | null => {
        if (val === undefined) return fallback ?? null
        if (val === null || val === '') return null
        const n = Number(val)
        if (!Number.isInteger(n) || n < min || n > max) {
          throw new GovernanceError(400, `Valeur entière invalide (${String(val)}) ; doit être comprise entre ${min} et ${max}.`)
        }
        return n
      }

      const nextShirtNumber = sanitizeOptionalInt(payload.shirtNumber, player.shirtNumber, 1, 99)
      const nextAge = sanitizeOptionalInt(payload.age, player.age, 14, 55)
      const nextPosCode =
        payload.positionCode !== undefined
          ? (payload.positionCode?.trim() || null)
          : (player.positionCode ?? null)
      const nextPosLabel =
        payload.positionLabel !== undefined
          ? (payload.positionLabel?.trim() || player.positionLabel)
          : player.positionLabel
      const nextNationality =
        payload.nationality !== undefined
          ? (payload.nationality?.trim() || null)
          : (player.nationality ?? null)
      const nextDob =
        payload.dateOfBirth !== undefined
          ? (payload.dateOfBirth?.trim() || null)
          : (player.dateOfBirth ?? null)
      const nextHeight =
        payload.height !== undefined
          ? (payload.height?.trim() || null)
          : (player.height ?? null)
      const nextWeight =
        payload.weight !== undefined
          ? (payload.weight?.trim() || null)
          : (player.weight ?? null)

      const mergedSeasonStats = (() => {
        const incoming = payload.seasonStats
        const prev = player.seasonStats ?? {}
        if (incoming === null) return null
        if (incoming === undefined) return player.seasonStats ?? null
        const nextObj = {
          appearances: sanitizeOptionalInt(incoming.appearances, prev.appearances, 0, 100),
          starts: sanitizeOptionalInt(incoming.starts, prev.starts, 0, 100),
          minutes: sanitizeOptionalInt(incoming.minutes, prev.minutes, 0, 10000),
          goals: sanitizeOptionalInt(incoming.goals, prev.goals, 0, 100),
          assists: sanitizeOptionalInt(incoming.assists, prev.assists, 0, 100),
          yellowCards: sanitizeOptionalInt(incoming.yellowCards, prev.yellowCards, 0, 50),
          redCards: sanitizeOptionalInt(incoming.redCards, prev.redCards, 0, 20),
          saves: sanitizeOptionalInt(incoming.saves, prev.saves, 0, 500),
          goalsConceded: sanitizeOptionalInt(incoming.goalsConceded, prev.goalsConceded, 0, 200),
          cleanSheets: sanitizeOptionalInt(incoming.cleanSheets, prev.cleanSheets, 0, 100),
          shotsOnTargetFaced: sanitizeOptionalInt(incoming.shotsOnTargetFaced, prev.shotsOnTargetFaced, 0, 1000),
        }
        return Object.values(nextObj).some((v) => v !== null) ? nextObj : null
      })()

      const nextDupResolution =
        payload.duplicateResolution !== undefined
          ? payload.duplicateResolution
          : payload.arbitrationAction === 'reject_proposal' && (player.duplicateCandidates?.length ?? 0) > 0
            ? 'quarantined_duplicate'
            : (player.duplicateResolution ?? null)

      const decisionId = `DEC-PLY-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      const dedupeKey = player.dedupeKey || `player:${player.season}:${player.clubSlug}:${player.id}`
      const priorDecisionId = player.priorDecisions?.[0]?.decisionId ?? null

      await repo.recordEditorialDecision(
        {
          decisionId,
          season: player.season,
          entityType: 'player',
          dedupeKey,
          targetSources: [player.source],
          actionType: payload.arbitrationAction,
          expectedRawValues: {
            full_name: player.fullName,
            club_slug: player.clubSlug,
            shirt_number: player.shirtNumber ?? null,
            position_code: player.positionCode ?? null,
            position_label: player.positionLabel,
            nationality: player.nationality ?? null,
            age: player.age ?? null,
            club_ownership_verified: player.clubOwnershipVerified,
            season_verified: player.seasonVerified,
            validation_status: player.validationStatus,
          },
          retainedValues: {
            full_name: payload.fullName?.trim() || player.fullName,
            club_slug: targetClub.canonicalSlug,
            club_name: targetClub.officialName,
            shirt_number: nextShirtNumber,
            position_code: nextPosCode,
            position_label: nextPosLabel,
            nationality: nextNationality,
            date_of_birth: nextDob,
            age: nextAge,
            height: nextHeight,
            weight: nextWeight,
            ...(mergedSeasonStats ? { season_stats: mergedSeasonStats } : {}),
            ...(existingHistory.length > 0 ? { club_transfer_history: existingHistory } : {}),
            ...(nextDupResolution ? { duplicate_resolution: nextDupResolution } : {}),
            club_ownership_verified: ownershipOk,
            season_verified: seasonOk,
          },
          setValidated,
          justification,
          evidenceUrls: player.sourceUrl ? [player.sourceUrl] : [],
          provenanceNotes: {
            environment: repo.environment,
            club_slug: targetClub.canonicalSlug,
            transfer_recorded: nextClubSlug !== player.clubSlug,
            duplicate_resolution: nextDupResolution,
          },
          supersedesDecisionId: priorDecisionId && priorDecisionId.startsWith('DEC-PLY-') ? priorDecisionId : null,
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
        },
        actor,
        {
          action: `arbitrate_player:${payload.arbitrationAction}`,
          targetType: 'player',
          targetId: dedupeKey,
          beforeState: {
            validationStatus: player.validationStatus,
            clubSlug: player.clubSlug,
            clubOwnershipVerified: player.clubOwnershipVerified,
            seasonVerified: player.seasonVerified,
            goals: player.seasonStats?.goals ?? null,
          },
          afterState: {
            validationStatus: setValidated
              ? 'validated'
              : payload.arbitrationAction === 'reject_proposal'
                ? 'rejected'
                : 'pending',
            clubSlug: targetClub.canonicalSlug,
            clubOwnershipVerified: ownershipOk,
            seasonVerified: seasonOk,
            goals: mergedSeasonStats?.goals ?? null,
            decisionId,
          },
          justification,
        },
      )
      message = `Décision éditoriale enregistrée (${decisionId}) pour ${payload.fullName?.trim() || player.fullName} (${targetClub.shortName}).`
      extra = { decisionId }
      break
    }

    case 'run_dry_collection': {
      const season = payload.season && /^20\d{2}-20\d{2}$/.test(payload.season) ? payload.season : store.season
      const dryRunDir = path.join(os.tmpdir(), 'onze-ci-admin-dry-run')
      const aliasExportPath = path.join(os.tmpdir(), 'onze-ci-approved-aliases.json')
      const approvedPayload = await getApprovedAliasesPayloadWithRepo(repo)
      fs.writeFileSync(aliasExportPath, JSON.stringify(approvedPayload, null, 2), 'utf-8')
      const result = runStagingPipelineFromServer(
        {
          mode: 'dry-run',
          season,
          confirmIsolatedStaging: false,
          dryRunDir,
          aliasFile: aliasExportPath,
          operational: true,
          prevalidate: true,
        },
        sourceEnv,
      )
      const summary = {
        ...result,
        ranAt: now,
        note: 'Exécution --dry-run locale strictement isolée (aucune écriture STAGING ni Production).',
      }
      await repo.recordDryRunSummary(summary, actor, {
        action: 'run_dry_collection',
        targetType: 'pipeline',
        targetId: season,
        beforeState: null,
        afterState: { ok: result.ok, mode: 'dry-run', exitCode: result.exitCode, aliasCount: approvedPayload.count },
        justification: `Relance contrôlée en mode --dry-run pour la saison ${season}.`,
      })
      message = result.ok
        ? `Collecte dry-run terminée pour ${season} (aucune écriture distante).`
        : `Collecte dry-run terminée avec avertissement : ${result.error ?? 'vérifier les sources'}.`
      extra = { dryRunResult: summary }
      break
    }
  }

  return {
    ok: true,
    message,
    extra,
    state: await getAdminGovernanceStateWithRepo(repo),
  }
}

export async function executeAdminGovernanceAction(
  payload: AdminGovernanceActionPayload,
  actor: AdminActor,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  options: { fetchImpl?: FetchLike; allowLocalMockOrigin?: boolean } = {},
): Promise<{
  ok: true
  message: string
  extra?: Record<string, unknown>
  state: AdminGovernanceState
}> {
  const repo = createGovernanceRepository(sourceEnv, options)
  return executeAdminGovernanceActionWithRepo(repo, payload, actor, sourceEnv)
}
