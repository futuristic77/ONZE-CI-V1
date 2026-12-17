export type AliasValidationStatus = 'proposed' | 'approved' | 'rejected' | 'deactivated'

export const ANOMALY_CATEGORIES = [
  'unknown_club',
  'unknown_player',
  'probable_alias',
  'potential_duplicate',
  'divergent_score',
  'inconsistent_standing',
  'unreliable_match_status',
  'stale_season_data',
  'source_inaccessible',
] as const

export type AnomalyCategory = (typeof ANOMALY_CATEGORIES)[number]

export type AnomalyProposalStatus = 'pending_review' | 'accepted' | 'rejected' | 'dismissed'

export type MatchArbitrationAction =
  | 'accept_source'
  | 'reject_source'
  | 'reject_proposal'
  | 'keep_pending'
  | 'correct_score'

export type MatchValidationState = 'validated' | 'pending' | 'divergent' | 'rejected'

export type AdminRole = 'admin' | 'viewer'

export type AdminAuthMode = 'supabase' | 'local_demo'

export interface CanonicalClubItem {
  canonicalSlug: string
  officialName: string
  shortName: string
  city: string
  stadium: string
  isActive: boolean
  createdAt?: string
  updatedAt?: string
  updatedBy?: string
}

export interface ClubModificationEntry {
  id: string
  canonicalSlug: string
  action: 'created' | 'updated' | 'deactivated' | 'reactivated'
  beforeState: Partial<CanonicalClubItem> | null
  afterState: Partial<CanonicalClubItem>
  actor: string
  justification: string
  createdAt: string
}

export interface ClubAliasItem {
  id: string
  canonicalSlug: string
  rawAlias: string
  normalizedAlias: string
  provenance: string
  sourceSample: string | null
  validationStatus: AliasValidationStatus
  confidence: number | null
  decidedBy: string | null
  decidedAt: string | null
  deactivatedAt: string | null
  deactivationReason: string | null
  createdAt: string
}

export interface AliasHistoryEntry {
  id: string
  aliasId: string
  action: 'proposed' | 'approved' | 'edited' | 'reassigned' | 'deactivated' | 'rejected' | 'deleted'
  canonicalSlug: string
  normalizedAlias: string
  previousState: Partial<ClubAliasItem> | null
  newState: Partial<ClubAliasItem> | null
  actorId: string
  actorEmail: string | null
  reason: string
  createdAt: string
}

export interface AnomalyProposalItem {
  proposalId: string
  season: string
  entityType: 'club' | 'player' | 'match' | 'standing' | 'source'
  anomalyType: AnomalyCategory
  dedupeKey: string | null
  source: string
  title: string
  description: string
  confidence: number
  evidence: Array<Record<string, unknown>>
  suggestedAction: Record<string, unknown>
  proposalStatus: AnomalyProposalStatus
  editorialValidated: false
  requiresHumanValidation: true
  reviewedBy: string | null
  reviewedAt: string | null
  reviewReason: string | null
  detectedAt: string
}

export interface MatchSourceObservation {
  source: string
  url: string
  snapshotHash: string
  collectedAt: string
  status: string
  homeScore: number | null
  awayScore: number | null
  venue: string | null
  rawLabels: { home: string; away: string }
  observationStatus?: 'active' | 'accepted' | 'rejected'
  rejectionReason?: string | null
}

export interface MatchVersionEntry {
  version: number
  updatedAt: string
  actor: string
  status: string
  homeScore: number | null
  awayScore: number | null
  validationStatus: MatchValidationState
  note: string
}

export interface PriorEditorialDecision {
  decisionId: string
  actionType: MatchArbitrationAction | 'editorial_seed'
  retainedScore: string
  retainedStatus: string
  decidedBy: string
  decidedAt: string
  justification: string
  evidenceUrls: string[]
  provenanceNotes?: Record<string, unknown>
}

export interface AdminMatchItem {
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
  validationStatus: MatchValidationState
  hasDiscrepancy: boolean
  discrepancySummary: string | null
  phase317Protected: boolean
  protectionNotice: string | null
  verificationRequested?: boolean
  verificationNote?: string | null
  sources: MatchSourceObservation[]
  versionHistory: MatchVersionEntry[]
  priorDecisions: PriorEditorialDecision[]
}

export type AdminPlayerEvaluationStatus = 'unavailable' | 'calculated' | 'manual_validated'

export interface AdminPlayerSeasonStatsRecord {
  appearances: number | null
  starts: number | null
  minutes: number | null
  goals: number | null
  assists: number | null
  yellowCards: number | null
  redCards: number | null
  saves?: number | null
  goalsConceded?: number | null
  cleanSheets?: number | null
  shotsOnTargetFaced?: number | null
}

export interface AdminPlayerEvaluationHistoryEntry {
  season: string
  recordedAt: string
  overall: number | null
  status: AdminPlayerEvaluationStatus
  method: string
  actor: string
  note?: string
}

export interface AdminPlayerEvaluationRecord {
  status: AdminPlayerEvaluationStatus
  overall: number | null
  attributeSet: 'outfield' | 'goalkeeper'
  attributes: Record<string, number | null>
  method: string
  updatedBy: string | null
  updatedAt: string | null
  justification: string | null
  history: AdminPlayerEvaluationHistoryEntry[]
}

export interface AdminPlayerGovernanceItem {
  id: string
  slug?: string
  season: string
  dedupeKey: string
  fullName: string
  clubSlug: string
  clubName: string
  positionCode?: string
  positionLabel: string
  shirtNumber?: number | null
  nationality?: string | null
  portraitUrl?: string | null
  source: string
  sourceUrl: string
  clubOwnershipVerified: boolean
  seasonVerified: boolean
  validationStatus: MatchValidationState
  quarantineReason: string | null
  seasonStats?: AdminPlayerSeasonStatsRecord | null
  evaluation?: AdminPlayerEvaluationRecord | null
}

export interface AdminSourceHealthItem {
  source: string
  label: string
  baseUrl: string
  mode: 'scraper' | 'api_control'
  healthStatus: 'healthy' | 'warning' | 'blocked'
  lastHttpStatus: number | null
  robotsAllowed: boolean
  lastCollectedAt: string
  note: string
}

export interface AdminAuditEntry {
  id: string
  createdAt: string
  actorId: string
  actorEmail: string | null
  actorRole: string
  action: string
  targetType: string
  targetId: string
  beforeState: Record<string, unknown> | null
  afterState: Record<string, unknown> | null
  justification: string
  outcome: 'success' | 'blocked'
  environment: 'local_sandbox' | 'staging'
}

export interface GovernanceStorageInfo {
  adapter: 'LocalGovernanceRepository' | 'SupabaseGovernanceRepository'
  environmentMode: 'local_dev_sandbox' | 'supabase_staging'
  isPersistentAcrossRestarts: boolean
  isServerlessSafe: boolean
  locationDisplay: string
  limitationNotice: string
}

export interface AdminGovernanceState {
  environmentMode: 'local_sandbox_non_destructive'
  authMode: AdminAuthMode
  season: string
  stagingWritesDisabled: true
  productionWritesDisabled: true
  storageInfo: GovernanceStorageInfo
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
  summary: {
    canonicalClubsCount: number
    approvedAliasesCount: number
    proposedAliasesCount: number
    openAnomaliesCount: number
    pendingOrDivergentMatchesCount: number
    quarantinedPlayersCount: number
    blockedSourcesCount: number
    auditEntriesCount: number
  }
}
