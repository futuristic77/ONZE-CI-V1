import type {
  AdminAuditEntry,
  AliasHistoryEntry,
  AnomalyProposalItem,
  CanonicalClubItem,
  ClubAliasItem,
  ClubModificationEntry,
  GovernanceStorageInfo,
  MatchArbitrationAction,
  PriorEditorialDecision,
} from '../../admin-types.ts'
import {
  GovernanceRepositoryError,
  type ApprovedAliasPayload,
  type GovernanceRepository,
  type InternalGovernanceStore,
} from './governance-repository.ts'

/**
 * SQL table row contracts matching
 * `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql` (Phases 3.17 -> 3.21).
 */
export interface AdminClubIdentityRow {
  canonical_slug: string
  official_name: string
  short_name: string
  city: string | null
  stadium: string | null
  is_active: boolean
  metadata?: Record<string, unknown>
  created_at: string
  updated_at: string
  updated_by: string
}

export interface AdminClubAliasRow {
  id: string
  canonical_slug: string
  raw_alias: string
  normalized_alias: string
  provenance: string
  source_sample: string | null
  validation_status: 'proposed' | 'approved' | 'rejected' | 'deactivated'
  confidence: number | null
  decided_by: string | null
  decided_at: string | null
  deactivated_at: string | null
  deactivation_reason: string | null
  created_at: string
  updated_at: string
}

export interface AdminClubAliasHistoryRow {
  id: string
  alias_id: string | null
  action: 'proposed' | 'approved' | 'edited' | 'reassigned' | 'deactivated' | 'rejected' | 'deleted'
  canonical_slug: string
  normalized_alias: string
  previous_state: Record<string, unknown> | null
  new_state: Record<string, unknown> | null
  actor_id: string
  actor_email: string | null
  reason: string
  created_at: string
}

export interface AdminAnomalyProposalRow {
  id: string
  proposal_code: string | null
  season: string
  entity_type: AnomalyProposalItem['entityType']
  anomaly_type: AnomalyProposalItem['anomalyType']
  dedupe_key: string | null
  source: string
  title: string
  description: string
  confidence: number
  evidence: Array<Record<string, unknown>>
  suggested_action: Record<string, unknown>
  proposal_status: AnomalyProposalItem['proposalStatus']
  editorial_validated: false
  reviewed_by: string | null
  reviewed_at: string | null
  review_reason: string | null
  detected_at: string
}

export interface AdminEditorialDecisionRow {
  id: string
  decision_id: string
  season: string
  entity_type: 'match' | 'standing'
  dedupe_key: string
  target_sources: string[]
  action_type: MatchArbitrationAction
  match_version: number
  expected_raw_values: Record<string, unknown>
  retained_values: Record<string, unknown>
  set_validated: boolean
  justification: string
  evidence_urls: string[]
  provenance_notes: Record<string, unknown>
  is_active: boolean
  supersedes_decision_id: string | null
  decided_by: string
  decided_at: string
}

export interface AdminAuditLogRow {
  id: string
  actor_id: string
  actor_email: string | null
  actor_role: string
  action: string
  target_type: string
  target_id: string
  before_state: Record<string, unknown> | null
  after_state: Record<string, unknown> | null
  justification: string
  outcome: 'success' | 'blocked'
  environment: 'local_sandbox' | 'staging'
  created_at: string
}

export interface AdminClubHistoryViewRow {
  id: string
  canonical_slug: string
  action: 'created' | 'updated' | 'deactivated' | 'reactivated'
  before_state: Partial<CanonicalClubItem> | null
  after_state: Partial<CanonicalClubItem>
  actor: string
  justification: string
  created_at: string
}

export interface ApprovedAliasRpcRow {
  id: string
  normalized_alias: string
  raw_alias: string
  canonical_slug: string
  official_name: string
  short_name: string
  provenance: string
  validation_status: 'approved'
  decided_by: string | null
  decided_at: string | null
  source_sample: string | null
}

/**
 * Schema & security contract matching `supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql`.
 */
