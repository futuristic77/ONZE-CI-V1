import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  ANOMALY_CATEGORIES,
  type AdminAuditEntry,
  type AdminGovernanceState,
  type AdminMatchItem,
  type AdminPlayerEvaluationRecord,
  type AdminPlayerSeasonStatsRecord,
  type AliasHistoryEntry,
  type AnomalyProposalItem,
  type CanonicalClubItem,
  type ClubAliasItem,
  type ClubModificationEntry,
  type MatchArbitrationAction,
} from '../admin-types.ts'
import {
  GOALKEEPER_ATTRIBUTE_DEFINITIONS,
  OUTFIELD_ATTRIBUTE_DEFINITIONS,
  computePlayerEvaluation,
  normalizePositionToGroup,
} from '../player-rating.ts'
import { resolveAdminAuthMode, type AdminActor } from './admin-auth.ts'
import {
  buildPythonChildEnv,
  redactSecrets,
  runReadOnlyStagingCheck,
  runStagingPipelineFromServer,
} from './python-scraper-bridge.ts'
import {
  GovernanceRepositoryError,
  createGovernanceRepository,
  normalizeAliasKey,
  resolveLocalGovernanceStorePath,
  type ApprovedAliasPayload,
  type GovernanceRepository,
  type InternalGovernanceStore,
} from './repositories/index.ts'

export { normalizeAliasKey }

export function resolveGovernanceStorePath(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  return resolveLocalGovernanceStorePath(sourceEnv)
}

export class GovernanceError extends GovernanceRepositoryError {}

const PROTECTED_MATCH_IDS = new Set(['m-j2-asec-stella', 'm-j5-sol-agboville'])
const PROTECTED_MATCH_DEDUPE_KEYS = new Set([
  'match:2026-2027:j2:asec-mimosas-vs-stella-club',
  'match:2026-2027:j5:sol-fc-vs-es-agboville',
])
const VALID_OFFICIAL_MATCH_STATUSES = new Set([
  'finished',
  'scheduled',
  'postponed',
  'suspended',
  'cancelled',
])

function slugifyClubName(raw: string): string {
  return normalizeAliasKey(raw).replace(/\s+/g, '-')
}

function appendAudit(
  store: InternalGovernanceStore,
  actor: AdminActor,
  entry: Omit<
    AdminAuditEntry,
    'id' | 'createdAt' | 'actorId' | 'actorEmail' | 'actorRole' | 'environment' | 'outcome'
  > & { outcome?: 'success' | 'blocked' },
): void {
  store.auditLogs.unshift({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    beforeState: entry.beforeState,
    afterState: entry.afterState,
    justification: entry.justification,
    outcome: entry.outcome ?? 'success',
    environment: 'local_sandbox',
  })
}

function appendClubHistory(
  store: InternalGovernanceStore,
  actor: AdminActor,
  entry: Omit<ClubModificationEntry, 'id' | 'createdAt' | 'actor'>,
): void {
  store.clubHistory.unshift({
    id: `ch-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actor: actor.email ?? actor.id,
    ...entry,
  })
}

function appendAliasHistory(
  store: InternalGovernanceStore,
  actor: AdminActor,
  entry: Omit<AliasHistoryEntry, 'id' | 'createdAt' | 'actorId' | 'actorEmail'>,
): void {
  store.aliasHistory.unshift({
    id: `ah-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actorId: actor.id,
    actorEmail: actor.email,
    ...entry,
  })
}

export function buildGovernanceStateFromStore(
  store: InternalGovernanceStore,
  repo: GovernanceRepository,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): AdminGovernanceState {
  return {
    environmentMode: 'local_sandbox_non_destructive',
    authMode: resolveAdminAuthMode(sourceEnv),
    season: store.season,
    stagingWritesDisabled: true,
    productionWritesDisabled: true,
    storageInfo: repo.getStorageInfo(),
    clubs: store.clubs,
    clubHistory: store.clubHistory,
    aliases: store.aliases,
    aliasHistory: store.aliasHistory,
    anomalies: store.anomalies,
    matches: store.matches,
    players: store.players,
    sources: store.sources,
    auditLogs: store.auditLogs,
    lastDryRunSummary: store.lastDryRunSummary,
    summary: {
      canonicalClubsCount: store.clubs.length,
      approvedAliasesCount: store.aliases.filter((a) => a.validationStatus === 'approved').length,
      proposedAliasesCount: store.aliases.filter((a) => a.validationStatus === 'proposed').length,
      openAnomaliesCount: store.anomalies.filter((a) => a.proposalStatus === 'pending_review').length,
      pendingOrDivergentMatchesCount: store.matches.filter(
        (m) => m.validationStatus === 'pending' || m.validationStatus === 'divergent',
      ).length,
      quarantinedPlayersCount: store.players.filter(
        (p) => !p.seasonVerified || !p.clubOwnershipVerified || p.validationStatus === 'rejected',
      ).length,
      blockedSourcesCount: store.sources.filter((s) => s.healthStatus === 'blocked').length,
      auditEntriesCount: store.auditLogs.length,
    },
  }
}

export async function getAdminGovernanceState(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  repo: GovernanceRepository = createGovernanceRepository(sourceEnv),
): Promise<AdminGovernanceState> {
  const store = await repo.loadStore()
  return buildGovernanceStateFromStore(store, repo, sourceEnv)
}

export async function getApprovedAliasesPayload(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  repo: GovernanceRepository = createGovernanceRepository(sourceEnv),
): Promise<ApprovedAliasPayload> {
  return repo.getApprovedAliasesPayload()
}

function assertAliasNoCollision(
  store: InternalGovernanceStore,
  normalizedAlias: string,
  targetSlug: string,
  excludeAliasId?: string,
): void {
  if (!normalizedAlias) {
    throw new GovernanceError(400, "L'alias normalisé ne peut pas être vide.")
  }
  const clubsBySlug = new Map(store.clubs.map((c) => [c.canonicalSlug, c]))
  if (!clubsBySlug.has(targetSlug)) {
    throw new GovernanceError(404, `Club canonique inconnu : ${targetSlug}.`)
  }
  const conflict = store.aliases.find(
    (a) =>
      a.id !== excludeAliasId &&
      a.normalizedAlias === normalizedAlias &&
      (a.validationStatus === 'approved' || a.validationStatus === 'proposed'),
  )
  if (conflict) {
    const conflictClub = clubsBySlug.get(conflict.canonicalSlug)
    if (conflict.canonicalSlug !== targetSlug) {
      throw new GovernanceError(
        409,
        `Collision détectée : « ${normalizedAlias} » est déjà rattaché au club « ${conflictClub?.officialName ?? conflict.canonicalSlug} » (${conflict.canonicalSlug}). Aucune fusion automatique autorisée.`,
        {
          collisionTargetSlug: conflict.canonicalSlug,
          collisionTargetName: conflictClub?.officialName ?? conflict.canonicalSlug,
          conflictingAliasId: conflict.id,
        },
      )
    }
    throw new GovernanceError(
      409,
      `Doublon actif : l'alias normalisé « ${normalizedAlias} » existe déjà pour ${conflictClub?.officialName ?? targetSlug}.`,
      {
        collisionTargetSlug: conflict.canonicalSlug,
        conflictingAliasId: conflict.id,
      },
    )
  }
}

