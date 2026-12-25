export type AliasValidationStatus = 'proposed' | 'approved' | 'rejected' | 'deactivated'

export type AnomalyCategory =
  | 'unknown_club'
  | 'unknown_player'
  | 'probable_alias'
  | 'potential_duplicate'
  | 'divergent_score'
  | 'divergent_date'
  | 'inconsistent_standing'
  | 'unreliable_match_status'
  | 'contradictory_player_stat'
  | 'stale_season_data'
  | 'source_inaccessible'
  | 'html_structure_changed'
  | 'missing_data'

export type AnomalyProposalStatus = 'pending_review' | 'accepted' | 'rejected' | 'dismissed'

export type MatchArbitrationAction = 'accept_source' | 'reject_proposal' | 'keep_pending' | 'correct_score'

export type MatchValidationState = 'validated' | 'pending' | 'divergent' | 'rejected'

export type PublicationWorkflowStatus =
  | 'to_verify'
  | 'pending'
  | 'validated'
  | 'ready_to_publish'
  | 'published'
  | 'rejected'
  | 'needs_correction'

export type MediaAssetType =
  | 'club_logo'
  | 'player_photo'
  | 'stadium_photo'
  | 'club_cover'
  | 'competition_visual'
  | 'editorial_image'

export interface MediaCropHint {
  x: number
  y: number
  zoom: number
}

export interface AdminMediaAssetItem {
  id: string
  entityType: 'club' | 'player' | 'stadium' | 'competition' | 'editorial'
  entityId: string
  entityLabel: string
  assetType: MediaAssetType
  filename: string
  mimeType: string
  sizeBytes: number
  storagePath: string
  bucketName: string
  url: string
  version: number
  visibility: 'draft' | 'public'
  publicationStatus: PublicationWorkflowStatus
  cropHint: MediaCropHint | null
  altText: string
  credit: string
  sha256: string
  uploadedBy: string
  uploadedAt: string
  replacesAssetId: string | null
  archived: boolean
}

export interface AdminStandingItem {
  id: string
  dedupeKey?: string
  season: string
  clubSlug: string
  clubName: string
  rank: number
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDiff?: number
  points: number
  source: string
  validationStatus: MatchValidationState
  publicationStatus: PublicationWorkflowStatus
  seasonVerified?: boolean
  hasDiscrepancy?: boolean
  discrepancySummary?: string | null
  updatedAt: string
}

export interface PublishedFreshnessMeta {
  lastCollectedAt: string | null
  lastVerifiedAt: string | null
  publishedAt: string
  season: string
  activeSources: string[]
  liveMatchEnabled: false
  autoPublishEnabled: false
}

export interface AdminStatEntryItem {
  id: string
  season: string
  category: 'scorer' | 'assist' | 'decisive' | 'rating' | 'match_stat' | 'team_stat'
  entityType: 'player' | 'club' | 'match'
  entityId: string
  entityName: string
  clubSlug: string
  metricLabel: string
  metricValue: number
  verified: boolean
  source: string
  note: string
  provenanceLabel?: string | null
  unavailableReason?: string | null
  publicationStatus: PublicationWorkflowStatus
  updatedAt: string
}

export interface SourceRegistryItem {
  id: string
  name: string
  referenceUrl: string
  collectionType: 'html_scraper' | 'manual_reference' | 'api_control' | 'club_site'
  authorizationStatus: 'authorized_robots' | 'pending_authorization' | 'blocked_fail_closed' | 'excluded'
  autoCollectEnabled: boolean
  robotsAllowed: boolean
  accessibleCategories: string[]
  authorityWeight: number
  lastCollectedAt: string | null
  lastSuccessAt: string | null
  freshnessStatus: 'fresh' | 'aging' | 'stale' | 'unknown'
  recordsCount: number
  errorsCount: number
  lastDurationMs: number | null
  lastHttpStatus: number | null
  changeHistory: Array<{ at: string; summary: string }>
  note: string
}

export interface PublicationBatchItem {
  id: string
  version: number
  publishedAt: string
  actorId: string
  actorEmail: string | null
  targetEnvironment: 'local_sandbox' | 'staging' | 'production_dry_run'
  status: 'simulated' | 'published' | 'partial' | 'blocked'
  entityCounts: Record<string, number>
  publishedIds: string[]
  pendingIds: string[]
  failedItems: Array<{ id: string; reason: string }>
  cacheTagsInvalidated: string[]
  summary: string
  rollbackRefId: string | null
}

export interface AdminSettingsConfig {
  season: string
  liveMatchEnabled: false
  autoPublishEnabled: false
  gsaCollectorEnabled: boolean
  sofascoreAutoCollectEnabled: false
  sofascoreAuthorizationRef: string | null
  defaultCacheTtlSeconds: number
  maxUploadBytes: number
  svgSanitizationStrict: true
  defaultBucketName: string
}

export interface CanonicalClubItem {
  canonicalSlug: string
  officialName: string
  shortName: string
  city: string
  stadium: string
  isActive: boolean
  primaryColor?: string | null
  secondaryColor?: string | null
  logoUrl?: string | null
  logoVersion?: number
  coverUrl?: string | null
  description?: string | null
  publicationStatus?: PublicationWorkflowStatus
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
  publicationStatus?: PublicationWorkflowStatus
  statsJson?: Record<string, unknown> | null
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
  dateOfBirth?: string | null
  age?: number | null
  portraitUrl?: string | null
  profileUrl?: string | null
  source: string
  sourceUrl: string
  statsSource?: string | null
  clubOwnershipVerified: boolean
  seasonVerified: boolean
  detectedSeason?: string | null
  seasonStatus?: 'verified' | 'inferred' | 'unknown' | 'conflicting'
  validationStatus: MatchValidationState
  quarantineReason: string | null
  publishEligible?: boolean
  blockingReasons?: string[]
  publicationStatus?: PublicationWorkflowStatus
  photoVersion?: number
  photoCrop?: MediaCropHint | null
  biography?: string | null
  height?: string | null
  weight?: string | null
  preferredFoot?: string | null
  completeness?: {
    score: number
    tier: 'complete' | 'partial' | 'minimal'
    missingFields: string[]
  }
  duplicateCandidates?: Array<{
    playerId: string
    fullName: string
    clubSlug: string
    clubName: string
    source: string
    confidence: number
    matchKind: 'exact' | 'token_reordered' | 'subset_tokens' | 'partial'
  }>
  crossSourceCorroboration?: Array<{
    playerId: string
    source: string
    fullName: string
    clubSlug: string
    validationStatus: MatchValidationState
    goals: number | null
    url: string
  }>
  duplicateResolution?: 'homonym_confirmed' | 'transfer_recorded' | 'quarantined_duplicate' | null
  clubTransferHistory?: Array<{
    fromClubSlug: string
    fromClubName: string
    toClubSlug: string
    toClubName: string
    season: string
    recordedAt: string
    note: string
  }>
  priorDecisions?: Array<{
    decisionId: string
    actionType: string
    decidedBy: string
    decidedAt: string
    justification: string
    summary: string
  }>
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
  sourceRegistry?: SourceRegistryItem[]
  standings?: AdminStandingItem[]
  statsEntries?: AdminStatEntryItem[]
  mediaAssets?: AdminMediaAssetItem[]
  publications?: PublicationBatchItem[]
  settings?: AdminSettingsConfig
  cacheVersion?: number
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