export const SUPABASE_GOVERNANCE_CONTRACT = {
  migrationProposalFile: 'supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql',
  preAuditFile: 'supabase/proposals/20261217000000_admin_governance_pre_audit.sql',
  tables: {
    clubs: 'public.admin_club_identities',
    aliases: 'public.admin_club_aliases',
    aliasHistory: 'public.admin_club_alias_history',
    anomalies: 'public.admin_anomaly_proposals',
    editorialDecisions: 'public.admin_editorial_decisions',
    auditLogs: 'public.admin_audit_logs',
  },
  views: {
    clubHistory: 'public.admin_club_history_view',
  },
  rpcFunctions: {
    isAdmin: 'public.is_onze_admin()',
    isViewer: 'public.is_onze_viewer()',
    approvedAliasesForCollector: 'public.get_approved_club_aliases()',
    recordAuditLog: 'public.admin_record_audit_log(...)',
    upsertClubWithAudit: 'public.admin_upsert_club_with_audit(...)',
    applyAliasDecision: 'public.admin_apply_alias_decision(...)',
    arbitrateMatchWithVersion: 'public.admin_arbitrate_match_with_version(...)',
    reviewAnomalyWithAudit: 'public.admin_review_anomaly_with_audit(...)',
  },
  supportedMatchArbitrationActions: [
    'accept_source',
    'reject_source',
    'reject_proposal',
    'keep_pending',
    'correct_score',
  ] as readonly MatchArbitrationAction[],
  supportedAuditOutcomes: ['success', 'blocked'] as const,
  requiredConstraints: [
    'uq_admin_club_aliases_active_normalized',
    'chk_alias_decision_traceable',
    'chk_anomaly_editorial_separation',
    'chk_anomaly_review_traceable',
    'admin_editorial_decisions_action_type_check',
    'uq_admin_editorial_decisions_version',
    'admin_audit_logs_outcome_check',
    'trg_admin_club_alias_history_immutable',
    'trg_admin_audit_logs_immutable',
  ],
  requiredSecurityChecks: [
    'RLS activée sur les 6 tables admin_*',
    'Privilèges public et anon révoqués sur toutes les tables, vues et RPC admin',
    'public.is_onze_admin() et public.is_onze_viewer() lisent uniquement auth.jwt()->app_metadata (jamais user_metadata)',
    'Mutations atomiques exécutées côté PostgreSQL via RPC accordées exclusivement à service_role',
    'public.get_approved_club_aliases() exécutable uniquement par service_role',
    'Triggers trg_admin_audit_logs_immutable et trg_admin_club_alias_history_immutable bloquent UPDATE et DELETE',
  ],
} as const

export function mapClubRowToItem(row: AdminClubIdentityRow): CanonicalClubItem {
  return {
    canonicalSlug: row.canonical_slug,
    officialName: row.official_name,
    shortName: row.short_name,
    city: row.city ?? 'Côte d’Ivoire',
    stadium: row.stadium ?? 'Stade à confirmer',
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }
}

export function mapAliasRowToItem(row: AdminClubAliasRow): ClubAliasItem {
  return {
    id: row.id,
    canonicalSlug: row.canonical_slug,
    rawAlias: row.raw_alias,
    normalizedAlias: row.normalized_alias,
    provenance: row.provenance,
    sourceSample: row.source_sample,
    validationStatus: row.validation_status,
    confidence: row.confidence !== null ? Number(row.confidence) : null,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    deactivatedAt: row.deactivated_at,
    deactivationReason: row.deactivation_reason,
    createdAt: row.created_at,
  }
}

export function mapAliasHistoryRowToEntry(row: AdminClubAliasHistoryRow): AliasHistoryEntry {
  return {
    id: row.id,
    aliasId: row.alias_id ?? '',
    action: row.action,
    canonicalSlug: row.canonical_slug,
    normalizedAlias: row.normalized_alias,
    previousState: row.previous_state as Partial<ClubAliasItem> | null,
    newState: row.new_state as Partial<ClubAliasItem> | null,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    reason: row.reason,
    createdAt: row.created_at,
  }
}