export type AdminGovernanceActionPayload =
  | {
      action: 'create_club'
      canonicalSlug?: string
      officialName: string
      shortName: string
      city?: string
      stadium?: string
      justification?: string
    }
  | {
      action: 'update_club'
      canonicalSlug: string
      officialName: string
      shortName: string
      city?: string
      stadium?: string
      isActive?: boolean
      justification: string
    }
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
      includeAllCategoriesFixture?: boolean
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
      expectedVersion?: number
    }
  | {
      action: 'run_dry_collection'
      season?: string
    }
  | {
      action: 'check_staging_readonly'
    }
  | {
      action: 'update_player_evaluation'
      playerId: string
      mode: 'calculated' | 'manual_validated' | 'clear_unavailable'
      overallOverride?: number | null
      attributes?: Record<string, number | null>
      seasonStats?: Partial<AdminPlayerSeasonStatsRecord> | null
      justification: string
    }
  | {
      action: 'update_audit' | 'delete_audit'
      auditId?: string
      justification?: string
    }

function runPythonAnomalyProbe(
  store: InternalGovernanceStore,
  probeClubLabel?: string,
  includeAllCategoriesFixture = false,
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
from onze_scraper.anomalies import ANOMALY_TYPES, detect_anomalies
from onze_scraper.canonical import build_runtime_alias_registry, _parse_alias_payload_rows
from onze_scraper.contracts import ClubRecord, CollectionBundle, ErrorLogRecord, MatchRecord, PlayerRecord, StandingRecord
from onze_scraper.reconciliation import reconcile_bundles

payload = json.loads(sys.stdin.read())
reg = build_runtime_alias_registry(
    _parse_alias_payload_rows(payload.get("approved", [])),
    pending_keys=payload.get("pending", []),
)
season = payload.get("season", "2026-2027")
include_all = bool(payload.get("include_all", False))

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

if include_all:
    b1.clubs.extend([
        ClubRecord(
            source="10namic", url="https://10namic.ci/", season=season,
            canonical_slug="club-inconnu-test", name="AS Mystere Plateau",
            dedupe_key=f"club:{season}:club-inconnu-test", payload_hash="c-unk",
        ),
        ClubRecord(
            source="10namic", url="https://10namic.ci/", season=season,
            canonical_slug="asec-bis", name="ASEC Mimosas Bis",
            dedupe_key=f"club:{season}:asec-bis", payload_hash="c-dup1",
        ),
        ClubRecord(
            source="10namic", url="https://10namic.ci/", season=season,
            canonical_slug="asec-mimosas", name="ASEC Mimosas",
            dedupe_key=f"club:{season}:asec-mimosas", payload_hash="c-dup2",
        ),
    ])
    b1.matches.extend([
        MatchRecord(
            source="10namic", url="https://10namic.ci/", season=season,
            matchday=9, home_club_slug="isca", home_club_name="ISCA",
            away_club_slug="fc-mouna", away_club_name="FC Mouna",
            status="unknown", home_score=1, away_score=0,
            dedupe_key=f"match:{season}:j9:isca-vs-fc-mouna", payload_hash="m-unk",
            season_verified=True, detected_season=season,
        ),
        MatchRecord(
            source="10namic", url="https://10namic.ci/", season="2023-2024",
            matchday=1, home_club_slug="soa", home_club_name="SOA",
            away_club_slug="rca", away_club_name="RCA",
            status="finished", home_score=0, away_score=0,
            dedupe_key="match:2023-2024:j1:soa-vs-rca", payload_hash="m-stale",
            season_verified=False, detected_season="2023-2024",
        ),
    ])
    b1.errors.append(
        ErrorLogRecord(
            source="10namic", url="https://10namic.ci/", stage="validate",
            error_type="StandingPlayedMismatch", error_message="ISCA J != V+N+D",
            context={"dedupe_key": f"standing:{season}:isca"},
        )
    )
    b1.players.append(
        PlayerRecord(
            source="afad", url="https://afad.ci/club/asec-mimosas/", season=season,
            club_slug="asec-mimosas", club_name="ASEC Mimosas", full_name="Joueur Inconnu Test",
            dedupe_key=f"player:{season}:asec-mimosas:joueur-inconnu-test", payload_hash="p-unk",
            club_ownership_verified=False, ownership_note="", season_verified=False,
        )
    )

rep = reconcile_bundles([b1, b2], auto_validate_uncontested=False)
anomalies = [a.to_dict() for a in detect_anomalies([b1, b2], rep, requested_season=season, registry=reg)]
print(json.dumps({"supported_categories": list(ANOMALY_TYPES), "anomalies": anomalies}, ensure_ascii=False))
`

  const res = spawnSync('python3', ['-c', script], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    input: JSON.stringify({
      season: store.season,
      approved: approvedPayload,
      pending: pendingAliases,
      probe_label: probeClubLabel ?? '',
      include_all: includeAllCategoriesFixture,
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
  const validCategories = new Set<string>(ANOMALY_CATEGORIES)
  return (parsed.anomalies ?? [])
    .filter((item) => validCategories.has(String(item.anomaly_type)))
    .map((item) => ({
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

function validateMatchScoreInteger(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 99) {
    return null
  }
  return value
}

function asTrimmedString(value: unknown, fieldName: string): string {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') {
    throw new GovernanceError(400, `Paramètre « ${fieldName} » invalide : chaîne de caractères attendue.`)
  }
  return value.trim()
}

function asRequiredString(value: unknown, fieldName: string): string {
  const trimmed = asTrimmedString(value, fieldName)
  if (!trimmed) {
    throw new GovernanceError(400, `Paramètre obligatoire manquant : « ${fieldName} ».`)
  }
  return trimmed
}

function asOptionalBoolean(value: unknown, fallback: boolean, fieldName: string): boolean {
  if (value === undefined || value === null) return fallback
  if (typeof value !== 'boolean') {
    throw new GovernanceError(400, `Paramètre « ${fieldName} » invalide : booléen attendu.`)
  }
  return value
}

function asOptionalVersion(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new GovernanceError(400, 'Paramètre « expectedVersion » invalide : entier positif ou nul attendu.')
  }
  return value
}

function resolveBlockedAuditTarget(payload: Record<string, unknown>): {
  action: string
  targetType: string
  targetId: string
} {
  const action = typeof payload.action === 'string' && payload.action.trim() ? payload.action.trim() : 'unknown_action'
  if (action === 'update_audit' || action === 'delete_audit') {
    return {
      action,
      targetType: 'audit_log',
      targetId: typeof payload.auditId === 'string' && payload.auditId.trim() ? payload.auditId.trim() : 'audit_logs',
    }
  }
  if (action === 'arbitrate_match') {
    return {
      action:
        typeof payload.arbitrationAction === 'string' && payload.arbitrationAction.trim()
          ? `arbitrate_match:${payload.arbitrationAction.trim()}`
          : 'arbitrate_match',
      targetType: 'match',
      targetId: typeof payload.matchId === 'string' && payload.matchId.trim() ? payload.matchId.trim() : 'unknown_match',
    }
  }
  if (action === 'review_anomaly') {
    return {
      action,
      targetType: 'anomaly_proposal',
      targetId:
        typeof payload.proposalId === 'string' && payload.proposalId.trim() ? payload.proposalId.trim() : 'unknown_anomaly',
    }
  }
  if (action.includes('alias')) {
    return {
      action,
      targetType: 'club_alias',
      targetId:
        typeof payload.aliasId === 'string' && payload.aliasId.trim()
          ? payload.aliasId.trim()
          : typeof payload.canonicalSlug === 'string' && payload.canonicalSlug.trim()
            ? payload.canonicalSlug.trim()
            : 'unknown_alias',
    }
  }
  if (action.includes('club')) {
    return {
      action,
      targetType: 'canonical_club',
      targetId:
        typeof payload.canonicalSlug === 'string' && payload.canonicalSlug.trim()
          ? payload.canonicalSlug.trim()
          : typeof payload.sourceSlug === 'string' && payload.sourceSlug.trim()
            ? payload.sourceSlug.trim()
            : 'unknown_club',
    }
  }
  if (action === 'update_player_evaluation') {
    return {
      action,
      targetType: 'player_evaluation',
      targetId: typeof payload.playerId === 'string' && payload.playerId.trim() ? payload.playerId.trim() : 'unknown_player',
    }
  }
  return { action, targetType: 'governance_action', targetId: action }
}

export async function recordBlockedGovernanceAttempt(
  actor: AdminActor,
  details: {
    action: string
    targetType?: string
    targetId?: string
    justification: string
    statusCode?: number
    beforeState?: Record<string, unknown> | null
    afterState?: Record<string, unknown> | null
  },
  sourceEnv: NodeJS.ProcessEnv = process.env,
  repo: GovernanceRepository = createGovernanceRepository(sourceEnv),
): Promise<void> {
  await repo.withTransaction(async () => {
    const store = await repo.loadStore()
    appendAudit(store, actor, {
      action: details.action,
      targetType: details.targetType ?? 'governance_security',
      targetId: details.targetId ?? 'authorization',
      beforeState: details.beforeState ?? null,
      afterState: details.afterState ?? { statusCode: details.statusCode ?? 403 },
      justification: details.justification,
      outcome: 'blocked',
    })
    await repo.saveStore(store)
  })
}

export async function executeAdminGovernanceAction(
  payload: AdminGovernanceActionPayload,
  actor: AdminActor,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  repo: GovernanceRepository = createGovernanceRepository(sourceEnv),
): Promise<{
  ok: true
  message: string
  extra?: Record<string, unknown>
  state: AdminGovernanceState
}> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new GovernanceError(400, 'Payload de gouvernance invalide : objet JSON attendu.')
  }

  return repo.withTransaction(async () => {
    const store = await repo.loadStore()
    const now = new Date().toISOString()
    let message = 'Action enregistrée.'
    let extra: Record<string, unknown> | undefined

    try {
      switch (payload.action) {
        case 'update_audit':
        case 'delete_audit': {
          throw new GovernanceError(
            403,
            'Journal d’audit immuable : toute modification ou suppression ordinaire des événements d’audit est interdite.',
          )
        }

        case 'merge_clubs': {
          throw new GovernanceError(
            400,
            'Fusion automatique interdite : ONZE CI ne fusionne jamais deux clubs canoniques automatiquement. Utilisez les alias rattachés manuellement.',
          )
        }

    case 'create_club': {
      const officialName = asTrimmedString(payload.officialName, 'officialName')
      const shortName = asTrimmedString(payload.shortName, 'shortName')
      const requestedSlug = asTrimmedString(payload.canonicalSlug, 'canonicalSlug')
      const canonicalSlug = (requestedSlug || slugifyClubName(officialName)).toLowerCase()
      const city = asTrimmedString(payload.city, 'city') || 'Côte d’Ivoire'
      const stadium = asTrimmedString(payload.stadium, 'stadium') || 'Stade à confirmer'
      const rawJustification = asTrimmedString(payload.justification, 'justification')

      if (officialName.length < 2 || shortName.length < 2) {
        throw new GovernanceError(400, 'Nom officiel et nom court (≥ 2 caractères) requis pour créer un club.')
      }
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(canonicalSlug)) {
        throw new GovernanceError(400, `Slug canonique invalide : « ${canonicalSlug} ». Format attendu : kebab-case alphanumérique.`)
      }

      if (store.clubs.some((c) => c.canonicalSlug === canonicalSlug)) {
        throw new GovernanceError(409, `Doublon de club : le slug canonique « ${canonicalSlug} » existe déjà.`)
      }

      const normName = normalizeAliasKey(officialName)
      const duplicateByName = store.clubs.find((c) => normalizeAliasKey(c.officialName) === normName)
      if (duplicateByName) {
        throw new GovernanceError(
          409,
          `Doublon détecté : « ${officialName} » correspond déjà au club canonique « ${duplicateByName.officialName} » (${duplicateByName.canonicalSlug}).`,
          { existingSlug: duplicateByName.canonicalSlug },
        )
      }

      const collidingAlias = store.aliases.find(
        (a) =>
          a.normalizedAlias === normName &&
          (a.validationStatus === 'approved' || a.validationStatus === 'proposed'),
      )
      if (collidingAlias) {
        throw new GovernanceError(
          409,
          `Collision avec un alias actif : « ${officialName} » (${normName}) est déjà rattaché au club « ${collidingAlias.canonicalSlug} ».`,
          { collisionTargetSlug: collidingAlias.canonicalSlug },
        )
      }

      const newClub: CanonicalClubItem = {
        canonicalSlug,
        officialName,
        shortName: shortName.toUpperCase(),
        city,
        stadium,
        isActive: true,
        createdAt: now,
        updatedAt: now,
        updatedBy: actor.email ?? actor.id,
      }
      store.clubs.push(newClub)

      const baseAlias: ClubAliasItem = {
        id: `al-${crypto.randomUUID().slice(0, 8)}`,
        canonicalSlug,
        rawAlias: officialName,
        normalizedAlias: normName,
        provenance: 'canonical_baseline',
        sourceSample: officialName,
        validationStatus: 'approved',
        confidence: 1,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        deactivatedAt: null,
        deactivationReason: null,
        createdAt: now,
      }
      store.aliases.unshift(baseAlias)

      const justification = rawJustification || `Création du club canonique ${officialName} (${canonicalSlug})`

      appendClubHistory(store, actor, {
        canonicalSlug,
        action: 'created',
        beforeState: null,
        afterState: { ...newClub },
        justification,
      })
      appendAliasHistory(store, actor, {
        aliasId: baseAlias.id,
        action: 'approved',
        canonicalSlug,
        normalizedAlias: normName,
        previousState: null,
        newState: { ...baseAlias },
        reason: justification,
      })
      appendAudit(store, actor, {
        action: 'create_club',
        targetType: 'canonical_club',
        targetId: canonicalSlug,
        beforeState: null,
        afterState: { ...newClub },
        justification,
      })
      message = `Club canonique « ${officialName} » (${canonicalSlug}) créé.`
      extra = { canonicalSlug }
      break
    }

    case 'update_club': {
      const targetSlug = asRequiredString(payload.canonicalSlug, 'canonicalSlug')
      const idx = store.clubs.findIndex((c) => c.canonicalSlug === targetSlug)
      if (idx === -1) {
        throw new GovernanceError(404, `Club canonique introuvable : ${targetSlug}.`)
      }
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification (≥ 4 caractères) est requise pour modifier un club canonique.')
      }

      const current = store.clubs[idx]
      const officialName =
        payload.officialName !== undefined ? asTrimmedString(payload.officialName, 'officialName') : current.officialName.trim()
      const shortName =
        payload.shortName !== undefined ? asTrimmedString(payload.shortName, 'shortName') : current.shortName.trim()
      const city = payload.city !== undefined ? asTrimmedString(payload.city, 'city') : current.city.trim()
      const stadium = payload.stadium !== undefined ? asTrimmedString(payload.stadium, 'stadium') : current.stadium.trim()
      const isActive = asOptionalBoolean(payload.isActive, current.isActive, 'isActive')

      if (officialName.length < 2 || shortName.length < 2) {
        throw new GovernanceError(400, 'Nom officiel et nom court (≥ 2 caractères) requis.')
      }

      const normName = normalizeAliasKey(officialName)
      const duplicateByName = store.clubs.find(
        (c) => c.canonicalSlug !== current.canonicalSlug && normalizeAliasKey(c.officialName) === normName,
      )
      if (duplicateByName) {
        throw new GovernanceError(
          409,
          `Doublon détecté : « ${officialName} » appartient déjà au club « ${duplicateByName.officialName} » (${duplicateByName.canonicalSlug}).`,
        )
      }

      const collidingAlias = store.aliases.find(
        (a) =>
          a.canonicalSlug !== current.canonicalSlug &&
          a.normalizedAlias === normName &&
          (a.validationStatus === 'approved' || a.validationStatus === 'proposed'),
      )
      if (collidingAlias) {
        throw new GovernanceError(
          409,
          `Collision d’alias : « ${officialName} » est déjà rattaché au club « ${collidingAlias.canonicalSlug} ».`,
        )
      }

      const before = { ...current }
      const updated: CanonicalClubItem = {
        ...current,
        officialName,
        shortName: shortName.toUpperCase(),
        city,
        stadium,
        isActive,
        updatedAt: now,
        updatedBy: actor.email ?? actor.id,
      }
      store.clubs[idx] = updated

      const histAction =
        current.isActive && !isActive ? 'deactivated' : !current.isActive && isActive ? 'reactivated' : 'updated'
      appendClubHistory(store, actor, {
        canonicalSlug: updated.canonicalSlug,
        action: histAction,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      appendAudit(store, actor, {
        action: 'update_club',
        targetType: 'canonical_club',
        targetId: updated.canonicalSlug,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Club « ${updated.officialName} » mis à jour.`
      break
    }

    case 'add_alias':
    case 'attach_alias': {
      const canonicalSlug = asRequiredString(payload.canonicalSlug, 'canonicalSlug')
      const rawAlias = asTrimmedString(payload.rawAlias, 'rawAlias')
      const normalized = normalizeAliasKey(rawAlias)
      if (payload.status !== undefined && payload.status !== 'proposed' && payload.status !== 'approved') {
        throw new GovernanceError(400, 'Statut initial d’alias invalide : « proposed » ou « approved » attendu.')
      }
      const status = payload.status === 'proposed' ? 'proposed' : 'approved'
      assertAliasNoCollision(store, normalized, canonicalSlug)

      const provenance = asTrimmedString(payload.provenance, 'provenance') || 'manual_admin'
      const sourceSample = asTrimmedString(payload.sourceSample, 'sourceSample') || rawAlias
      const rawJustification = asTrimmedString(payload.justification, 'justification')

      const newAlias: ClubAliasItem = {
        id: `al-${crypto.randomUUID().slice(0, 8)}`,
        canonicalSlug,
        rawAlias,
        normalizedAlias: normalized,
        provenance,
        sourceSample,
        validationStatus: status,
        confidence: status === 'approved' ? 1 : 0.9,
        decidedBy: status === 'approved' ? (actor.email ?? actor.id) : null,
        decidedAt: status === 'approved' ? now : null,
        deactivatedAt: null,
        deactivationReason: null,
        createdAt: now,
      }
      store.aliases.unshift(newAlias)
      const justification = rawJustification || `Ajout alias '${rawAlias}' → ${canonicalSlug}`
      appendAliasHistory(store, actor, {
        aliasId: newAlias.id,
        action: status === 'approved' ? 'approved' : 'proposed',
        canonicalSlug: newAlias.canonicalSlug,
        normalizedAlias: newAlias.normalizedAlias,
        previousState: null,
        newState: { ...newAlias },
        reason: justification,
      })
      appendAudit(store, actor, {
        action: payload.action,
        targetType: 'club_alias',
        targetId: newAlias.id,
        beforeState: null,
        afterState: { ...newAlias },
        justification,
      })
      message = `Alias « ${rawAlias} » (${normalized}) enregistré pour ${canonicalSlug}.`
      extra = { aliasId: newAlias.id }
      break
    }

    case 'update_alias': {
      const aliasId = asRequiredString(payload.aliasId, 'aliasId')
      const idx = store.aliases.findIndex((a) => a.id === aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour modifier un alias.')
      }
      const current = store.aliases[idx]
      const nextRaw = asTrimmedString(payload.rawAlias, 'rawAlias')
      const nextNorm = normalizeAliasKey(nextRaw)
      const nextProvenance = asTrimmedString(payload.provenance, 'provenance') || current.provenance
      assertAliasNoCollision(store, nextNorm, current.canonicalSlug, current.id)

      const before = { ...current }
      const updated: ClubAliasItem = {
        ...current,
        rawAlias: nextRaw,
        normalizedAlias: nextNorm,
        provenance: nextProvenance,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
      }
      store.aliases[idx] = updated
      appendAliasHistory(store, actor, {
        aliasId: updated.id,
        action: 'edited',
        canonicalSlug: updated.canonicalSlug,
        normalizedAlias: updated.normalizedAlias,
        previousState: before,
        newState: { ...updated },
        reason: justification,
      })
      appendAudit(store, actor, {
        action: 'update_alias',
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Alias mis à jour : « ${nextRaw} » (${nextNorm}).`
      break
    }

    case 'validate_alias': {
      const aliasId = asRequiredString(payload.aliasId, 'aliasId')
      const idx = store.aliases.findIndex((a) => a.id === aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Proposition d’alias introuvable.')
      }
      const current = store.aliases[idx]
      assertAliasNoCollision(store, current.normalizedAlias, current.canonicalSlug, current.id)
      const rawJustification = asTrimmedString(payload.justification, 'justification')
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
      store.aliases[idx] = updated

      for (const anom of store.anomalies) {
        if (
          anom.anomalyType === 'probable_alias' &&
          anom.proposalStatus === 'pending_review' &&
          (anom.suggestedAction.alias_id === current.id ||
            anom.suggestedAction.normalized_alias === current.normalizedAlias)
        ) {
          anom.proposalStatus = 'accepted'
          anom.reviewedBy = actor.email ?? actor.id
          anom.reviewedAt = now
          anom.reviewReason = rawJustification || `Alias validé vers ${current.canonicalSlug}`
        }
      }

      const justification =
        rawJustification || `Validation éditoriale de ${current.normalizedAlias} → ${current.canonicalSlug}`

      appendAliasHistory(store, actor, {
        aliasId: updated.id,
        action: 'approved',
        canonicalSlug: updated.canonicalSlug,
        normalizedAlias: updated.normalizedAlias,
        previousState: before,
        newState: { ...updated },
        reason: justification,
      })
      appendAudit(store, actor, {
        action: 'validate_alias',
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Alias « ${current.normalizedAlias} → ${current.canonicalSlug} » validé et actif.`
      break
    }

    case 'reject_alias':
    case 'deactivate_alias': {
      const aliasId = asRequiredString(payload.aliasId, 'aliasId')
      const idx = store.aliases.findIndex((a) => a.id === aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour désactiver ou rejeter un alias.')
      }
      const current = store.aliases[idx]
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
      store.aliases[idx] = updated
      appendAliasHistory(store, actor, {
        aliasId: updated.id,
        action: nextStatus,
        canonicalSlug: updated.canonicalSlug,
        normalizedAlias: updated.normalizedAlias,
        previousState: before,
        newState: { ...updated },
        reason: justification,
      })
      appendAudit(store, actor, {
        action: payload.action,
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Alias « ${current.rawAlias} » marqué comme ${nextStatus} (historique conservé).`
      break
    }

    case 'delete_alias': {
      const aliasId = asRequiredString(payload.aliasId, 'aliasId')
      const idx = store.aliases.findIndex((a) => a.id === aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const current = store.aliases[idx]
      if (current.validationStatus === 'approved' || current.provenance === 'canonical_baseline') {
        const reason = (payload.justification ?? 'Désactivation avec conservation historique').trim()
        const before = { ...current }
        store.aliases[idx] = {
          ...current,
          validationStatus: 'deactivated',
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
          deactivatedAt: now,
          deactivationReason: reason,
        }
        appendAliasHistory(store, actor, {
          aliasId: current.id,
          action: 'deactivated',
          canonicalSlug: current.canonicalSlug,
          normalizedAlias: current.normalizedAlias,
          previousState: before,
          newState: { ...store.aliases[idx] },
          reason,
        })
        appendAudit(store, actor, {
          action: 'deactivate_alias_history_preserved',
          targetType: 'club_alias',
          targetId: current.id,
          beforeState: before,
          afterState: { ...store.aliases[idx] },
          justification: reason,
        })
        message = `Règle d'historique : l'alias « ${current.rawAlias} » a été désactivé sans suppression d'historique.`
      } else {
        const before = { ...current }
        const reason = (payload.justification ?? 'Suppression brouillon / proposition non approuvée').trim()
        store.aliases.splice(idx, 1)
        appendAliasHistory(store, actor, {
          aliasId: current.id,
          action: 'deleted',
          canonicalSlug: current.canonicalSlug,
          normalizedAlias: current.normalizedAlias,
          previousState: before,
          newState: null,
          reason,
        })
        appendAudit(store, actor, {
          action: 'delete_alias',
          targetType: 'club_alias',
          targetId: current.id,
          beforeState: before,
          afterState: null,
          justification: reason,
        })
        message = `Brouillon d'alias « ${current.rawAlias} » supprimé.`
      }
      break
    }

    case 'run_anomaly_scan': {
      const probeClubLabel = asTrimmedString(payload.probeClubLabel, 'probeClubLabel')
      const includeAllCategoriesFixture = asOptionalBoolean(
        payload.includeAllCategoriesFixture,
        false,
        'includeAllCategoriesFixture',
      )
      const detected = runPythonAnomalyProbe(
        store,
        probeClubLabel || undefined,
        includeAllCategoriesFixture,
        sourceEnv,
      )
      const existingIds = new Set(store.anomalies.map((a) => a.proposalId))
      let added = 0
      for (const item of detected) {
        if (!existingIds.has(item.proposalId)) {
          store.anomalies.unshift(item)
          added += 1
        }
      }
      appendAudit(store, actor, {
        action: 'run_anomaly_scan',
        targetType: 'anomaly_scanner',
        targetId: store.season,
        beforeState: null,
        afterState: {
          detectedCount: detected.length,
          newlyQueuedCount: added,
          categoriesDetected: [...new Set(detected.map((d) => d.anomalyType))],
        },
        justification: `Analyse automatique des anomalies exécutée (${detected.length} détectées, ${added} ajoutées ; aucune validation automatique).`,
      })
      message = `Scan Python terminé : ${detected.length} proposition(s) analysée(s), ${added} nouvelle(s) ajoutée(s).`
      extra = {
        detectedCount: detected.length,
        newlyQueuedCount: added,
        categoriesDetected: [...new Set(detected.map((d) => d.anomalyType))],
      }
      break
    }

    case 'review_anomaly': {
      const proposalId = asRequiredString(payload.proposalId, 'proposalId')
      const anom = store.anomalies.find((a) => a.proposalId === proposalId)
      if (!anom) {
        throw new GovernanceError(404, 'Proposition d’anomalie introuvable.')
      }
      const decision = asRequiredString(payload.decision, 'decision')
      if (!['accept', 'reject', 'dismiss'].includes(decision)) {
        throw new GovernanceError(400, 'Décision invalide : attendu accept, reject ou dismiss.')
      }
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est obligatoire pour statuer sur une anomalie.')
      }
      const before = { proposalStatus: anom.proposalStatus }
      anom.proposalStatus =
        decision === 'accept' ? 'accepted' : decision === 'reject' ? 'rejected' : 'dismissed'
      anom.reviewedBy = actor.email ?? actor.id
      anom.reviewedAt = now
      anom.reviewReason = justification

      // Strict separation: automatic detection flag stays false; only human-approved alias proposal is linked.
      if (decision === 'accept' && anom.anomalyType === 'probable_alias') {
        const targetAliasId = anom.suggestedAction.alias_id
        if (typeof targetAliasId === 'string') {
          const al = store.aliases.find((a) => a.id === targetAliasId)
          if (al && al.validationStatus === 'proposed') {
            assertAliasNoCollision(store, al.normalizedAlias, al.canonicalSlug, al.id)
            al.validationStatus = 'approved'
            al.confidence = 1
            al.decidedBy = actor.email ?? actor.id
            al.decidedAt = now
          }
        }
      }

      appendAudit(store, actor, {
        action: `anomaly_${decision}`,
        targetType: 'anomaly_proposal',
        targetId: anom.proposalId,
        beforeState: before,
        afterState: {
          proposalStatus: anom.proposalStatus,
          reviewedBy: anom.reviewedBy,
          editorialValidated: anom.editorialValidated,
        },
        justification,
      })
      message = `Proposition ${anom.proposalId} marquée « ${anom.proposalStatus} ».`
      break
    }

    case 'arbitrate_match': {
      const matchId = asRequiredString(payload.matchId, 'matchId')
      const match = store.matches.find((m) => m.id === matchId || m.dedupeKey === matchId)
      if (!match) {
        throw new GovernanceError(404, 'Rencontre introuvable dans le centre d’arbitrage.')
      }
      if (
        match.phase317Protected ||
        PROTECTED_MATCH_IDS.has(match.id) ||
        PROTECTED_MATCH_DEDUPE_KEYS.has(match.dedupeKey)
      ) {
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
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour tout arbitrage.')
      }

      const currentVersion = match.versionHistory[match.versionHistory.length - 1]?.version ?? 0
      const expectedVersion = asOptionalVersion(payload.expectedVersion)
      if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
        throw new GovernanceError(
          409,
          `Conflit de version concurrente : la rencontre a déjà été modifiée entre-temps (version attendue v${expectedVersion}, version actuelle v${currentVersion}).`,
          { expectedVersion, currentVersion },
        )
      }

      const before = {
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        validationStatus: match.validationStatus,
      }

      const selectedSource = asTrimmedString(payload.selectedSource, 'selectedSource')
      const explicitStatus = asTrimmedString(payload.matchStatus, 'matchStatus')

      let nextHomeScore = match.homeScore
      let nextAwayScore = match.awayScore
      let nextStatus = match.status
      let nextValidationStatus = match.validationStatus
      let nextHasDiscrepancy = match.hasDiscrepancy
      let nextDiscrepancySummary = match.discrepancySummary
      let nextVerificationRequested = match.verificationRequested
      let nextVerificationNote = match.verificationNote
      let sourceToAccept: (typeof match.sources)[number] | undefined
      let sourceToReject: (typeof match.sources)[number] | undefined

      if (payload.arbitrationAction === 'accept_source') {
        if (!selectedSource) {
          throw new GovernanceError(400, 'Source explicite requise pour accepter une observation.')
        }
        // NEVER fall back silently to match.sources[0] if selectedSource does not exist!
        const chosen = match.sources.find((s) => s.source === selectedSource)
        if (!chosen) {
          throw new GovernanceError(
            404,
            `Source introuvable : « ${selectedSource} » n’existe pas pour ${match.homeName} – ${match.awayName}. Aucune sélection silencieuse autorisée.`,
          )
        }
        if (chosen.observationStatus === 'rejected') {
          throw new GovernanceError(
            400,
            `La source « ${selectedSource} » a été préalablement rejetée et ne peut pas être acceptée directement.`,
          )
        }

        // NEVER auto-convert `unknown` -> `finished`!
        if (chosen.status === 'unknown') {
          if (!explicitStatus || explicitStatus === 'unknown' || !VALID_OFFICIAL_MATCH_STATUSES.has(explicitStatus)) {
            throw new GovernanceError(
              400,
              `Statut source « unknown » : impossible de transformer automatiquement un statut inconnu en « finished ». Précisez explicitement un statut officiel confirmé ou utilisez « Corriger le score ».`,
            )
          }
        }

        nextStatus =
          chosen.status === 'unknown'
            ? explicitStatus
            : explicitStatus && VALID_OFFICIAL_MATCH_STATUSES.has(explicitStatus)
              ? explicitStatus
              : chosen.status

        if (!VALID_OFFICIAL_MATCH_STATUSES.has(nextStatus)) {
          throw new GovernanceError(400, `Statut de rencontre non valide pour validation : « ${nextStatus} ».`)
        }

        if (nextStatus === 'finished') {
          const hs = validateMatchScoreInteger(chosen.homeScore)
          const as = validateMatchScoreInteger(chosen.awayScore)
          if (hs === null || as === null) {
            throw new GovernanceError(400, `La source « ${selectedSource} » ne contient pas de score entier valide.`)
          }
          nextHomeScore = hs
          nextAwayScore = as
        } else {
          nextHomeScore = chosen.homeScore
          nextAwayScore = chosen.awayScore
        }

        sourceToAccept = chosen
        nextValidationStatus = 'validated'
        nextHasDiscrepancy = false
        nextDiscrepancySummary = null
        nextVerificationRequested = false
        nextVerificationNote = null
      } else if (payload.arbitrationAction === 'reject_source') {
        if (!selectedSource) {
          throw new GovernanceError(400, 'Source explicite requise pour rejeter une observation.')
        }
        const chosen = match.sources.find((s) => s.source === selectedSource)
        if (!chosen) {
          throw new GovernanceError(
            404,
            `Source introuvable : « ${selectedSource} » n’existe pas pour ${match.homeName} – ${match.awayName}.`,
          )
        }
        sourceToReject = chosen
        nextValidationStatus = match.hasDiscrepancy ? 'divergent' : 'pending'
      } else if (payload.arbitrationAction === 'correct_score') {
        const hs = validateMatchScoreInteger(payload.homeScore)
        const as = validateMatchScoreInteger(payload.awayScore)
        if (hs === null || as === null) {
          throw new GovernanceError(
            400,
            'Scores invalides : seuls des entiers positifs ou nuls (0–99) sont acceptés.',
          )
        }
        if (!explicitStatus || explicitStatus === 'unknown' || !VALID_OFFICIAL_MATCH_STATUSES.has(explicitStatus)) {
          throw new GovernanceError(
            400,
            'Statut officiel explicite requis (finished, scheduled, postponed, suspended ou cancelled) ; statut « unknown » refusé.',
          )
        }
        nextHomeScore = hs
        nextAwayScore = as
        nextStatus = explicitStatus
        nextValidationStatus = 'validated'
        nextHasDiscrepancy = false
        nextDiscrepancySummary = null
        nextVerificationRequested = false
        nextVerificationNote = null
      } else if (payload.arbitrationAction === 'reject_proposal') {
        nextValidationStatus = 'rejected'
      } else if (payload.arbitrationAction === 'keep_pending') {
        nextValidationStatus = 'pending'
        nextVerificationRequested = true
        nextVerificationNote = justification
      } else {
        throw new GovernanceError(400, 'Action d’arbitrage non reconnue.')
      }

      const candidateRetainedScore =
        nextHomeScore !== null && nextAwayScore !== null ? `${nextHomeScore}–${nextAwayScore}` : '—'
      const latestDecision = match.priorDecisions[0]
      if (
        latestDecision &&
        latestDecision.actionType === payload.arbitrationAction &&
        latestDecision.retainedScore === candidateRetainedScore &&
        latestDecision.retainedStatus === nextStatus &&
        latestDecision.justification === justification &&
        ((latestDecision.provenanceNotes?.selectedSource as string | undefined) ?? '') ===
          (selectedSource || '')
      ) {
        throw new GovernanceError(
          409,
          'Doublon d’arbitrage détecté : cette décision identique est déjà la plus récente sur ce match.',
          { duplicateDecisionId: latestDecision.decisionId },
        )
      }

      if (sourceToAccept) {
        sourceToAccept.observationStatus = 'accepted'
      }
      if (sourceToReject) {
        sourceToReject.observationStatus = 'rejected'
        sourceToReject.rejectionReason = justification
      }
      match.homeScore = nextHomeScore
      match.awayScore = nextAwayScore
      match.status = nextStatus
      match.validationStatus = nextValidationStatus
      match.hasDiscrepancy = nextHasDiscrepancy
      match.discrepancySummary = nextDiscrepancySummary
      match.verificationRequested = nextVerificationRequested
      match.verificationNote = nextVerificationNote

      const nextVersion = currentVersion + 1
      match.versionHistory.push({
        version: nextVersion,
        updatedAt: now,
        actor: actor.email ?? actor.id,
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        validationStatus: match.validationStatus,
        note: justification,
      })

      const decisionId = `DEC-ADMIN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      match.priorDecisions.unshift({
        decisionId,
        actionType: payload.arbitrationAction,
        retainedScore: candidateRetainedScore,
        retainedStatus: match.status,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        justification,
        evidenceUrls: match.sources.map((s) => s.url),
        ...(selectedSource ? { provenanceNotes: { selectedSource } } : {}),
      })

      appendAudit(store, actor, {
        action: `arbitrate_match:${payload.arbitrationAction}`,
        targetType: 'match',
        targetId: match.dedupeKey,
        beforeState: before,
        afterState: {
          status: match.status,
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          validationStatus: match.validationStatus,
          version: nextVersion,
          decisionId,
          ...(selectedSource ? { selectedSource } : {}),
        },
        justification,
      })
      message = `Arbitrage enregistré (${decisionId}) pour ${match.homeName} – ${match.awayName}.`
      extra = { decisionId, version: nextVersion }
      break
    }

    case 'run_dry_collection': {
      const requestedSeason = asTrimmedString(payload.season, 'season')
      const season = requestedSeason && /^20\d{2}-20\d{2}$/.test(requestedSeason) ? requestedSeason : store.season
      const dryRunRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'onze-ci-dry-run-'))
      const dryRunDir = path.join(dryRunRoot, 'artifacts')
      const aliasExportPath = path.join(dryRunRoot, 'approved-aliases.json')
      let result
      try {
        const aliasesPayload = await repo.getApprovedAliasesPayload()
        fs.writeFileSync(aliasExportPath, JSON.stringify(aliasesPayload, null, 2), 'utf-8')
        result = runStagingPipelineFromServer(
          {
            mode: 'dry-run',
            season,
            confirmIsolatedStaging: false,
            dryRunDir,
          },
          sourceEnv,
        )
      } finally {
        fs.rmSync(dryRunRoot, { recursive: true, force: true })
      }
      store.lastDryRunSummary = {
        ...result,
        ranAt: now,
        note: 'Exécution --dry-run locale strictement isolée (aucune écriture STAGING ni Production).',
      }
      appendAudit(store, actor, {
        action: 'run_dry_collection',
        targetType: 'pipeline',
        targetId: season,
        beforeState: null,
        afterState: { ok: result.ok, mode: 'dry-run', exitCode: result.exitCode },
        justification: `Relance contrôlée en mode --dry-run pour la saison ${season}.`,
      })
      message = result.ok
        ? `Collecte dry-run terminée pour ${season} (aucune écriture distante).`
        : `Collecte dry-run terminée avec avertissement : ${result.error ?? 'vérifier les sources'}.`
      extra = { dryRunResult: store.lastDryRunSummary }
      break
    }

    case 'check_staging_readonly': {
      const report = runReadOnlyStagingCheck(sourceEnv)
      extra = { stagingStatus: report }
      message = report.connection_ok
        ? 'Contrôle lecture seule STAGING réussi.'
        : `Contrôle lecture seule STAGING : ${report.blocking_reason ?? 'non configuré localement'}.`
      break
    }

    case 'update_player_evaluation': {
      const playerId = asRequiredString(payload.playerId, 'playerId')
      const player = store.players.find((p) => p.id === playerId || p.dedupeKey === playerId)
      if (!player) {
        throw new GovernanceError(404, 'Joueur introuvable dans la file de gouvernance.')
      }
      if (!player.clubOwnershipVerified || !player.seasonVerified || player.validationStatus !== 'validated') {
        throw new GovernanceError(
          403,
          `Garde-fou quarantaine : impossible de publier une évaluation pour « ${player.fullName} » tant que l’appartenance club et la saison ne sont pas validées (${player.validationStatus}).`,
        )
      }
      const justification = asTrimmedString(payload.justification, 'justification')
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour toute évaluation joueur.')
      }

      const positionGroup = normalizePositionToGroup(player.positionCode, player.positionLabel)
      const isGk = positionGroup === 'Gardiens'
      const expectedDefs = isGk ? GOALKEEPER_ATTRIBUTE_DEFINITIONS : OUTFIELD_ATTRIBUTE_DEFINITIONS
      const before = {
        evaluation: player.evaluation ?? null,
        seasonStats: player.seasonStats ?? null,
      }

      const prevHistory = player.evaluation?.history ?? []

      if (payload.mode === 'clear_unavailable') {
        const nextEval: AdminPlayerEvaluationRecord = {
          status: 'unavailable',
          overall: null,
          attributeSet: isGk ? 'goalkeeper' : 'outfield',
          attributes: Object.fromEntries(expectedDefs.map((d) => [d.key, null])),
          method: 'unavailable',
          updatedBy: actor.email ?? actor.id,
          updatedAt: now,
          justification,
          history: [
            {
              season: player.season,
              recordedAt: now,
              overall: null,
              status: 'unavailable',
              method: 'Réinitialisation éditoriale',
              actor: actor.email ?? actor.id,
              note: justification,
            },
            ...prevHistory,
          ],
        }
        player.evaluation = nextEval
        appendAudit(store, actor, {
          action: 'update_player_evaluation:clear_unavailable',
          targetType: 'player_evaluation',
          targetId: player.dedupeKey,
          beforeState: before,
          afterState: { evaluation: nextEval },
          justification,
        })
        message = `Évaluation réinitialisée à « Évaluation indisponible » pour ${player.fullName}.`
        break
      }

      if (!payload.attributes || typeof payload.attributes !== 'object' || Array.isArray(payload.attributes)) {
        throw new GovernanceError(400, 'Objet « attributes » requis pour enregistrer une évaluation.')
      }

      const cleanAttributes: Record<string, number | null> = {}
      for (const def of expectedDefs) {
        const raw = payload.attributes[def.key]
        if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 99) {
          throw new GovernanceError(
            400,
            `Attribut « ${def.code} (${def.label}) » invalide : entier entre 1 et 99 attendu pour ce poste.`,
          )
        }
        cleanAttributes[def.key] = raw
      }

      // Refuser les attributs de joueur de champ sur un gardien (et vice versa)
      const allowedKeys = new Set<string>(expectedDefs.map((d) => d.key))
      for (const k of Object.keys(payload.attributes)) {
        if (!allowedKeys.has(k)) {
          throw new GovernanceError(
            400,
            isGk
              ? `Attribut « ${k} » interdit pour un gardien de but (utilisez PLO, JPD, REF, PLA, PRB, PHY).`
              : `Attribut « ${k} » non applicable à un joueur de champ.`,
          )
        }
      }

      let manualOverall: number | null = null
      if (payload.mode === 'manual_validated' && payload.overallOverride !== undefined && payload.overallOverride !== null) {
        if (
          typeof payload.overallOverride !== 'number' ||
          !Number.isInteger(payload.overallOverride) ||
          payload.overallOverride < 40 ||
          payload.overallOverride > 99
        ) {
          throw new GovernanceError(400, 'La note générale manuelle doit être un entier entre 40 et 99.')
        }
        manualOverall = payload.overallOverride
      }

      const computed = computePlayerEvaluation({
        positionGroup,
        positionCode: player.positionCode,
        outfieldAttributes: isGk ? null : cleanAttributes,
        goalkeeperAttributes: isGk ? cleanAttributes : null,
        manualOverride:
          payload.mode === 'manual_validated'
            ? {
                status: 'manual_validated',
                overall: manualOverall,
                attributes: cleanAttributes,
                updatedBy: actor.email ?? actor.id,
                updatedAt: now,
                justification,
              }
            : null,
      })

      if (payload.seasonStats && typeof payload.seasonStats === 'object') {
        const prev = player.seasonStats ?? {
          appearances: null,
          starts: null,
          minutes: null,
          goals: null,
          assists: null,
          yellowCards: null,
          redCards: null,
          saves: null,
          goalsConceded: null,
          cleanSheets: null,
          shotsOnTargetFaced: null,
        }
        const optNonNegInt = (v: unknown, label: string): number | null | undefined => {
          if (v === undefined) return undefined
          if (v === null) return null
          if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 5000) {
            throw new GovernanceError(400, `Statistique « ${label} » invalide : entier >= 0 ou null attendu.`)
          }
          return v
        }
        const nextStats: AdminPlayerSeasonStatsRecord = {
          appearances: optNonNegInt(payload.seasonStats.appearances, 'Matchs') ?? prev.appearances,
          starts: optNonNegInt(payload.seasonStats.starts, 'Titularisations') ?? prev.starts,
          minutes: optNonNegInt(payload.seasonStats.minutes, 'Minutes') ?? prev.minutes,
          goals: optNonNegInt(payload.seasonStats.goals, 'Buts') ?? prev.goals,
          assists: optNonNegInt(payload.seasonStats.assists, 'Passes décisives') ?? prev.assists,
          yellowCards: optNonNegInt(payload.seasonStats.yellowCards, 'Cartons jaunes') ?? prev.yellowCards,
          redCards: optNonNegInt(payload.seasonStats.redCards, 'Cartons rouges') ?? prev.redCards,
          saves: isGk ? (optNonNegInt(payload.seasonStats.saves, 'Arrêts') ?? prev.saves ?? null) : null,
          goalsConceded: isGk
            ? (optNonNegInt(payload.seasonStats.goalsConceded, 'Buts encaissés') ?? prev.goalsConceded ?? null)
            : null,
          cleanSheets: isGk
            ? (optNonNegInt(payload.seasonStats.cleanSheets, 'Clean sheets') ?? prev.cleanSheets ?? null)
            : null,
          shotsOnTargetFaced: isGk
            ? (optNonNegInt(payload.seasonStats.shotsOnTargetFaced, 'Tirs cadrés subis') ??
              prev.shotsOnTargetFaced ??
              null)
            : null,
        }
        player.seasonStats = nextStats
      }

      const nextEval: AdminPlayerEvaluationRecord = {
        status: payload.mode,
        overall: computed.overall,
        attributeSet: computed.attributeSet,
        attributes: cleanAttributes,
        method:
          payload.mode === 'manual_validated'
            ? manualOverall !== null
              ? 'Validation manuelle directe (OVR + 6 attributs)'
              : 'Validation manuelle des 6 attributs (pondération par poste)'
            : `Calcul pondéré par poste (${computed.formulaSummary})`,
        updatedBy: actor.email ?? actor.id,
        updatedAt: now,
        justification,
        history: [
          {
            season: player.season,
            recordedAt: now,
            overall: computed.overall,
            status: payload.mode,
            method: payload.mode === 'manual_validated' ? 'Validation manuelle' : 'Calcul pondéré',
            actor: actor.email ?? actor.id,
            note: justification,
          },
          ...prevHistory,
        ],
      }

      player.evaluation = nextEval
      appendAudit(store, actor, {
        action: `update_player_evaluation:${payload.mode}`,
        targetType: 'player_evaluation',
        targetId: player.dedupeKey,
        beforeState: before,
        afterState: {
          evaluation: nextEval,
          seasonStats: player.seasonStats ?? null,
        },
        justification,
      })
      message = `Évaluation enregistrée pour ${player.fullName} : ${computed.overall !== null ? `${computed.overall}/100 (${computed.statusLabel})` : computed.statusLabel}.`
      extra = { evaluation: nextEval }
      break
    }

    default: {
      const unknownAction = String((payload as { action?: unknown }).action ?? '')
      throw new GovernanceError(400, `Action de gouvernance non supportée : « ${unknownAction} ».`)
    }
      }
    } catch (err) {
      if (err instanceof GovernanceError && err.statusCode < 500) {
        const cleanStore = await repo.loadStore()
        const blockedTarget = resolveBlockedAuditTarget(payload as unknown as Record<string, unknown>)
        appendAudit(cleanStore, actor, {
          action: blockedTarget.action,
          targetType: blockedTarget.targetType,
          targetId: blockedTarget.targetId,
          beforeState: null,
          afterState: { statusCode: err.statusCode, ...(err.details ?? {}) },
          justification: redactSecrets(err.message, sourceEnv),
          outcome: 'blocked',
        })
        await repo.saveStore(cleanStore)
      }
      throw err
    }

    await repo.saveStore(store)
    return {
      ok: true,
      message,
      extra,
      state: buildGovernanceStateFromStore(store, repo, sourceEnv),
    }
  })
}
