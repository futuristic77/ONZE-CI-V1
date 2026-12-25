import type {
  AdminAuditEntry,
  AdminMatchItem,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AdminStandingItem,
  AnomalyProposalItem,
  CadencePolicySummary,
  CanonicalClubItem,
  ClubAliasItem,
  FreshnessSummaryItem,
  IngestRunSummaryItem,
  MatchArbitrationAction,
  SourceFailureAlertItem,
} from '../../admin-types.ts'
import type { AdminActor } from '../admin-auth.ts'

export type StorageMode = 'sandbox' | 'staging'

export class GovernanceError extends Error {
  statusCode: number
  details?: Record<string, unknown>

  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message)
    this.statusCode = statusCode
    this.details = details
  }
}

export interface GovernanceStore {
  version: number
  season: string
  clubs: CanonicalClubItem[]
  aliases: ClubAliasItem[]
  anomalies: AnomalyProposalItem[]
  matches: AdminMatchItem[]
  players: AdminPlayerGovernanceItem[]
  standings?: AdminStandingItem[]
  sources: AdminSourceHealthItem[]
  recentRuns?: IngestRunSummaryItem[]
  auditLogs: AdminAuditEntry[]
  lastDryRunSummary: Record<string, unknown> | null
  supervisionTelemetry?: {
    collectedRecordsCount: number
    normalizedRecordsCount: number
    unverifiedSeasonCount: number
    openDiscrepanciesCount: number
    freshnessSummary?: FreshnessSummaryItem
    cadencePolicies?: CadencePolicySummary[]
    sourceAlerts?: SourceFailureAlertItem[]
    standingLifecycle?: {
      total: number
      validated: number
      pending: number
      divergent: number
      rejected: number
      verifiedSeason: number
      inferredSeason: number
      unknownSeason: number
      conflictingSeason: number
    }
  }
}

export interface ApprovedAliasRow {
  id: string
  canonical_slug: string
  official_name: string
  short_name: string
  raw_alias: string
  normalized_alias: string
  provenance: string
  validation_status: 'approved'
  decided_by: string | null
  decided_at: string | null
  source_sample: string | null
}

export type AliasHistoryAction =
  | 'proposed'
  | 'approved'
  | 'edited'
  | 'reassigned'
  | 'deactivated'
  | 'rejected'
  | 'deleted'

export interface AliasHistoryWrite {
  aliasId: string | null
  action: AliasHistoryAction
  canonicalSlug: string
  normalizedAlias: string
  previousState: Record<string, unknown> | null
  newState: Record<string, unknown> | null
  actor: AdminActor
  reason: string
}

export interface EditorialDecisionWrite {
  decisionId: string
  season: string
  entityType: 'match' | 'standing' | 'player' | 'club'
  dedupeKey: string
  targetSources: string[]
  actionType: MatchArbitrationAction
  expectedRawValues: Record<string, unknown>
  retainedValues: Record<string, unknown>
  setValidated: boolean
  justification: string
  evidenceUrls: string[]
  provenanceNotes: Record<string, unknown>
  supersedesDecisionId?: string | null
  decidedBy: string
  decidedAt: string
}

export interface AuditWriteEntry {
  action: string
  targetType: string
  targetId: string
  beforeState: Record<string, unknown> | null
  afterState: Record<string, unknown> | null
  justification: string
}

export interface GovernanceRepository {
  readonly mode: StorageMode
  readonly environment: 'local_sandbox' | 'staging'
  readonly environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
  readonly stagingWritesDisabled: boolean

  loadStore(): Promise<GovernanceStore>
  loadApprovedAliases(): Promise<{ season: string; aliases: ApprovedAliasRow[] }>

  insertAlias(alias: ClubAliasItem, history: AliasHistoryWrite, actor: AdminActor, audit: AuditWriteEntry): Promise<ClubAliasItem>
  updateAlias(
    alias: ClubAliasItem,
    history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
    relatedAnomaliesToAccept?: AnomalyProposalItem[],
  ): Promise<ClubAliasItem>
  deleteDraftAlias(aliasId: string, history: AliasHistoryWrite, actor: AdminActor, audit: AuditWriteEntry): Promise<void>
  updateClubIdentity(club: CanonicalClubItem, actor: AdminActor, audit: AuditWriteEntry): Promise<CanonicalClubItem>

  upsertAnomalies(anomalies: AnomalyProposalItem[], actor: AdminActor, audit: AuditWriteEntry): Promise<void>
  updateAnomalyReview(
    anomaly: AnomalyProposalItem,
    actor: AdminActor,
    audit: AuditWriteEntry,
    approvedAlias?: { alias: ClubAliasItem; history: AliasHistoryWrite },
  ): Promise<void>

  recordMatchArbitration(
    match: AdminMatchItem,
    decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void>

  recordEditorialDecision?(
    decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void>

  recordDryRunSummary(summary: Record<string, unknown>, actor: AdminActor, audit: AuditWriteEntry): Promise<void>
}
