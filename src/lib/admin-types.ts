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
  seasonVerified?: boolean
  seasonStatus?: 'verified' | 'inferred' | 'unknown' | 'conflicting'
  quarantineReason?: string | null
  publishEligible?: boolean
  blockingReasons?: string[]
  authorityRecommendation?: {
    recommendedSource: string
    primarySource: string
    secondarySource: string
    primaryWeight: number
    secondaryWeight: number
    rule: string
    noteFr: string
  } | null
  sources: MatchSourceObservation[]
  versionHistory: MatchVersionEntry[]
  priorDecisions: PriorEditorialDecision[]
}

export interface AdminPlayerGovernanceItem {
  id: string
  slug?: string
  season: string
  dedupeKey: string
  fullName: string
  shirtNumber?: number | null
  clubSlug: string
  clubName: string
  positionCode?: string | null
  positionLabel: string
  nationality?: string | null
  portraitUrl?: string | null
  source: string
  sourceUrl: string
  clubOwnershipVerified: boolean
  seasonVerified: boolean
  detectedSeason?: string | null
  seasonStatus?: 'verified' | 'inferred' | 'unknown' | 'conflicting'
  validationStatus: MatchValidationState
  quarantineReason: string | null
  publishEligible?: boolean
  blockingReasons?: string[]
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
  evaluation?: {
    status: 'unavailable' | 'calculated' | 'manual_validated'
    overall?: number | null
    attributes?: Record<string, number | null> | null
    method?: string
    updatedBy?: string | null
    updatedAt?: string | null
    justification?: string | null
    history?: Array<{
      season: string
      recordedAt: string
      overall: number | null
      status: 'unavailable' | 'calculated' | 'manual_validated'
      method: string
      actor: string
      note?: string
    }>
  } | null
}

export interface SourceFailureAlertItem {
  source: string
  scope: string
  consecutiveFailures: number
  lastError: string | null
  lastSuccessAt: string | null
  lastRunAt: string | null
  alertLevel: string
  messageFr: string
}

export interface CadencePolicySummary {
  scope: string
  labelFr: string
  enabled: boolean
  mode: string
  normalIntervalSeconds: number | null
  matchdayIntervalSeconds: number | null
  staleAfterSeconds: number
  supportsLiveFeed: boolean
  noteFr: string
}

export interface FreshnessSummaryItem {
  sourcesByFreshness: Record<string, number>
  sourcesTotal: number
  matchdayWindowActive: boolean
}

export interface IngestRunSummaryItem {
  id: string
  source: string
  season: string
  providerMode: string
  status: string
  startedAt: string
  finishedAt: string | null
  rawSnapshotsCount: number
  stagedRecordsCount: number
  discrepanciesCount: number
  errorsCount: number
  collectedRecordsCount?: number
  normalizedRecordsCount?: number
  anomaliesCount?: number
  unverifiedSeasonCount?: number
  seasonSummary?: Record<string, number>
  sourceOutcomes?: Record<string, Record<string, unknown>>
  freshnessSummary?: FreshnessSummaryItem
  cadenceSummary?: Record<string, unknown>
  alerts?: SourceFailureAlertItem[]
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
  observationsCount?: number
  collectedCount?: number
  normalizedCount?: number
  unverifiedSeasonCount?: number
  seasonGovernanceStatus?: string | null
  errorsCount?: number
  discrepanciesCount?: number
  lastDurationMs?: number | null
  lastRunStatus?: string | null
  lastSnapshotUrl?: string | null
  lastErrorAt?: string | null
  lastErrorMessage?: string | null
  retryCount?: number
  freshnessStatus?: 'fresh' | 'aging' | 'stale' | 'unknown'
  consecutiveFailures?: number
  lastSuccessAt?: string | null
  authorityWeight?: number
  sourcePublishedAt?: string | null
  staleAfterSeconds?: number | null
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
  environment: 'local_sandbox' | 'staging'
}

export interface BlockingReasonSummary {
  code: string
  label: string
  count: number
  entityTypes: Array<'match' | 'player' | 'standing' | 'club' | 'alias' | 'anomaly'>
  unlockCondition?: string
}

export interface LifecycleSummary {
  collected: number
  normalized: number
  verifiedSeason: number
  inferredSeason: number
  unknownSeason: number
  conflictingSeason: number
  pending: number
  divergent: number
  rejected: number
  validated: number
  arbitrated: number
  publishEligible: number
  blocked: number
  blockingReasons: BlockingReasonSummary[]
}

export interface AdminGovernanceState {
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
  season: string
  stagingWritesDisabled: boolean
  productionWritesDisabled: true
  clubs: CanonicalClubItem[]
  aliases: ClubAliasItem[]
  anomalies: AnomalyProposalItem[]
  matches: AdminMatchItem[]
  players: AdminPlayerGovernanceItem[]
  sources: AdminSourceHealthItem[]
  recentRuns?: IngestRunSummaryItem[]
  auditLogs: AdminAuditEntry[]
  lastDryRunSummary: Record<string, unknown> | null
  lifecycle?: LifecycleSummary
  cadencePolicies?: CadencePolicySummary[]
  freshnessSummary?: FreshnessSummaryItem
  sourceAlerts?: SourceFailureAlertItem[]
  summary: {
    canonicalClubsCount: number
    approvedAliasesCount: number
    proposedAliasesCount: number
    openAnomaliesCount: number
    pendingOrDivergentMatchesCount: number
    quarantinedPlayersCount: number
    blockedSourcesCount: number
    auditEntriesCount: number
    collectedRecordsCount?: number
    normalizedRecordsCount?: number
    unverifiedSeasonCount?: number
    openDiscrepanciesCount?: number
    pendingArbitrationCount?: number
  }
}