export function mapClubHistoryViewRowToEntry(row: AdminClubHistoryViewRow): ClubModificationEntry {
  return {
    id: row.id,
    canonicalSlug: row.canonical_slug,
    action: row.action,
    beforeState: row.before_state,
    afterState: row.after_state,
    actor: row.actor,
    justification: row.justification,
    createdAt: row.created_at,
  }
}

export function mapAnomalyRowToItem(row: AdminAnomalyProposalRow): AnomalyProposalItem {
  return {
    proposalId: row.proposal_code ?? row.id,
    season: row.season,
    entityType: row.entity_type,
    anomalyType: row.anomaly_type,
    dedupeKey: row.dedupe_key,
    source: row.source,
    title: row.title,
    description: row.description,
    confidence: Number(row.confidence),
    evidence: Array.isArray(row.evidence) ? row.evidence : [],
    suggestedAction: row.suggested_action ?? {},
    proposalStatus: row.proposal_status,
    editorialValidated: false,
    requiresHumanValidation: true,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewReason: row.review_reason,
    detectedAt: row.detected_at,
  }
}

export function mapEditorialDecisionRowToPriorDecision(row: AdminEditorialDecisionRow): PriorEditorialDecision {
  const retainedHome = row.retained_values?.homeScore
  const retainedAway = row.retained_values?.awayScore
  const retainedScore =
    typeof retainedHome === 'number' && typeof retainedAway === 'number'
      ? `${retainedHome}–${retainedAway}`
      : '—'
  const retainedStatus =
    typeof row.retained_values?.status === 'string' ? row.retained_values.status : 'unknown'
  return {
    decisionId: row.decision_id,
    actionType: row.action_type,
    retainedScore,
    retainedStatus,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
    justification: row.justification,
    evidenceUrls: Array.isArray(row.evidence_urls) ? row.evidence_urls : [],
    provenanceNotes: row.provenance_notes ?? undefined,
  }
}

export function mapAuditRowToEntry(row: AdminAuditLogRow): AdminAuditEntry {
  return {
    id: row.id,
    createdAt: row.created_at,
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    actorRole: row.actor_role,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    beforeState: row.before_state,
    afterState: row.after_state,
    justification: row.justification,
    outcome: row.outcome === 'blocked' ? 'blocked' : 'success',
    environment: row.environment === 'local_sandbox' ? 'local_sandbox' : 'staging',
  }
}

export function mapAuditEntryToRowPayload(
  entry: Omit<AdminAuditEntry, 'id' | 'createdAt'>,
): Omit<AdminAuditLogRow, 'id' | 'created_at'> {
  return {
    actor_id: entry.actorId,
    actor_email: entry.actorEmail,
    actor_role: entry.actorRole,
    action: entry.action,
    target_type: entry.targetType,
    target_id: entry.targetId,
    before_state: entry.beforeState,
    after_state: entry.afterState,
    justification: entry.justification,
    outcome: entry.outcome,
    environment: entry.environment,
  }
}

export function mapApprovedAliasRpcRowsToPayload(
  rows: readonly ApprovedAliasRpcRow[],
  season = '2026-2027',
): ApprovedAliasPayload {
  return {
    season,
    count: rows.length,
    aliases: rows.map((row) => ({
      id: row.id,
      canonical_slug: row.canonical_slug,
      official_name: row.official_name,
      short_name: row.short_name,
      raw_alias: row.raw_alias,
      normalized_alias: row.normalized_alias,
      provenance: row.provenance,
      validation_status: 'approved',
      decided_by: row.decided_by,
      decided_at: row.decided_at,
      source_sample: row.source_sample,
    })),
  }
}

export interface PostgresErrorShape {
  code?: string
  message?: string
  details?: string
  hint?: string
}

/**
 * Translates PostgreSQL / PostgREST error codes into actionable domain errors
 * without leaking internal schema details or secrets.
 */
