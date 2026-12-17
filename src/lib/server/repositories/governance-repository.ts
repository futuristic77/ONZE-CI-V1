import type {
  AdminAuditEntry,
  AdminMatchItem,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AliasHistoryEntry,
  AnomalyProposalItem,
  CanonicalClubItem,
  ClubAliasItem,
  ClubModificationEntry,
  GovernanceStorageInfo,
} from '../../admin-types.ts'

export interface InternalGovernanceStore {
  version: number
  season: string
  clubs: CanonicalClubItem[]
  clubHistory: ClubModificationEntry[]
  aliases: ClubAliasItem[]
  aliasHistory: AliasHistoryEntry[]
  anomalies: AnomalyProposalItem[]
  matches: AdminMatchItem[]
  players: AdminPlayerGovernanceItem[]
  sources: AdminSourceHealthItem[]
  auditLogs: AdminAuditEntry[]
  lastDryRunSummary: Record<string, unknown> | null
}

export interface ApprovedAliasPayload {
  season: string
  count: number
  aliases: Array<{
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
  }>
}

export class GovernanceRepositoryError extends Error {
  statusCode: number
  details?: Record<string, unknown>

  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message)
    this.statusCode = statusCode
    this.details = details
  }
}

/**
 * Common asynchronous repository contract decoupling the ONZE CI admin domain logic and UI
 * from the underlying storage adapter (Local development JSON store vs future Supabase STAGING).
 */
export interface GovernanceRepository {
  getStorageInfo(): GovernanceStorageInfo
  loadStore(): Promise<InternalGovernanceStore>
  saveStore(store: InternalGovernanceStore): Promise<void>
  appendAuditEntry(entry: AdminAuditEntry): Promise<void>
  getAuditLogs(): Promise<readonly AdminAuditEntry[]>
  getApprovedAliasesPayload(): Promise<ApprovedAliasPayload>
  withTransaction<T>(fn: () => Promise<T> | T): Promise<T>
}
