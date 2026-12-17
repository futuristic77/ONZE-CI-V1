export type AliasValidationStatus = 'proposed' | 'approved' | 'rejected' | 'deactivated'

export type AnomalyCategory =
  | 'unknown_club'
  | 'unknown_player'
  | 'probable_alias'
  | 'potential_duplicate'
  | 'divergent_score'
  | 'inconsistent_standing'
  | 'unreliable_match_status'
  | 'stale_season_data'
  | 'source_inaccessible'

export type AnomalyProposalStatus = 'pending_review' | 'accepted' | 'rejected' | 'dismissed'

export type MatchArbitrationAction = 'accept_source' | 'reject_proposal' | 'keep_pending' | 'correct_score'

export type MatchValidationState = 'validated' | 'pending' | 'divergent' | 'rejected'

export interface CanonicalClubItem {
  canonicalSlug: string
  officialName: string
  shortName: string
  city: string
  stadium: string
  isActive: boolean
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
  sources: MatchSourceObservation[]
  versionHistory: MatchVersionEntry[]
  priorDecisions: PriorEditorialDecision[]
}

export interface AdminPlayerGovernanceItem {
  id: string
  season: string
  dedupeKey: string
  fullName: string
  clubSlug: string
  clubName: string
  positionLabel: string
  source: string
  sourceUrl: string
  clubOwnershipVerified: boolean
  seasonVerified: boolean
  validationStatus: MatchValidationState
  quarantineReason: string | null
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
  environment: 'local_sandbox'
}

export interface AdminGovernanceState {
  environmentMode: 'local_sandbox_non_destructive'
  season: string
  stagingWritesDisabled: true
  productionWritesDisabled: true
  clubs: CanonicalClubItem[]
  aliases: ClubAliasItem[]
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