export function mapPostgresErrorToRepositoryError(err: PostgresErrorShape): GovernanceRepositoryError {
  const code = (err.code ?? '').trim()
  const message = (err.message ?? '').trim()

  if (code === '23505') {
    return new GovernanceRepositoryError(
      409,
      'Conflit d’unicité SQL : cet enregistrement ou alias actif existe déjà.',
      { sqlState: code },
    )
  }
  if (code === '40001') {
    return new GovernanceRepositoryError(
      409,
      'Conflit de version concurrente PostgreSQL : la ressource a été modifiée par un autre administrateur.',
      { sqlState: code },
    )
  }
  if (code === '42501') {
    return new GovernanceRepositoryError(
      403,
      'Opération refusée par la politique de sécurité PostgreSQL (RLS ou invariant protégé).',
      { sqlState: code },
    )
  }
  if (code === '23503' || code === 'P0002') {
    return new GovernanceRepositoryError(
      404,
      'Référence SQL introuvable (club, alias ou proposition inexistant).',
      { sqlState: code },
    )
  }
  if (code === '23514' || code === '22P02' || code === 'P0001') {
    return new GovernanceRepositoryError(
      400,
      'Données rejetées par la validation PostgreSQL (contrainte métier ou format invalide).',
      { sqlState: code },
    )
  }
  if (code === '42P01' || code === 'PGRST205') {
    return new GovernanceRepositoryError(
      503,
      'Tables de gouvernance absentes sur Supabase STAGING : la migration additive n’est pas encore appliquée.',
      { sqlState: code },
    )
  }
  if (/append-only and immutable/i.test(message)) {
    return new GovernanceRepositoryError(
      403,
      'Journal d’audit immuable côté PostgreSQL : toute modification ou suppression est bloquée par trigger.',
      { sqlState: code || 'TRIGGER' },
    )
  }
  return new GovernanceRepositoryError(500, 'Erreur de persistance PostgreSQL STAGING.', {
    sqlState: code || 'UNKNOWN',
  })
}

export interface UpsertClubRpcArgs {
  mode: 'create' | 'update'
  canonicalSlug: string
  officialName: string
  shortName: string
  city: string
  stadium: string
  isActive: boolean
  normalizedOfficialName: string
  actorId: string
  actorEmail: string | null
  actorRole: string
  justification: string
}

export interface ApplyAliasDecisionRpcArgs {
  action: 'add' | 'update' | 'validate' | 'reject' | 'deactivate'
  aliasId: string | null
  canonicalSlug: string
  rawAlias: string
  normalizedAlias: string
  provenance: string
  sourceSample: string
  initialStatus: 'proposed' | 'approved'
  actorId: string
  actorEmail: string | null
  actorRole: string
  justification: string
}

export interface ArbitrateMatchRpcArgs {
  season: string
  dedupeKey: string
  actionType: MatchArbitrationAction
  expectedVersion: number | null
  targetSources: string[]
  expectedRawValues: Record<string, unknown>
  retainedValues: Record<string, unknown>
  setValidated: boolean
  justification: string
  evidenceUrls: string[]
  provenanceNotes: Record<string, unknown>
  actorId: string
  actorEmail: string | null
  actorRole: string
}

export interface ReviewAnomalyRpcArgs {
  proposalId: string
  decision: 'accept' | 'reject' | 'dismiss'
  justification: string
  actorId: string
  actorEmail: string | null
  actorRole: string
}

/**
 * Prepared Supabase adapter for future STAGING integration.
 * Holds NO secrets, executes NO network calls, and enforces server-only `service_role`
 * usage plus PostgreSQL-native transactions (never a client-side or JS mutex workaround).
 */
export class SupabaseGovernanceRepository implements GovernanceRepository {
  private readonly supabaseUrl: string
  private readonly hasServiceRoleKey: boolean
  private readonly schema: string

  constructor(sourceEnv: NodeJS.ProcessEnv = process.env) {
    this.supabaseUrl = (sourceEnv.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
    this.hasServiceRoleKey = Boolean((sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim())
    this.schema = 'public'
  }

  getStorageInfo(): GovernanceStorageInfo {
    return {
      adapter: 'SupabaseGovernanceRepository',
      environmentMode: 'supabase_staging',
      isPersistentAcrossRestarts: true,
      isServerlessSafe: true,
      locationDisplay: 'Supabase STAGING (non connecté — Phase 3.21 préparée)',
      limitationNotice:
        'Adaptateur Supabase STAGING préparé (contrats RPC, mappers SQL et gestion d’erreurs prêts), volontairement désactivé tant que la migration additive STAGING n’est pas activée.',
    }
  }

  assertServerContextReady(): { supabaseUrl: string; schema: string } {
    if (typeof window !== 'undefined') {
      throw new GovernanceRepositoryError(
        403,
        'Sécurité critique : SupabaseGovernanceRepository et service_role ne peuvent jamais s’exécuter dans le navigateur.',
      )
    }
    if (!this.supabaseUrl || !this.hasServiceRoleKey) {
      throw this.notActivatedError(
        'Identifiants serveur Supabase absents (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY non configurés en local).',
      )
    }
    return { supabaseUrl: this.supabaseUrl, schema: this.schema }
  }

  private notActivatedError(reason?: string): GovernanceRepositoryError {
    return new GovernanceRepositoryError(
      501,
      reason ??
        'SupabaseGovernanceRepository préparé pour le futur branchement STAGING : aucune connexion réseau ni migration SQL active sans validation explicite.',
      {
        contract: SUPABASE_GOVERNANCE_CONTRACT,
        activationChecklist: [
          'Appliquer supabase/proposals/20261217000000_admin_governance_autonome_proposed.sql sur STAGING après pré-audit',
          'Configurer SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY exclusivement côté serveur',
          'Brancher le client HTTP PostgREST/RPC serveur dans loadStore/getApprovedAliasesPayload et les RPC transactionnelles',
        ],
      },
    )
  }

  async loadStore(): Promise<InternalGovernanceStore> {
    throw this.notActivatedError()
  }

  async saveStore(_store: InternalGovernanceStore): Promise<void> {
    throw new GovernanceRepositoryError(
      501,
      'saveStore() global désactivé pour Supabase STAGING : les écritures distantes doivent passer par les RPC PostgreSQL atomiques (admin_upsert_club_with_audit, admin_apply_alias_decision, admin_arbitrate_match_with_version, admin_review_anomaly_with_audit).',
      { contract: SUPABASE_GOVERNANCE_CONTRACT },
    )
  }

  async appendAuditEntry(_entry: AdminAuditEntry): Promise<void> {
    throw this.notActivatedError()
  }

  async getAuditLogs(): Promise<readonly AdminAuditEntry[]> {
    throw this.notActivatedError()
  }

  async getApprovedAliasesPayload(): Promise<ApprovedAliasPayload> {
    throw this.notActivatedError()
  }

  /**
   * Remote PostgreSQL mutations execute inside atomic PL/pgSQL RPC functions (`BEGIN ... COMMIT` + `FOR UPDATE`),
   * NEVER via a simulated JavaScript mutex across serverless instances.
   */
  async withTransaction<T>(_fn: () => Promise<T> | T): Promise<T> {
    throw new GovernanceRepositoryError(
      501,
      'Transaction PostgreSQL distante non activée : en mode Supabase STAGING, l’atomicité doit être assurée côté SQL via les RPC dédiées (jamais simulée par un verrou JS).',
      { contract: SUPABASE_GOVERNANCE_CONTRACT },
    )
  }

  async rpcUpsertClub(_args: UpsertClubRpcArgs): Promise<{ club: CanonicalClubItem; aliasId?: string }> {
    throw this.notActivatedError()
  }

  async rpcApplyAliasDecision(_args: ApplyAliasDecisionRpcArgs): Promise<ClubAliasItem> {
    throw this.notActivatedError()
  }

  async rpcArbitrateMatch(
    _args: ArbitrateMatchRpcArgs,
  ): Promise<{ decisionId: string; version: number; decision: PriorEditorialDecision }> {
    throw this.notActivatedError()
  }

  async rpcReviewAnomaly(_args: ReviewAnomalyRpcArgs): Promise<AnomalyProposalItem> {
    throw this.notActivatedError()
  }

  async rpcRecordAuditLog(_entry: Omit<AdminAuditEntry, 'id' | 'createdAt'>): Promise<{ id: string }> {
    throw this.notActivatedError()
  }
}
