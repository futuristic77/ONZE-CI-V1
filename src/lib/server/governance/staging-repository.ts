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
  MatchValidationState,
  SourceFailureAlertItem,
} from '../../admin-types.ts'
import { resolveStrictStagingAuthConfig, type AdminActor } from '../admin-auth.ts'
import { redactSecrets } from '../python-scraper-bridge.ts'
import {
  GovernanceError,
  type AliasHistoryWrite,
  type ApprovedAliasRow,
  type AuditWriteEntry,
  type EditorialDecisionWrite,
  type GovernanceRepository,
  type GovernanceStore,
} from './repository.ts'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const MATCH_AUTHORITY_WEIGHTS: Record<string, number> = {
  '10namic': 0.9,
  gsa: 0.84,
  afad: 0.8,
  asec: 0.8,
  fifciv: 0.7,
  api_football: 0.65,
}

function parseAuthorityRecommendation(
  discs: Array<Record<string, unknown>>,
): AdminMatchItem['authorityRecommendation'] {
  const first = discs[0]
  if (!first) return null
  const primary = String(first.primary_source ?? '')
  const secondary = String(first.secondary_source ?? '')
  if (!primary || !secondary) return null

  let parsedAdvisory: Record<string, unknown> | null = null
  if (typeof first.resolution_notes === 'string' && first.resolution_notes.trim().startsWith('{')) {
    try {
      const rawObj = JSON.parse(first.resolution_notes) as Record<string, unknown>
      parsedAdvisory =
        rawObj.authority_advisory && typeof rawObj.authority_advisory === 'object'
          ? (rawObj.authority_advisory as Record<string, unknown>)
          : rawObj
    } catch {
      parsedAdvisory = null
    }
  }
  const primaryWeight =
    typeof parsedAdvisory?.primary_weight === 'number'
      ? parsedAdvisory.primary_weight
      : (MATCH_AUTHORITY_WEIGHTS[primary] ?? 0.6)
  const secondaryWeight =
    typeof parsedAdvisory?.secondary_weight === 'number'
      ? parsedAdvisory.secondary_weight
      : (MATCH_AUTHORITY_WEIGHTS[secondary] ?? 0.6)
  const recommendedSource =
    typeof parsedAdvisory?.recommended_source === 'string' && parsedAdvisory.recommended_source
      ? parsedAdvisory.recommended_source
      : primaryWeight >= secondaryWeight
        ? primary
        : secondary

  return {
    recommendedSource,
    primarySource: primary,
    secondarySource: secondary,
    primaryWeight,
    secondaryWeight,
    rule: 'authority_hierarchy_advisory_never_newest_wins',
    noteFr: `Priorité consultative : ${recommendedSource.toUpperCase()} (${Math.max(primaryWeight, secondaryWeight).toFixed(2)}) sur ${primary === recommendedSource ? secondary : primary} (${Math.min(primaryWeight, secondaryWeight).toFixed(2)}). Jamais « le plus récent gagne » — validation humaine obligatoire (1.00).`,
  }
}

function mapCadencePoliciesFromSummary(
  cadenceSummary: Record<string, unknown> | undefined,
): CadencePolicySummary[] | undefined {
  const rawPolicies = cadenceSummary?.policies
  if (!rawPolicies || typeof rawPolicies !== 'object' || Array.isArray(rawPolicies)) {
    return undefined
  }
  return Object.values(rawPolicies as Record<string, Record<string, unknown>>).map((p) => ({
    scope: String(p.scope ?? ''),
    labelFr: String(p.label_fr ?? p.scope ?? ''),
    enabled: Boolean(p.enabled),
    mode: String(p.mode ?? 'adaptive'),
    normalIntervalSeconds:
      typeof p.normal_interval_seconds === 'number' ? p.normal_interval_seconds : null,
    matchdayIntervalSeconds:
      typeof p.matchday_interval_seconds === 'number' ? p.matchday_interval_seconds : null,
    staleAfterSeconds: typeof p.stale_after_seconds === 'number' ? p.stale_after_seconds : 21600,
    supportsLiveFeed: Boolean(p.supports_live_feed),
    noteFr: String(p.note_fr ?? ''),
  }))
}

function mapAlertsList(raw: unknown): SourceFailureAlertItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((a) => ({
      source: String(a.source ?? ''),
      scope: String(a.scope ?? 'results'),
      consecutiveFailures: Number(a.consecutive_failures ?? 0),
      lastError: a.last_error ? String(a.last_error) : null,
      lastSuccessAt: a.last_success_at ? String(a.last_success_at) : null,
      lastRunAt: a.last_run_at ? String(a.last_run_at) : null,
      alertLevel: String(a.alert_level ?? 'warning'),
      messageFr: String(a.message_fr ?? ''),
    }))
}

const PROTECTED_MATCH_DEDUPE_KEYS = new Map<string, string>([
  [
    'match:2026-2027:j2:asec-mimosas-vs-stella-club',
    'Invariant Phase 3.16B / 3.17 verrouillé : J2 ASEC Mimosas – Stella Club (0–0, finished, validated) non modifiable.',
  ],
  [
    'match:2026-2027:j5:sol-fc-vs-es-agboville',
    'Invariant Phase 3.17 verrouillé : J5 SOL FC – ES Agboville (1–1, pending) maintenu en attente pendant le développement.',
  ],
])

const STAGING_SOURCE_CATALOG: Record<
  string,
  { label: string; baseUrl: string; mode: 'scraper' | 'api_control' }
> = {
  '10namic': {
    label: '10NAMIC · Hub Ligue 1',
    baseUrl: 'https://10namic.ci/competitions/ligue-1',
    mode: 'scraper',
  },
  gsa: {
    label: 'Global Sports Archive · LONACI Ligue 1',
    baseUrl: 'https://globalsportsarchive.com/en/soccer/competition/lonaci-ligue-1-2026-2027/81742',
    mode: 'scraper',
  },
  afad: {
    label: 'AFAD Plateau · Portail & Clubs',
    baseUrl: 'https://afad.ci/',
    mode: 'scraper',
  },
  asec: {
    label: 'ASEC Mimosas · Saison & Effectif',
    baseUrl: 'https://www.asec.ci/season/ranking',
    mode: 'scraper',
  },
  fifciv: {
    label: 'FIFCIV · Site fédéral',
    baseUrl: 'https://www.fifciv.com/',
    mode: 'scraper',
  },
  api_football: {
    label: 'API-Football · Contrôle secondaire',
    baseUrl: 'https://v3.football.api-sports.io',
    mode: 'api_control',
  },
}

function parseOptionalInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? Math.trunc(num) : null
}

function computeAgeFromIsoDate(dob: string | null): number | null {
  if (!dob) return null
  const match = dob.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!Number.isInteger(year) || year < 1965 || year > 2012) return null
  const now = new Date()
  let age = now.getUTCFullYear() - year
  const mDiff = now.getUTCMonth() + 1 - month
  if (mDiff < 0 || (mDiff === 0 && now.getUTCDate() < day)) age -= 1
  return age >= 14 && age <= 55 ? age : null
}

function extractPlayerSeasonStats(
  rawStats: unknown,
  overrideStats?: unknown,
): AdminPlayerGovernanceItem['seasonStats'] {
  const baseObj =
    rawStats && typeof rawStats === 'object' && !Array.isArray(rawStats)
      ? (rawStats as Record<string, unknown>)
      : {}
  const ovObj =
    overrideStats && typeof overrideStats === 'object' && !Array.isArray(overrideStats)
      ? (overrideStats as Record<string, unknown>)
      : {}
  const pickStat = (...vals: unknown[]) => {
    for (const v of vals) {
      const parsed = parseOptionalInt(v)
      if (parsed !== null) return parsed
    }
    return null
  }
  const parsed = {
    appearances: pickStat(ovObj.appearances, baseObj.appearances),
    starts: pickStat(ovObj.starts, baseObj.starts),
    minutes: pickStat(ovObj.minutes, baseObj.minutes),
    goals: pickStat(ovObj.goals, baseObj.goals),
    assists: pickStat(ovObj.assists, baseObj.assists),
    yellowCards: pickStat(ovObj.yellowCards, ovObj.yellow_cards, baseObj.yellow_cards, baseObj.yellowCards),
    redCards: pickStat(ovObj.redCards, ovObj.red_cards, baseObj.red_cards, baseObj.redCards),
    saves: pickStat(ovObj.saves, baseObj.saves),
    goalsConceded: pickStat(ovObj.goalsConceded, ovObj.goals_conceded, baseObj.goals_conceded, baseObj.goalsConceded),
    cleanSheets: pickStat(ovObj.cleanSheets, ovObj.clean_sheets, baseObj.clean_sheets, baseObj.cleanSheets),
    shotsOnTargetFaced: pickStat(
      ovObj.shotsOnTargetFaced,
      ovObj.shots_on_target_faced,
      baseObj.shots_on_target_faced,
      baseObj.shotsOnTargetFaced,
    ),
  }
  const hasAny = Object.values(parsed).some((v) => v !== null)
  return hasAny ? parsed : null
}

function isStandingRowMathConsistent(row: {
  played: number
  won: number
  drawn: number
  lost: number
  points: number
}): boolean {
  if (row.played < 0 || row.won < 0 || row.drawn < 0 || row.lost < 0 || row.points < 0) return false
  return row.won + row.drawn + row.lost === row.played && row.won * 3 + row.drawn === row.points
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function mapMatchValidationState(raw: unknown): MatchValidationState {
  if (raw === 'validated' || raw === 'pending' || raw === 'divergent' || raw === 'rejected') {
    return raw
  }
  if (raw === 'promoted') return 'validated'
  return 'pending'
}

function resolveRowSeasonStatus(
  row: Record<string, unknown>,
  expectedSeason: string,
): 'verified' | 'inferred' | 'unknown' | 'conflicting' {
  if (row.season_verified === true) {
    return 'verified'
  }
  const detected = row.detected_season ? String(row.detected_season) : null
  const quarantine = String(row.quarantine_reason ?? '').toLowerCase()
  if (
    (detected && detected !== expectedSeason) ||
    quarantine.includes('contradict') ||
    quarantine.includes('not requested')
  ) {
    return 'conflicting'
  }
  if (detected && detected === expectedSeason) {
    return 'inferred'
  }
  return 'unknown'
}

/**
 * Real PostgREST repository targeting strictly the isolated STAGING Supabase project.
 * - Reuses `resolveStrictStagingAuthConfig` (zero fallback to Production or sandbox).
 * - Uses only existing SQL tables/columns/RPCs from `20261214000000_ligue1_scraping_staging.sql`
 *   and `supabase/proposals/20261217000000_*` + `20261217000001_*`.
 * - Fails closed with explicit `GovernanceError` on missing config, RLS 401/403,
 *   unique/constraint conflicts (409/400), missing migration tables (404), or network failure.
 */
export class StagingSupabaseGovernanceRepository implements GovernanceRepository {
  readonly mode = 'staging' as const
  readonly environment = 'staging' as const
  readonly environmentMode = 'staging_supabase' as const
  readonly stagingWritesDisabled = false

  private readonly supabaseUrl: string
  private readonly serviceRoleKey: string
  private readonly sourceEnv: NodeJS.ProcessEnv
  private readonly fetchImpl: FetchLike
  private readonly season: string
  readonly useAtomicRpcs: boolean

  constructor(
    sourceEnv: NodeJS.ProcessEnv = process.env,
    options: {
      fetchImpl?: FetchLike
      allowLocalMockOrigin?: boolean
      season?: string
      useAtomicRpcs?: boolean
    } = {},
  ) {
    const cfg = resolveStrictStagingAuthConfig(sourceEnv, {
      allowLocalMockOrigin: options.allowLocalMockOrigin,
    })
    if (!cfg.ok || !cfg.supabaseUrl || !cfg.serviceRoleKey) {
      const code = cfg.productionViolation ? 403 : 503
      const msg = cfg.productionViolation
        ? cfg.errors[0] ?? 'Cible Production strictement refusée.'
        : `Persistance Supabase STAGING indisponible (${cfg.missing.length > 0 ? cfg.missing.join(', ') : cfg.errors.join(' ; ')}). Aucun fallback vers la sandbox ou la Production.`
      throw new GovernanceError(code, redactSecrets(msg, sourceEnv), {
        missing: cfg.missing,
        productionViolation: cfg.productionViolation,
        storageMode: 'staging',
      })
    }
    this.supabaseUrl = cfg.supabaseUrl
    this.serviceRoleKey = cfg.serviceRoleKey
    this.sourceEnv = sourceEnv
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init))
    this.season = options.season ?? '2026-2027'
    this.useAtomicRpcs =
      options.useAtomicRpcs ?? (sourceEnv.ONZE_ADMIN_USE_ATOMIC_RPCS ?? '').trim() === '1'
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: this.serviceRoleKey,
      Authorization: `Bearer ${this.serviceRoleKey}`,
      Accept: 'application/json',
      ...extra,
    }
  }

  private async requestJson<T>(
    resourcePath: string,
    init: RequestInit = {},
    contextLabel = resourcePath,
  ): Promise<T> {
    const url = `${this.supabaseUrl}/rest/v1/${resourcePath}`
    let res: Response
    try {
      res = await this.fetchImpl(url, {
        ...init,
        headers: this.headers(init.headers as Record<string, string> | undefined),
        signal: AbortSignal.timeout(10_000),
      })
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Erreur réseau'
      throw new GovernanceError(
        503,
        redactSecrets(`Échec réseau Supabase STAGING (${contextLabel}) : ${reason}. Aucun fallback vers la sandbox.`, this.sourceEnv),
        { storageMode: 'staging', context: contextLabel },
      )
    }

    if (!res.ok) {
      let bodyText = ''
      try {
        bodyText = (await res.text()).slice(0, 400)
      } catch {
        bodyText = ''
      }
      const clean = redactSecrets(bodyText, this.sourceEnv)
      if (res.status === 409) {
        throw new GovernanceError(
          409,
          `Conflit d'unicité PostgreSQL STAGING (${contextLabel}) : collision ou doublon détecté.`,
          { storageMode: 'staging', httpStatus: 409, detail: clean },
        )
      }
      if (res.status === 401 || res.status === 403) {
        throw new GovernanceError(
          res.status,
          `Accès refusé par RLS / permissions Supabase STAGING (${contextLabel}).`,
          { storageMode: 'staging', httpStatus: res.status },
        )
      }
      if (res.status === 404) {
        throw new GovernanceError(
          503,
          `Table ou RPC STAGING absente (${contextLabel}) — migration SQL non appliquée.`,
          { storageMode: 'staging', httpStatus: 404 },
        )
      }
      throw new GovernanceError(
        res.status >= 400 && res.status < 500 ? 400 : 503,
        `Erreur PostgREST STAGING (${contextLabel}, HTTP ${res.status}).`,
        { storageMode: 'staging', httpStatus: res.status, detail: clean },
      )
    }

    if (res.status === 204) {
      return undefined as T
    }
    const text = await res.text()
    if (!text.trim()) {
      return undefined as T
    }
    try {
      return JSON.parse(text) as T
    } catch {
      throw new GovernanceError(
        502,
        `Réponse JSON invalide de Supabase STAGING (${contextLabel}).`,
        { storageMode: 'staging' },
      )
    }
  }

  private async appendAuditRow(actor: AdminActor, audit: AuditWriteEntry): Promise<void> {
    await this.requestJson<unknown>(
      'admin_audit_logs',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          actor_id: actor.id,
          actor_email: actor.email,
          actor_role: actor.role,
          action: audit.action,
          target_type: audit.targetType,
          target_id: audit.targetId,
          before_state: audit.beforeState,
          after_state: audit.afterState,
          justification: audit.justification,
          environment: 'staging',
        }),
      },
      'admin_audit_logs:insert',
    )
  }

  private async appendAliasHistoryRow(history: AliasHistoryWrite): Promise<void> {
    await this.requestJson<unknown>(
      'admin_club_alias_history',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          alias_id: history.aliasId && isUuid(history.aliasId) ? history.aliasId : null,
          action: history.action,
          canonical_slug: history.canonicalSlug,
          normalized_alias: history.normalizedAlias,
          previous_state: history.previousState,
          new_state: history.newState,
          actor_id: history.actor.id,
          actor_email: history.actor.email,
          reason: history.reason,
        }),
      },
      'admin_club_alias_history:insert',
    )
  }

  private mapClubRow(row: Record<string, unknown>): CanonicalClubItem {
    return {
      canonicalSlug: String(row.canonical_slug),
      officialName: String(row.official_name),
      shortName: String(row.short_name),
      city: String(row.city ?? ''),
      stadium: String(row.stadium ?? ''),
      isActive: Boolean(row.is_active ?? true),
    }
  }

  private mapAliasRow(row: Record<string, unknown>): ClubAliasItem {
    const status = String(row.validation_status ?? 'proposed')
    const validStatus: ClubAliasItem['validationStatus'] =
      status === 'approved' || status === 'rejected' || status === 'deactivated' ? status : 'proposed'
    return {
      id: String(row.id),
      canonicalSlug: String(row.canonical_slug),
      rawAlias: String(row.raw_alias),
      normalizedAlias: String(row.normalized_alias),
      provenance: String(row.provenance ?? 'manual_admin'),
      sourceSample: row.source_sample ? String(row.source_sample) : null,
      validationStatus: validStatus,
      confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
      decidedBy: row.decided_by ? String(row.decided_by) : null,
      decidedAt: row.decided_at ? String(row.decided_at) : null,
      deactivatedAt: row.deactivated_at ? String(row.deactivated_at) : null,
      deactivationReason: row.deactivation_reason ? String(row.deactivation_reason) : null,
      createdAt: String(row.created_at ?? new Date().toISOString()),
    }
  }

  private mapAnomalyRow(row: Record<string, unknown>): AnomalyProposalItem {
    const st = String(row.proposal_status ?? 'pending_review')
    const proposalStatus: AnomalyProposalItem['proposalStatus'] =
      st === 'accepted' || st === 'rejected' || st === 'dismissed' ? st : 'pending_review'
    return {
      proposalId: String(row.id),
      season: String(row.season ?? this.season),
      entityType: row.entity_type as AnomalyProposalItem['entityType'],
      anomalyType: row.anomaly_type as AnomalyProposalItem['anomalyType'],
      dedupeKey: row.dedupe_key ? String(row.dedupe_key) : null,
      source: String(row.source ?? ''),
      title: String(row.title ?? ''),
      description: String(row.description ?? ''),
      confidence: Number(row.confidence ?? 0.5),
      evidence: Array.isArray(row.evidence) ? (row.evidence as Array<Record<string, unknown>>) : [],
      suggestedAction:
        row.suggested_action && typeof row.suggested_action === 'object'
          ? (row.suggested_action as Record<string, unknown>)
          : {},
      proposalStatus,
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
      reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
      reviewReason: row.review_reason ? String(row.review_reason) : null,
      detectedAt: String(row.detected_at ?? new Date().toISOString()),
    }
  }

  private mapAuditRow(row: Record<string, unknown>): AdminAuditEntry {
    return {
      id: String(row.id),
      createdAt: String(row.created_at ?? new Date().toISOString()),
      actorId: String(row.actor_id ?? ''),
      actorEmail: row.actor_email ? String(row.actor_email) : null,
      actorRole: String(row.actor_role ?? 'admin'),
      action: String(row.action ?? ''),
      targetType: String(row.target_type ?? ''),
      targetId: String(row.target_id ?? ''),
      beforeState:
        row.before_state && typeof row.before_state === 'object'
          ? (row.before_state as Record<string, unknown>)
          : null,
      afterState:
        row.after_state && typeof row.after_state === 'object'
          ? (row.after_state as Record<string, unknown>)
          : null,
      justification: String(row.justification ?? ''),
      environment: row.environment === 'local_sandbox' ? 'local_sandbox' : 'staging',
    }
  }

  async loadStore(): Promise<GovernanceStore> {
    const [
      clubRows,
      aliasRows,
      anomalyRows,
      decisionRows,
      auditRows,
      matchRows,
      playerRows,
      standingRows,
      discrepancyRows,
      errorRows,
      runRows,
      snapshotRows,
    ] = await Promise.all([
      this.requestJson<Array<Record<string, unknown>>>(
        'admin_club_identities?select=canonical_slug,official_name,short_name,city,stadium,is_active&order=official_name.asc',
        {},
        'admin_club_identities',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        'admin_club_aliases?select=id,canonical_slug,raw_alias,normalized_alias,provenance,source_sample,validation_status,confidence,decided_by,decided_at,deactivated_at,deactivation_reason,created_at&order=created_at.desc',
        {},
        'admin_club_aliases',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `admin_anomaly_proposals?select=id,season,entity_type,anomaly_type,dedupe_key,source,title,description,confidence,evidence,suggested_action,proposal_status,editorial_validated,reviewed_by,reviewed_at,review_reason,detected_at&season=eq.${encodeURIComponent(this.season)}&order=detected_at.desc`,
        {},
        'admin_anomaly_proposals',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `admin_editorial_decisions?select=decision_id,season,entity_type,dedupe_key,target_sources,action_type,retained_values,set_validated,justification,evidence_urls,provenance_notes,decided_by,decided_at,is_active&season=eq.${encodeURIComponent(this.season)}&order=decided_at.desc`,
        {},
        'admin_editorial_decisions',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        'admin_audit_logs?select=id,actor_id,actor_email,actor_role,action,target_type,target_id,before_state,after_state,justification,environment,created_at&order=created_at.desc&limit=200',
        {},
        'admin_audit_logs',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `ingest_staging_matches?select=id,source,url,collected_at,season,validation_status,dedupe_key,matchday,home_club_slug,home_club_name,away_club_slug,away_club_name,kickoff_time_label,status,home_score,away_score,venue,season_verified,detected_season,quarantine_reason&season=eq.${encodeURIComponent(this.season)}&is_current=eq.true`,
        {},
        'ingest_staging_matches',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `ingest_staging_players?select=id,source,url,collected_at,season,validation_status,dedupe_key,club_slug,club_name,club_ownership_verified,ownership_note,full_name,shirt_number,position_code,position_label,nationality,date_of_birth,portrait_url,profile_url,stats_json,season_verified,detected_season,quarantine_reason&season=eq.${encodeURIComponent(this.season)}&is_current=eq.true`,
        {},
        'ingest_staging_players',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `ingest_staging_standings?select=id,source,url,collected_at,season,dedupe_key,club_slug,club_name,rank,played,won,drawn,lost,goals_for,goals_against,goal_diff,points,validation_status,season_verified,detected_season,quarantine_reason&season=eq.${encodeURIComponent(this.season)}&is_current=eq.true`,
        {},
        'ingest_staging_standings',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        `ingest_discrepancies?select=dedupe_key,entity_type,field_name,primary_source,primary_value,secondary_source,secondary_value,resolution_status,resolution_notes&season=eq.${encodeURIComponent(this.season)}&resolution_status=eq.open`,
        {},
        'ingest_discrepancies',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        'ingest_error_logs?select=source,url,stage,error_type,error_message,occurred_at&order=occurred_at.desc&limit=50',
        {},
        'ingest_error_logs',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        'ingest_runs?select=id,source,season,provider_mode,status,started_at,finished_at,raw_snapshots_count,staged_records_count,discrepancies_count,errors_count,metadata&order=started_at.desc&limit=15',
        {},
        'ingest_runs',
      ),
      this.requestJson<Array<Record<string, unknown>>>(
        'ingest_raw_snapshots?select=id,source,url,season,http_status,collected_at&order=collected_at.desc&limit=50',
        {},
        'ingest_raw_snapshots',
      ),
    ])

    const clubs = (clubRows ?? []).map((r) => this.mapClubRow(r))
    const aliases = (aliasRows ?? []).map((r) => this.mapAliasRow(r))
    const anomalies = (anomalyRows ?? []).map((r) => this.mapAnomalyRow(r))
    const auditLogs = (auditRows ?? []).map((r) => this.mapAuditRow(r))

    // Group match observations by dedupe_key and attach open discrepancies & editorial decisions.
    const openDiscByKey = new Map<string, Array<Record<string, unknown>>>()
    for (const d of discrepancyRows ?? []) {
      const k = String(d.dedupe_key ?? '')
      if (!k) continue
      const list = openDiscByKey.get(k) ?? []
      list.push(d)
      openDiscByKey.set(k, list)
    }

    const decisionsByKey = new Map<string, Array<Record<string, unknown>>>()
    for (const dec of decisionRows ?? []) {
      const k = String(dec.dedupe_key ?? '')
      if (!k) continue
      const list = decisionsByKey.get(k) ?? []
      list.push(dec)
      decisionsByKey.set(k, list)
    }

    const groupedMatches = new Map<string, Array<Record<string, unknown>>>()
    for (const m of matchRows ?? []) {
      const k = String(m.dedupe_key ?? '')
      if (!k) continue
      const list = groupedMatches.get(k) ?? []
      list.push(m)
      groupedMatches.set(k, list)
    }

    const matches: AdminMatchItem[] = []
    for (const [dedupeKey, rows] of groupedMatches.entries()) {
      const primary = rows[0]
      const discs = openDiscByKey.get(dedupeKey) ?? []
      const decs = decisionsByKey.get(dedupeKey) ?? []
      const protectionNotice = PROTECTED_MATCH_DEDUPE_KEYS.get(dedupeKey) ?? null
      const activeDec = !protectionNotice ? decs.find((d) => d.is_active !== false) : undefined
      const activeRetained =
        activeDec?.retained_values && typeof activeDec.retained_values === 'object'
          ? (activeDec.retained_values as Record<string, unknown>)
          : null

      const rawHomeScore =
        primary.home_score === null || primary.home_score === undefined ? null : Number(primary.home_score)
      const rawAwayScore =
        primary.away_score === null || primary.away_score === undefined ? null : Number(primary.away_score)

      const effectiveStatus =
        activeRetained && typeof activeRetained.status === 'string' && activeRetained.status
          ? activeRetained.status
          : String(primary.status ?? 'unknown')
      const effectiveHomeScore =
        activeRetained && activeRetained.home_score !== undefined
          ? activeRetained.home_score === null
            ? null
            : Number(activeRetained.home_score)
          : rawHomeScore
      const effectiveAwayScore =
        activeRetained && activeRetained.away_score !== undefined
          ? activeRetained.away_score === null
            ? null
            : Number(activeRetained.away_score)
          : rawAwayScore
      const effectiveValidationStatus: MatchValidationState = activeDec
        ? Boolean(activeDec.set_validated)
          ? 'validated'
          : activeDec.action_type === 'reject_proposal'
            ? 'rejected'
            : 'pending'
        : mapMatchValidationState(primary.validation_status)
      const effectiveHasDiscrepancy =
        effectiveValidationStatus === 'validated' || effectiveValidationStatus === 'rejected'
          ? false
          : discs.length > 0

      const primarySeasonVerified =
        typeof primary.season_verified === 'boolean'
          ? primary.season_verified
          : effectiveValidationStatus === 'validated'
      const primarySeasonStatus = primarySeasonVerified
        ? 'verified'
        : resolveRowSeasonStatus(primary, String(primary.season ?? this.season))

      matches.push({
        id: String(primary.id ?? dedupeKey),
        season: String(primary.season ?? this.season),
        matchday: Number(primary.matchday ?? 0),
        dedupeKey,
        homeSlug: String(primary.home_club_slug ?? ''),
        homeName: String(primary.home_club_name ?? ''),
        awaySlug: String(primary.away_club_slug ?? ''),
        awayName: String(primary.away_club_name ?? ''),
        kickoffLabel: String(primary.kickoff_time_label ?? 'Horaire à confirmer'),
        venue: String(primary.venue ?? 'Stade non renseigné'),
        status: effectiveStatus,
        homeScore: effectiveHomeScore,
        awayScore: effectiveAwayScore,
        validationStatus: effectiveValidationStatus,
        hasDiscrepancy: effectiveHasDiscrepancy,
        discrepancySummary:
          effectiveHasDiscrepancy && discs.length > 0
            ? discs
                .map(
                  (d) =>
                    `${String(d.field_name)}: ${String(d.primary_source)}=${String(d.primary_value ?? '—')} vs ${String(d.secondary_source)}=${String(d.secondary_value ?? '—')}`,
                )
                .join(' · ')
            : null,
        phase317Protected: protectionNotice !== null,
        protectionNotice,
        seasonVerified: primarySeasonVerified,
        seasonStatus: primarySeasonStatus,
        quarantineReason: primary.quarantine_reason ? String(primary.quarantine_reason) : null,
        authorityRecommendation:
          effectiveHasDiscrepancy && discs.length > 0 ? parseAuthorityRecommendation(discs) : null,
        sources: rows.map((r) => ({
          source: String(r.source ?? ''),
          url: String(r.url ?? ''),
          snapshotHash: String(r.id ?? ''),
          collectedAt: String(r.collected_at ?? ''),
          status: String(r.status ?? 'unknown'),
          homeScore: r.home_score === null || r.home_score === undefined ? null : Number(r.home_score),
          awayScore: r.away_score === null || r.away_score === undefined ? null : Number(r.away_score),
          venue: r.venue ? String(r.venue) : null,
          rawLabels: {
            home: String(r.home_club_name ?? ''),
            away: String(r.away_club_name ?? ''),
          },
        })),
        versionHistory: decs.map((d, i) => {
          const retained = (d.retained_values && typeof d.retained_values === 'object'
            ? d.retained_values
            : {}) as Record<string, unknown>
          return {
            version: decs.length - i,
            updatedAt: String(d.decided_at ?? ''),
            actor: String(d.decided_by ?? ''),
            status: String(retained.status ?? primary.status ?? 'unknown'),
            homeScore:
              retained.home_score === null || retained.home_score === undefined
                ? null
                : Number(retained.home_score),
            awayScore:
              retained.away_score === null || retained.away_score === undefined
                ? null
                : Number(retained.away_score),
            validationStatus: Boolean(d.set_validated)
              ? 'validated'
              : d.action_type === 'reject_proposal'
                ? 'rejected'
                : 'pending',
            note: String(d.justification ?? ''),
          }
        }),
        priorDecisions: decs.map((d) => {
          const retained = (d.retained_values && typeof d.retained_values === 'object'
            ? d.retained_values
            : {}) as Record<string, unknown>
          const hs = retained.home_score
          const as = retained.away_score
          return {
            decisionId: String(d.decision_id ?? ''),
            actionType: String(d.action_type ?? 'keep_pending') as MatchArbitrationAction,
            retainedScore:
              hs !== null && hs !== undefined && as !== null && as !== undefined ? `${hs}–${as}` : '—',
            retainedStatus: String(retained.status ?? 'unknown'),
            decidedBy: String(d.decided_by ?? ''),
            decidedAt: String(d.decided_at ?? ''),
            justification: String(d.justification ?? ''),
            evidenceUrls: Array.isArray(d.evidence_urls) ? d.evidence_urls.map(String) : [],
            provenanceNotes:
              d.provenance_notes && typeof d.provenance_notes === 'object'
                ? (d.provenance_notes as Record<string, unknown>)
                : undefined,
          }
        }),
      })
    }

    matches.sort(
      (a, b) => a.matchday - b.matchday || a.homeName.localeCompare(b.homeName, 'fr'),
    )

    const clubsBySlug = new Map(clubs.map((c) => [c.canonicalSlug, c]))

    const players: AdminPlayerGovernanceItem[] = (playerRows ?? []).map((p) => {
      const dedupeKey = String(p.dedupe_key ?? '')
      const rowSource = String(p.source ?? '')
      const playerDecs = (decisionsByKey.get(dedupeKey) ?? []).filter((d) => {
        if (d.entity_type !== 'player') return false
        const targets = Array.isArray(d.target_sources) ? d.target_sources.map(String) : []
        return targets.length === 0 || targets.includes(rowSource)
      })
      const activePlayerDec = playerDecs.find((d) => d.is_active !== false)
      const activePlayerRetained =
        activePlayerDec?.retained_values && typeof activePlayerDec.retained_values === 'object'
          ? (activePlayerDec.retained_values as Record<string, unknown>)
          : null

      const verified =
        activePlayerRetained && typeof activePlayerRetained.club_ownership_verified === 'boolean'
          ? activePlayerRetained.club_ownership_verified
          : Boolean(p.club_ownership_verified)
      const valStatus: MatchValidationState = activePlayerDec
        ? Boolean(activePlayerDec.set_validated)
          ? 'validated'
          : activePlayerDec.action_type === 'reject_proposal'
            ? 'rejected'
            : 'pending'
        : mapMatchValidationState(p.validation_status)
      const seasonVerified =
        activePlayerRetained && typeof activePlayerRetained.season_verified === 'boolean'
          ? activePlayerRetained.season_verified
          : typeof p.season_verified === 'boolean'
            ? p.season_verified
            : verified && valStatus !== 'rejected'
      const detectedSeason = p.detected_season ? String(p.detected_season) : null
      const rawQuarantine =
        valStatus === 'validated' && verified && seasonVerified
          ? null
          : p.quarantine_reason
            ? String(p.quarantine_reason)
            : null
      const fallbackReason = !verified
        ? p.ownership_note
          ? String(p.ownership_note)
          : 'Preuve d’appartenance manquante.'
        : !seasonVerified
          ? detectedSeason && detectedSeason !== String(p.season ?? this.season)
            ? `Saison détectée (${detectedSeason}) différente de ${String(p.season ?? this.season)}.`
            : 'Métadonnée de saison non confirmée.'
          : null
      const playerSeasonStatus = seasonVerified
        ? 'verified'
        : resolveRowSeasonStatus(
            {
              season_verified: seasonVerified,
              detected_season: detectedSeason,
              quarantine_reason: rawQuarantine ?? fallbackReason,
            },
            String(p.season ?? this.season),
          )
      const rawStatsObj =
        p.stats_json && typeof p.stats_json === 'object' && !Array.isArray(p.stats_json)
          ? (p.stats_json as Record<string, unknown>)
          : {}
      const parsedStats = extractPlayerSeasonStats(rawStatsObj, activePlayerRetained?.season_stats)
      const resolvedClubSlug =
        activePlayerRetained && typeof activePlayerRetained.club_slug === 'string' && activePlayerRetained.club_slug
          ? activePlayerRetained.club_slug
          : String(p.club_slug ?? '')
      const resolvedClubName =
        clubsBySlug.get(resolvedClubSlug)?.officialName ??
        (activePlayerRetained && typeof activePlayerRetained.club_name === 'string' && activePlayerRetained.club_name
          ? activePlayerRetained.club_name
          : String(p.club_name ?? ''))
      const resolvedDob =
        activePlayerRetained && typeof activePlayerRetained.date_of_birth === 'string' && activePlayerRetained.date_of_birth
          ? activePlayerRetained.date_of_birth
          : p.date_of_birth
            ? String(p.date_of_birth)
            : null
      const retainedAge = parseOptionalInt(activePlayerRetained?.age)
      const rawStatsAge = parseOptionalInt(rawStatsObj.age)
      const resolvedAge =
        retainedAge ??
        computeAgeFromIsoDate(resolvedDob) ??
        (rawStatsAge !== null && rawStatsAge >= 14 && rawStatsAge <= 55 ? rawStatsAge : null)
      const resolvedHeight =
        activePlayerRetained && typeof activePlayerRetained.height === 'string' && activePlayerRetained.height
          ? activePlayerRetained.height
          : typeof rawStatsObj.height_label === 'string' && rawStatsObj.height_label
            ? rawStatsObj.height_label
            : typeof rawStatsObj.height === 'string' && rawStatsObj.height
              ? rawStatsObj.height
              : null
      const resolvedWeight =
        activePlayerRetained && typeof activePlayerRetained.weight === 'string' && activePlayerRetained.weight
          ? activePlayerRetained.weight
          : typeof rawStatsObj.weight_label === 'string' && rawStatsObj.weight_label
            ? rawStatsObj.weight_label
            : typeof rawStatsObj.weight === 'string' && rawStatsObj.weight
              ? rawStatsObj.weight
              : null
      const resolvedNationality =
        activePlayerRetained && typeof activePlayerRetained.nationality === 'string' && activePlayerRetained.nationality
          ? activePlayerRetained.nationality
          : p.nationality
            ? String(p.nationality)
            : null
      const transferHistory =
        activePlayerRetained && Array.isArray(activePlayerRetained.club_transfer_history)
          ? (activePlayerRetained.club_transfer_history as NonNullable<AdminPlayerGovernanceItem['clubTransferHistory']>)
          : undefined
      const dupResolution =
        activePlayerRetained && typeof activePlayerRetained.duplicate_resolution === 'string'
          ? (activePlayerRetained.duplicate_resolution as AdminPlayerGovernanceItem['duplicateResolution'])
          : null

      return {
        id: String(p.id),
        season: String(p.season ?? this.season),
        dedupeKey,
        fullName:
          activePlayerRetained && typeof activePlayerRetained.full_name === 'string'
            ? activePlayerRetained.full_name
            : String(p.full_name ?? ''),
        shirtNumber: parseOptionalInt(activePlayerRetained?.shirt_number ?? p.shirt_number),
        clubSlug: resolvedClubSlug,
        clubName: resolvedClubName,
        positionCode:
          activePlayerRetained && typeof activePlayerRetained.position_code === 'string' && activePlayerRetained.position_code
            ? activePlayerRetained.position_code
            : p.position_code
              ? String(p.position_code)
              : null,
        positionLabel:
          activePlayerRetained && typeof activePlayerRetained.position_label === 'string' && activePlayerRetained.position_label
            ? activePlayerRetained.position_label
            : String(p.position_label ?? '—'),
        nationality: resolvedNationality,
        dateOfBirth: resolvedDob,
        age: resolvedAge,
        height: resolvedHeight,
        weight: resolvedWeight,
        portraitUrl: p.portrait_url ? String(p.portrait_url) : null,
        profileUrl: p.profile_url ? String(p.profile_url) : null,
        source: String(p.source ?? ''),
        sourceUrl: String(p.url ?? ''),
        statsSource:
          activePlayerRetained?.season_stats
            ? `${String(p.source ?? '')} + arbitrage`
            : typeof rawStatsObj.stats_source === 'string'
              ? rawStatsObj.stats_source
              : parsedStats
                ? String(p.source ?? '')
                : null,
        clubOwnershipVerified: verified,
        seasonVerified,
        detectedSeason,
        seasonStatus: playerSeasonStatus,
        validationStatus: valStatus,
        quarantineReason: valStatus === 'validated' && verified && seasonVerified ? null : (rawQuarantine ?? fallbackReason),
        ...(dupResolution ? { duplicateResolution: dupResolution } : {}),
        ...(transferHistory && transferHistory.length > 0 ? { clubTransferHistory: transferHistory } : {}),
        ...(playerDecs.length > 0
          ? {
              priorDecisions: playerDecs.map((d) => ({
                decisionId: String(d.decision_id ?? ''),
                actionType: String(d.action_type ?? 'keep_pending'),
                decidedBy: String(d.decided_by ?? ''),
                decidedAt: String(d.decided_at ?? ''),
                justification: String(d.justification ?? ''),
                summary:
                  d.set_validated === true
                    ? 'Validé éditorialement'
                    : d.action_type === 'reject_proposal'
                      ? 'Exclu / Quarantaine'
                      : 'Maintenu en vérification',
              })),
            }
          : {}),
        ...(parsedStats ? { seasonStats: parsedStats } : {}),
      }
    })

    const groupedStandings = new Map<string, Array<Record<string, unknown>>>()
    for (const st of standingRows ?? []) {
      const slug = st.club_slug ? String(st.club_slug).trim() : ''
      const key = st.dedupe_key
        ? String(st.dedupe_key).trim()
        : slug
          ? `standing:${String(st.season ?? this.season)}:${slug}`
          : ''
      if (!key || !slug) continue
      const list = groupedStandings.get(key) ?? []
      list.push(st)
      groupedStandings.set(key, list)
    }

    const standings: AdminStandingItem[] = []
    for (const [dedupeKey, rows] of groupedStandings.entries()) {
      const discs = openDiscByKey.get(dedupeKey) ?? []
      const stDecs = (decisionsByKey.get(dedupeKey) ?? []).filter((d) => d.entity_type === 'standing')
      const activeStDec = stDecs.find((d) => d.is_active !== false)
      const activeRetained =
        activeStDec?.retained_values && typeof activeStDec.retained_values === 'object'
          ? (activeStDec.retained_values as Record<string, unknown>)
          : null
      const preferredSource =
        typeof activeRetained?.source === 'string' && activeRetained.source ? activeRetained.source : null

      const sortedRows = [...rows].sort((a, b) => {
        if (preferredSource) {
          if (String(a.source) === preferredSource && String(b.source) !== preferredSource) return -1
          if (String(b.source) === preferredSource && String(a.source) !== preferredSource) return 1
        }
        const aMath = isStandingRowMathConsistent({
          played: Number(a.played ?? 0),
          won: Number(a.won ?? 0),
          drawn: Number(a.drawn ?? 0),
          lost: Number(a.lost ?? 0),
          points: Number(a.points ?? 0),
        })
        const bMath = isStandingRowMathConsistent({
          played: Number(b.played ?? 0),
          won: Number(b.won ?? 0),
          drawn: Number(b.drawn ?? 0),
          lost: Number(b.lost ?? 0),
          points: Number(b.points ?? 0),
        })
        if (aMath !== bMath) return aMath ? -1 : 1
        const aWeight = MATCH_AUTHORITY_WEIGHTS[String(a.source ?? '')] ?? 0.5
        const bWeight = MATCH_AUTHORITY_WEIGHTS[String(b.source ?? '')] ?? 0.5
        return bWeight - aWeight
      })

      const primary = sortedRows[0]
      if (!primary) continue
      const clubSlug = String(primary.club_slug ?? '')
      const canonical = clubsBySlug.get(clubSlug)
      const rank = parseOptionalInt(activeRetained?.rank) ?? Number(primary.rank ?? 1)
      const played = parseOptionalInt(activeRetained?.played) ?? Number(primary.played ?? 0)
      const won = parseOptionalInt(activeRetained?.won) ?? Number(primary.won ?? 0)
      const drawn = parseOptionalInt(activeRetained?.drawn) ?? Number(primary.drawn ?? 0)
      const lost = parseOptionalInt(activeRetained?.lost) ?? Number(primary.lost ?? 0)
      const goalsFor = parseOptionalInt(activeRetained?.goals_for) ?? Number(primary.goals_for ?? 0)
      const goalsAgainst = parseOptionalInt(activeRetained?.goals_against) ?? Number(primary.goals_against ?? 0)
      const points = parseOptionalInt(activeRetained?.points) ?? Number(primary.points ?? 0)
      const validationStatus: MatchValidationState = activeStDec
        ? Boolean(activeStDec.set_validated)
          ? 'validated'
          : activeStDec.action_type === 'reject_proposal'
            ? 'rejected'
            : 'pending'
        : mapMatchValidationState(primary.validation_status)
      const seasonVerified =
        typeof primary.season_verified === 'boolean'
          ? primary.season_verified
          : validationStatus === 'validated'
      const hasDiscrepancy =
        validationStatus === 'validated' || validationStatus === 'rejected' ? false : discs.length > 0

      standings.push({
        id: `st-${String(primary.season ?? this.season)}-${clubSlug}`,
        dedupeKey,
        season: String(primary.season ?? this.season),
        clubSlug,
        clubName: canonical?.officialName ?? String(primary.club_name ?? clubSlug),
        rank,
        played,
        won,
        drawn,
        lost,
        goalsFor,
        goalsAgainst,
        goalDiff: goalsFor - goalsAgainst,
        points,
        source: preferredSource ?? String(primary.source ?? '10namic'),
        validationStatus,
        publicationStatus:
          validationStatus === 'validated'
            ? 'validated'
            : validationStatus === 'rejected'
              ? 'rejected'
              : 'pending',
        seasonVerified,
        hasDiscrepancy,
        discrepancySummary:
          hasDiscrepancy && discs.length > 0
            ? discs
                .map(
                  (d) =>
                    `${String(d.field_name)}: ${String(d.primary_source)}=${String(d.primary_value ?? '—')} vs ${String(d.secondary_source)}=${String(d.secondary_value ?? '—')}`,
                )
                .join(' · ')
            : null,
        updatedAt: String(activeStDec?.decided_at ?? primary.collected_at ?? new Date().toISOString()),
      })
    }

    standings.sort((a, b) => a.rank - b.rank || b.points - a.points || a.clubName.localeCompare(b.clubName, 'fr'))

    const recentRuns: IngestRunSummaryItem[] = (runRows ?? []).map((r) => {
      const meta = r.metadata && typeof r.metadata === 'object' ? (r.metadata as Record<string, unknown>) : null
      const outcomesRaw =
        meta?.source_outcomes && typeof meta.source_outcomes === 'object' && !Array.isArray(meta.source_outcomes)
          ? (meta.source_outcomes as Record<string, Record<string, unknown>>)
          : undefined
      const seasonSummaryRaw =
        meta?.season_summary && typeof meta.season_summary === 'object' && !Array.isArray(meta.season_summary)
          ? (meta.season_summary as Record<string, number>)
          : undefined
      const outcomeVals = outcomesRaw ? Object.values(outcomesRaw) : []
      const collectedFromOutcomes = outcomeVals.reduce(
        (acc, o) => acc + (typeof o.collected_count === 'number' ? o.collected_count : typeof o.records_count === 'number' ? o.records_count : 0),
        0,
      )
      const normalizedFromOutcomes = outcomeVals.reduce(
        (acc, o) => acc + (typeof o.normalized_count === 'number' ? o.normalized_count : 0),
        0,
      )
      const unverifiedFromOutcomes = outcomeVals.reduce(
        (acc, o) => acc + (typeof o.unverified_count === 'number' ? o.unverified_count : 0),
        0,
      )
      const freshnessRaw =
        meta?.freshness_summary && typeof meta.freshness_summary === 'object' && !Array.isArray(meta.freshness_summary)
          ? (meta.freshness_summary as Record<string, unknown>)
          : undefined
      const freshnessSummary: FreshnessSummaryItem | undefined = freshnessRaw
        ? {
            sourcesByFreshness:
              freshnessRaw.sources_by_freshness && typeof freshnessRaw.sources_by_freshness === 'object'
                ? (freshnessRaw.sources_by_freshness as Record<string, number>)
                : {},
            sourcesTotal: Number(freshnessRaw.sources_total ?? 0),
            matchdayWindowActive: Boolean(freshnessRaw.matchday_window_active),
          }
        : undefined
      const cadenceRaw =
        meta?.cadence_summary && typeof meta.cadence_summary === 'object' && !Array.isArray(meta.cadence_summary)
          ? (meta.cadence_summary as Record<string, unknown>)
          : undefined
      const alertsList = mapAlertsList(meta?.alerts)
      return {
        id: String(r.id ?? ''),
        source: String(r.source ?? ''),
        season: String(r.season ?? this.season),
        providerMode: String(r.provider_mode ?? 'scraper'),
        status: String(r.status ?? 'unknown'),
        startedAt: String(r.started_at ?? ''),
        finishedAt: r.finished_at ? String(r.finished_at) : null,
        rawSnapshotsCount: Number(r.raw_snapshots_count ?? 0),
        stagedRecordsCount: Number(r.staged_records_count ?? 0),
        discrepanciesCount: Number(r.discrepancies_count ?? 0),
        errorsCount: Number(r.errors_count ?? 0),
        collectedRecordsCount:
          typeof seasonSummaryRaw?.collected_count === 'number'
            ? seasonSummaryRaw.collected_count
            : collectedFromOutcomes > 0
              ? collectedFromOutcomes
              : Number(r.staged_records_count ?? 0),
        normalizedRecordsCount:
          typeof seasonSummaryRaw?.normalized_count === 'number'
            ? seasonSummaryRaw.normalized_count
            : normalizedFromOutcomes,
        anomaliesCount: typeof meta?.anomalies_count === 'number' ? meta.anomalies_count : undefined,
        unverifiedSeasonCount:
          seasonSummaryRaw
            ? (seasonSummaryRaw.inferred ?? 0) + (seasonSummaryRaw.unknown ?? 0) + (seasonSummaryRaw.conflicting ?? 0)
            : unverifiedFromOutcomes,
        seasonSummary: seasonSummaryRaw,
        sourceOutcomes: outcomesRaw,
        freshnessSummary,
        cadenceSummary: cadenceRaw,
        alerts: alertsList,
      }
    })

    const allStagedRows = [...(matchRows ?? []), ...(playerRows ?? []), ...(standingRows ?? [])]
    const observationsBySource = new Map<string, number>()
    const normalizedBySource = new Map<string, number>()
    const unverifiedSeasonBySource = new Map<string, number>()
    let totalNormalizedRecords = 0
    let totalUnverifiedSeason = 0

    for (const row of allStagedRows) {
      const src = String(row.source ?? '').trim()
      const isRejected = String(row.validation_status ?? '') === 'rejected'
      const isSeasonUnverified =
        typeof row.season_verified === 'boolean' ? !row.season_verified : isRejected
      if (!isRejected) {
        totalNormalizedRecords += 1
      }
      if (isSeasonUnverified) {
        totalUnverifiedSeason += 1
      }
      if (!src) continue
      observationsBySource.set(src, (observationsBySource.get(src) ?? 0) + 1)
      if (!isRejected) {
        normalizedBySource.set(src, (normalizedBySource.get(src) ?? 0) + 1)
      }
      if (isSeasonUnverified) {
        unverifiedSeasonBySource.set(src, (unverifiedSeasonBySource.get(src) ?? 0) + 1)
      }
    }

    const discrepanciesBySource = new Map<string, number>()
    for (const d of discrepancyRows ?? []) {
      const pSrc = String(d.primary_source ?? '').trim()
      const sSrc = String(d.secondary_source ?? '').trim()
      for (const src of new Set([pSrc, sSrc].filter(Boolean))) {
        discrepanciesBySource.set(src, (discrepanciesBySource.get(src) ?? 0) + 1)
      }
    }

    const errorCountBySource = new Map<string, number>()
    const errorBySource = new Map<string, Record<string, unknown>>()
    for (const e of errorRows ?? []) {
      const s = String(e.source ?? '').trim()
      if (!s) continue
      // EditorialArbitrationApplied is an informational audit marker on reconcile, not a collection failure
      if (String(e.error_type ?? '') === 'EditorialArbitrationApplied') {
        continue
      }
      errorCountBySource.set(s, (errorCountBySource.get(s) ?? 0) + 1)
      if (!errorBySource.has(s)) {
        errorBySource.set(s, e)
      }
    }

    const snapshotBySource = new Map<string, Record<string, unknown>>()
    for (const snap of snapshotRows ?? []) {
      const s = String(snap.source ?? '').trim()
      if (s && !snapshotBySource.has(s)) {
        snapshotBySource.set(s, snap)
      }
    }

    const sources: AdminSourceHealthItem[] = ['10namic', 'gsa', 'afad', 'asec', 'fifciv', 'api_football'].map((src) => {
      const meta = STAGING_SOURCE_CATALOG[src] ?? {
        label: src.toUpperCase(),
        baseUrl: '',
        mode: src === 'api_football' ? ('api_control' as const) : ('scraper' as const),
      }
      const lastErr = errorBySource.get(src)
      const latestSnap = snapshotBySource.get(src)
      const observationsCount = observationsBySource.get(src) ?? 0
      const discrepanciesCount = discrepanciesBySource.get(src) ?? 0
      const errorsCount = errorCountBySource.get(src) ?? 0

      let latestOutcome: Record<string, unknown> | undefined
      let matchingRun: IngestRunSummaryItem | undefined
      for (const run of recentRuns) {
        if (run.sourceOutcomes?.[src]) {
          latestOutcome = run.sourceOutcomes[src]
          matchingRun = run
          break
        }
        if (
          !matchingRun &&
          run.source
            .split(',')
            .map((part) => part.trim())
            .includes(src)
        ) {
          matchingRun = run
        }
      }

      const outcomeHttp =
        typeof latestOutcome?.http_status === 'number' ? latestOutcome.http_status : null
      const snapHttp =
        latestSnap?.http_status !== null && latestSnap?.http_status !== undefined
          ? Number(latestSnap.http_status)
          : null
      const lastHttpStatus = outcomeHttp ?? snapHttp

      const snapTs = latestSnap?.collected_at ? Date.parse(String(latestSnap.collected_at)) : Number.NaN
      const errTs = lastErr?.occurred_at ? Date.parse(String(lastErr.occurred_at)) : Number.NaN
      const errIsNewerThanSnap =
        Boolean(lastErr) && (Number.isNaN(snapTs) || (!Number.isNaN(errTs) && errTs >= snapTs))

      const errType = String(lastErr?.error_type ?? '')
      const errMsg = String(lastErr?.error_message ?? '')
      const errStage = String(lastErr?.stage ?? '')

      const robotsAllowed =
        typeof latestOutcome?.robots_allowed === 'boolean'
          ? latestOutcome.robots_allowed
          : !(
              errIsNewerThanSnap &&
              (errStage === 'robots' ||
                errType.toLowerCase().includes('robots') ||
                errMsg.toLowerCase().includes('robots'))
            )

      const lastDurationMs =
        typeof latestOutcome?.duration_ms === 'number' ? latestOutcome.duration_ms : null
      const lastRunStatus =
        typeof latestOutcome?.status === 'string'
          ? latestOutcome.status
          : matchingRun?.status ?? null

      const latestCollectedCandidates = [
        latestSnap?.collected_at ? String(latestSnap.collected_at) : '',
        lastErr?.occurred_at ? String(lastErr.occurred_at) : '',
        matchingRun?.finishedAt ?? matchingRun?.startedAt ?? '',
      ].filter(Boolean)
      latestCollectedCandidates.sort((a, b) => Date.parse(b) - Date.parse(a))
      const lastCollectedAt = latestCollectedCandidates[0] ?? ''

      const blockedByStatus =
        !robotsAllowed ||
        lastRunStatus === 'inaccessible' ||
        (lastHttpStatus !== null && (lastHttpStatus === 401 || lastHttpStatus === 403 || lastHttpStatus >= 500)) ||
        (errIsNewerThanSnap &&
          (errType === 'HTTP403' ||
            errType === 'HTTP500' ||
            errType === 'RobotsHTTP500' ||
            errType.startsWith('Robots')))

      const healthStatus: AdminSourceHealthItem['healthStatus'] = blockedByStatus
        ? 'blocked'
        : errorsCount > 0 ||
            discrepanciesCount > 0 ||
            lastRunStatus === 'partial' ||
            lastRunStatus === 'unknown_structure' ||
            lastRunStatus === 'rejected' ||
            lastRunStatus === 'skipped' ||
            (observationsCount === 0 && !latestSnap)
          ? 'warning'
          : 'healthy'

      let note: string
      if (blockedByStatus && errMsg) {
        note = errMsg.slice(0, 180)
      } else if (errIsNewerThanSnap && errMsg) {
        note = errMsg.slice(0, 180)
      } else if (observationsCount > 0 || latestSnap) {
        const snapPart = latestSnap
          ? `Dernière capture HTTP ${snapHttp ?? '—'}`
          : 'Présente en staging'
        note = `${observationsCount} observation(s) active(s) · ${snapPart}${discrepanciesCount > 0 ? ` · ${discrepanciesCount} divergence(s) ouverte(s)` : ''}.`
      } else if (src === 'api_football') {
        note = 'Connecteur optionnel en attente de configuration clé API ou d’exécution.'
      } else {
        note = 'Aucune collecte récente enregistrée sur STAGING.'
      }

      return {
        source: src,
        label: meta.label,
        baseUrl: meta.baseUrl || (latestSnap?.url ? String(latestSnap.url) : lastErr?.url ? String(lastErr.url) : ''),
        mode: meta.mode,
        healthStatus,
        lastHttpStatus,
        robotsAllowed,
        lastCollectedAt,
        note,
        observationsCount,
        collectedCount:
          typeof latestOutcome?.collected_count === 'number'
            ? latestOutcome.collected_count
            : typeof latestOutcome?.records_count === 'number'
              ? latestOutcome.records_count
              : observationsCount,
        normalizedCount:
          typeof latestOutcome?.normalized_count === 'number'
            ? latestOutcome.normalized_count
            : (normalizedBySource.get(src) ?? 0),
        unverifiedSeasonCount:
          unverifiedSeasonBySource.get(src) ??
          (typeof latestOutcome?.unverified_count === 'number' ? latestOutcome.unverified_count : 0),
        seasonGovernanceStatus:
          typeof latestOutcome?.season_governance_status === 'string'
            ? latestOutcome.season_governance_status
            : typeof latestOutcome?.season_verification_status === 'string'
              ? latestOutcome.season_verification_status
              : null,
        errorsCount,
        discrepanciesCount,
        lastDurationMs,
        lastRunStatus,
        lastSnapshotUrl: latestSnap?.url ? String(latestSnap.url) : null,
        lastErrorAt: lastErr?.occurred_at ? String(lastErr.occurred_at) : null,
        lastErrorMessage: errMsg ? errMsg.slice(0, 180) : null,
        retryCount: typeof latestOutcome?.retry_count === 'number' ? latestOutcome.retry_count : 0,
        freshnessStatus:
          typeof latestOutcome?.freshness_status === 'string' &&
          ['fresh', 'aging', 'stale', 'unknown'].includes(latestOutcome.freshness_status)
            ? (latestOutcome.freshness_status as AdminSourceHealthItem['freshnessStatus'])
            : lastCollectedAt
              ? 'fresh'
              : 'unknown',
        consecutiveFailures:
          typeof latestOutcome?.consecutive_failures === 'number' ? latestOutcome.consecutive_failures : 0,
        lastSuccessAt:
          typeof latestOutcome?.last_success_at === 'string'
            ? latestOutcome.last_success_at
            : lastCollectedAt || null,
        authorityWeight: MATCH_AUTHORITY_WEIGHTS[src] ?? 0.6,
        sourcePublishedAt:
          typeof latestOutcome?.source_published_at === 'string' ? latestOutcome.source_published_at : null,
        staleAfterSeconds:
          typeof latestOutcome?.stale_after_seconds === 'number' ? latestOutcome.stale_after_seconds : null,
      }
    })

    const standingLifecycle = {
      total: (standingRows ?? []).length,
      validated: 0,
      pending: 0,
      divergent: 0,
      rejected: 0,
      verifiedSeason: 0,
      inferredSeason: 0,
      unknownSeason: 0,
      conflictingSeason: 0,
    }
    for (const st of standingRows ?? []) {
      const stKey = st.dedupe_key ? String(st.dedupe_key).trim() : ''
      const activeStDec = stKey
        ? (decisionsByKey.get(stKey) ?? []).find((d) => d.entity_type === 'standing' && d.is_active !== false)
        : undefined
      const vst: MatchValidationState = activeStDec
        ? Boolean(activeStDec.set_validated)
          ? 'validated'
          : activeStDec.action_type === 'reject_proposal'
            ? 'rejected'
            : 'pending'
        : mapMatchValidationState(st.validation_status)
      if (vst === 'validated') standingLifecycle.validated += 1
      else if (vst === 'divergent') standingLifecycle.divergent += 1
      else if (vst === 'rejected') standingLifecycle.rejected += 1
      else standingLifecycle.pending += 1

      const sst = resolveRowSeasonStatus(st, String(st.season ?? this.season))
      if (sst === 'verified') standingLifecycle.verifiedSeason += 1
      else if (sst === 'inferred') standingLifecycle.inferredSeason += 1
      else if (sst === 'conflicting') standingLifecycle.conflictingSeason += 1
      else standingLifecycle.unknownSeason += 1
    }

    const latestRunWithCadence = recentRuns.find((run) => run.cadenceSummary || run.freshnessSummary)
    const latestRunWithAlerts = recentRuns.find((run) => run.alerts && run.alerts.length > 0)

    return {
      version: 1,
      season: this.season,
      clubs,
      aliases,
      anomalies,
      matches,
      players,
      standings,
      sources,
      recentRuns,
      auditLogs,
      lastDryRunSummary: null,
      supervisionTelemetry: {
        collectedRecordsCount: allStagedRows.length,
        normalizedRecordsCount: totalNormalizedRecords,
        unverifiedSeasonCount: totalUnverifiedSeason,
        openDiscrepanciesCount: (discrepancyRows ?? []).length,
        freshnessSummary: latestRunWithCadence?.freshnessSummary,
        cadencePolicies: mapCadencePoliciesFromSummary(latestRunWithCadence?.cadenceSummary),
        sourceAlerts: latestRunWithAlerts?.alerts ?? [],
        standingLifecycle,
      },
    }
  }

  async loadApprovedAliases(): Promise<{ season: string; aliases: ApprovedAliasRow[] }> {
    const rows = await this.requestJson<Array<Record<string, unknown>>>(
      'rpc/get_approved_club_aliases',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      },
      'rpc/get_approved_club_aliases',
    )
    const aliases: ApprovedAliasRow[] = (rows ?? []).map((r) => ({
      id: `${String(r.canonical_slug)}:${String(r.normalized_alias)}`,
      canonical_slug: String(r.canonical_slug),
      official_name: String(r.official_name ?? r.canonical_slug),
      short_name: String(r.short_name ?? String(r.canonical_slug).toUpperCase()),
      raw_alias: String(r.raw_alias),
      normalized_alias: String(r.normalized_alias),
      provenance: String(r.provenance ?? 'staging_governance'),
      validation_status: 'approved',
      decided_by: null,
      decided_at: r.decided_at ? String(r.decided_at) : null,
      source_sample: null,
    }))
    return { season: this.season, aliases }
  }

  async insertAlias(
    alias: ClubAliasItem,
    history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<ClubAliasItem> {
    if (this.useAtomicRpcs) {
      const result = await this.requestJson<{ ok?: boolean; alias?: Record<string, unknown> }>(
        'rpc/admin_rpc_upsert_club_alias',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              mode: 'insert',
              canonical_slug: alias.canonicalSlug,
              raw_alias: alias.rawAlias,
              normalized_alias: alias.normalizedAlias,
              provenance: alias.provenance,
              source_sample: alias.sourceSample,
              validation_status: alias.validationStatus,
              confidence: alias.confidence,
              decided_by: alias.decidedBy,
              decided_at: alias.decidedAt,
              deactivated_at: alias.deactivatedAt,
              deactivation_reason: alias.deactivationReason,
              history_action: history.action,
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              reason: history.reason,
              audit_action: audit.action,
              audit_target_type: audit.targetType,
              audit_before: audit.beforeState,
              audit_after: audit.afterState,
              audit_justification: audit.justification,
            },
          }),
        },
        'rpc/admin_rpc_upsert_club_alias:insert',
      )
      return result?.alias ? this.mapAliasRow(result.alias) : alias
    }

    const inserted = await this.requestJson<Array<Record<string, unknown>>>(
      'admin_club_aliases',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          canonical_slug: alias.canonicalSlug,
          raw_alias: alias.rawAlias,
          normalized_alias: alias.normalizedAlias,
          provenance: alias.provenance,
          source_sample: alias.sourceSample,
          validation_status: alias.validationStatus,
          confidence: alias.confidence,
          decided_by: alias.decidedBy,
          decided_at: alias.decidedAt,
          deactivated_at: alias.deactivatedAt,
          deactivation_reason: alias.deactivationReason,
        }),
      },
      'admin_club_aliases:insert',
    )
    const saved = inserted?.[0] ? this.mapAliasRow(inserted[0]) : alias
    await this.appendAliasHistoryRow({ ...history, aliasId: saved.id })
    await this.appendAuditRow(actor, { ...audit, targetId: saved.id })
    return saved
  }

  async updateAlias(
    alias: ClubAliasItem,
    history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
    relatedAnomaliesToAccept: AnomalyProposalItem[] = [],
  ): Promise<ClubAliasItem> {
    if (this.useAtomicRpcs) {
      const result = await this.requestJson<{ ok?: boolean; alias?: Record<string, unknown> }>(
        'rpc/admin_rpc_upsert_club_alias',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              mode: 'update',
              alias_id: alias.id,
              canonical_slug: alias.canonicalSlug,
              raw_alias: alias.rawAlias,
              normalized_alias: alias.normalizedAlias,
              provenance: alias.provenance,
              validation_status: alias.validationStatus,
              confidence: alias.confidence,
              decided_by: alias.decidedBy,
              decided_at: alias.decidedAt,
              deactivated_at: alias.deactivatedAt,
              deactivation_reason: alias.deactivationReason,
              history_action: history.action,
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              reason: history.reason,
              audit_action: audit.action,
              audit_target_type: audit.targetType,
              audit_before: audit.beforeState,
              audit_after: audit.afterState,
              audit_justification: audit.justification,
              related_anomalies: relatedAnomaliesToAccept.map((a) => ({
                id: a.proposalId,
                proposal_status: a.proposalStatus,
                reviewed_by: a.reviewedBy,
                reviewed_at: a.reviewedAt,
                review_reason: a.reviewReason,
              })),
            },
          }),
        },
        'rpc/admin_rpc_upsert_club_alias:update',
      )
      return result?.alias ? this.mapAliasRow(result.alias) : alias
    }

    const updatedRows = await this.requestJson<Array<Record<string, unknown>>>(
      `admin_club_aliases?id=eq.${encodeURIComponent(alias.id)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          raw_alias: alias.rawAlias,
          normalized_alias: alias.normalizedAlias,
          provenance: alias.provenance,
          validation_status: alias.validationStatus,
          confidence: alias.confidence,
          decided_by: alias.decidedBy,
          decided_at: alias.decidedAt,
          deactivated_at: alias.deactivatedAt,
          deactivation_reason: alias.deactivationReason,
          updated_at: new Date().toISOString(),
        }),
      },
      'admin_club_aliases:patch',
    )
    const saved = updatedRows?.[0] ? this.mapAliasRow(updatedRows[0]) : alias
    for (const anom of relatedAnomaliesToAccept) {
      await this.requestJson<unknown>(
        `admin_anomaly_proposals?id=eq.${encodeURIComponent(anom.proposalId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({
            proposal_status: anom.proposalStatus,
            reviewed_by: anom.reviewedBy,
            reviewed_at: anom.reviewedAt,
            review_reason: anom.reviewReason,
          }),
        },
        'admin_anomaly_proposals:accept_related',
      )
    }
    await this.appendAliasHistoryRow({ ...history, aliasId: saved.id })
    await this.appendAuditRow(actor, { ...audit, targetId: saved.id })
    return saved
  }

  async deleteDraftAlias(
    aliasId: string,
    history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    if (this.useAtomicRpcs) {
      await this.requestJson<unknown>(
        'rpc/admin_rpc_delete_draft_alias',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              alias_id: aliasId,
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              reason: history.reason,
            },
          }),
        },
        'rpc/admin_rpc_delete_draft_alias',
      )
      return
    }

    await this.appendAliasHistoryRow({ ...history, aliasId: null })
    await this.requestJson<unknown>(
      `admin_club_aliases?id=eq.${encodeURIComponent(aliasId)}&validation_status=in.(proposed,rejected,deactivated)`,
      {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      },
      'admin_club_aliases:delete_draft',
    )
    await this.appendAuditRow(actor, audit)
  }

  async updateClubIdentity(
    club: CanonicalClubItem,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<CanonicalClubItem> {
    const updatedRows = await this.requestJson<Array<Record<string, unknown>>>(
      `admin_club_identities?canonical_slug=eq.${encodeURIComponent(club.canonicalSlug)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({
          official_name: club.officialName,
          short_name: club.shortName,
          city: club.city,
          stadium: club.stadium,
          updated_at: new Date().toISOString(),
          updated_by: actor.email ?? actor.id,
        }),
      },
      'admin_club_identities:patch',
    )
    if (!updatedRows?.[0]) {
      throw new GovernanceError(404, `Club canonique introuvable sur STAGING : ${club.canonicalSlug}.`)
    }
    const saved = this.mapClubRow(updatedRows[0])
    await this.appendAuditRow(actor, audit)
    return saved
  }

  async upsertAnomalies(anomalies: AnomalyProposalItem[], actor: AdminActor, audit: AuditWriteEntry): Promise<void> {
    if (this.useAtomicRpcs) {
      await this.requestJson<unknown>(
        'rpc/admin_rpc_upsert_anomalies',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              audit_target_id: audit.targetId,
              audit_after: audit.afterState,
              audit_justification: audit.justification,
              anomalies: anomalies.map((a) => ({
                season: a.season,
                entity_type: a.entityType,
                anomaly_type: a.anomalyType,
                dedupe_key: a.dedupeKey,
                source: a.source,
                title: a.title,
                description: a.description,
                confidence: Math.min(1, Math.max(0, Number(a.confidence))),
                evidence: a.evidence,
                suggested_action: a.suggestedAction,
              })),
            },
          }),
        },
        'rpc/admin_rpc_upsert_anomalies',
      )
      return
    }

    if (anomalies.length > 0) {
      await this.requestJson<unknown>(
        'admin_anomaly_proposals',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify(
            anomalies.map((a) => ({
              season: a.season,
              entity_type: a.entityType,
              anomaly_type: a.anomalyType,
              dedupe_key: a.dedupeKey,
              source: a.source,
              title: a.title,
              description: a.description,
              confidence: Math.min(1, Math.max(0, Number(a.confidence))),
              evidence: a.evidence,
              suggested_action: a.suggestedAction,
              proposal_status: 'pending_review',
              editorial_validated: false,
            })),
          ),
        },
        'admin_anomaly_proposals:insert',
      )
    }
    await this.appendAuditRow(actor, audit)
  }

  async updateAnomalyReview(
    anomaly: AnomalyProposalItem,
    actor: AdminActor,
    audit: AuditWriteEntry,
    approvedAlias?: { alias: ClubAliasItem; history: AliasHistoryWrite },
  ): Promise<void> {
    if (this.useAtomicRpcs) {
      await this.requestJson<unknown>(
        'rpc/admin_rpc_review_anomaly',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              proposal_id: anomaly.proposalId,
              proposal_status: anomaly.proposalStatus,
              reviewed_by: anomaly.reviewedBy,
              reviewed_at: anomaly.reviewedAt,
              review_reason: anomaly.reviewReason,
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              audit_action: audit.action,
              approve_alias: approvedAlias ? { alias_id: approvedAlias.alias.id } : null,
            },
          }),
        },
        'rpc/admin_rpc_review_anomaly',
      )
      return
    }

    await this.requestJson<unknown>(
      `admin_anomaly_proposals?id=eq.${encodeURIComponent(anomaly.proposalId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          proposal_status: anomaly.proposalStatus,
          reviewed_by: anomaly.reviewedBy,
          reviewed_at: anomaly.reviewedAt,
          review_reason: anomaly.reviewReason,
        }),
      },
      'admin_anomaly_proposals:review',
    )
    if (approvedAlias) {
      await this.requestJson<unknown>(
        `admin_club_aliases?id=eq.${encodeURIComponent(approvedAlias.alias.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({
            validation_status: 'approved',
            confidence: 1,
            decided_by: approvedAlias.alias.decidedBy,
            decided_at: approvedAlias.alias.decidedAt,
            updated_at: new Date().toISOString(),
          }),
        },
        'admin_club_aliases:approve_from_anomaly',
      )
      await this.appendAliasHistoryRow(approvedAlias.history)
    }
    await this.appendAuditRow(actor, audit)
  }

  async recordEditorialDecision(
    decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    if (PROTECTED_MATCH_DEDUPE_KEYS.has(decision.dedupeKey)) {
      throw new GovernanceError(403, PROTECTED_MATCH_DEDUPE_KEYS.get(decision.dedupeKey)!)
    }

    if (this.useAtomicRpcs) {
      await this.requestJson<unknown>(
        'rpc/admin_rpc_record_match_arbitration',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_payload: {
              decision_id: decision.decisionId,
              season: decision.season,
              entity_type: decision.entityType,
              dedupe_key: decision.dedupeKey,
              target_sources: decision.targetSources,
              action_type: decision.actionType,
              expected_raw_values: decision.expectedRawValues,
              retained_values: decision.retainedValues,
              set_validated: decision.setValidated,
              justification: decision.justification,
              evidence_urls: decision.evidenceUrls,
              provenance_notes: decision.provenanceNotes,
              supersedes_decision_id: decision.supersedesDecisionId ?? null,
              decided_by: decision.decidedBy,
              decided_at: decision.decidedAt,
              actor_id: actor.id,
              actor_email: actor.email,
              actor_role: actor.role,
              audit_action: audit.action,
              audit_before: audit.beforeState,
              audit_after: audit.afterState,
            },
          }),
        },
        'rpc/admin_rpc_record_match_arbitration',
      )
      if (decision.supersedesDecisionId) {
        await this.requestJson<unknown>(
          `admin_editorial_decisions?season=eq.${encodeURIComponent(decision.season)}&entity_type=eq.${encodeURIComponent(decision.entityType)}&dedupe_key=eq.${encodeURIComponent(decision.dedupeKey)}&decision_id=neq.${encodeURIComponent(decision.decisionId)}&is_active=eq.true`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify({ is_active: false }),
          },
          'admin_editorial_decisions:supersede',
        )
      }
      if (decision.setValidated && decision.entityType === 'standing') {
        await this.requestJson<unknown>(
          `ingest_discrepancies?season=eq.${encodeURIComponent(decision.season)}&dedupe_key=eq.${encodeURIComponent(decision.dedupeKey)}&resolution_status=eq.open`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify({
              resolution_status: 'resolved',
              resolved_by: decision.decidedBy,
              resolved_at: decision.decidedAt,
              resolution_notes: decision.justification,
            }),
          },
          'ingest_discrepancies:resolve_standing',
        ).catch(() => undefined)
      }
      return
    }

    await this.requestJson<unknown>(
      'admin_editorial_decisions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({
          decision_id: decision.decisionId,
          season: decision.season,
          entity_type: decision.entityType,
          dedupe_key: decision.dedupeKey,
          target_sources: decision.targetSources,
          action_type: decision.actionType,
          expected_raw_values: decision.expectedRawValues,
          retained_values: decision.retainedValues,
          set_validated: decision.setValidated,
          justification: decision.justification,
          evidence_urls: decision.evidenceUrls,
          provenance_notes: decision.provenanceNotes,
          is_active: true,
          supersedes_decision_id: decision.supersedesDecisionId ?? null,
          decided_by: decision.decidedBy,
          decided_at: decision.decidedAt,
        }),
      },
      'admin_editorial_decisions:insert',
    )
    if (decision.supersedesDecisionId) {
      await this.requestJson<unknown>(
        `admin_editorial_decisions?season=eq.${encodeURIComponent(decision.season)}&entity_type=eq.${encodeURIComponent(decision.entityType)}&dedupe_key=eq.${encodeURIComponent(decision.dedupeKey)}&decision_id=neq.${encodeURIComponent(decision.decisionId)}&is_active=eq.true`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({ is_active: false }),
        },
        'admin_editorial_decisions:supersede',
      )
    }
    if (decision.setValidated && decision.entityType === 'standing') {
      await this.requestJson<unknown>(
        `ingest_discrepancies?season=eq.${encodeURIComponent(decision.season)}&dedupe_key=eq.${encodeURIComponent(decision.dedupeKey)}&resolution_status=eq.open`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
          body: JSON.stringify({
            resolution_status: 'resolved',
            resolved_by: decision.decidedBy,
            resolved_at: decision.decidedAt,
            resolution_notes: decision.justification,
          }),
        },
        'ingest_discrepancies:resolve_standing',
      ).catch(() => undefined)
    }
    await this.appendAuditRow(actor, audit)
  }

  async recordMatchArbitration(
    _match: AdminMatchItem,
    decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    await this.recordEditorialDecision(decision, actor, audit)
  }

  async recordDryRunSummary(_summary: Record<string, unknown>, actor: AdminActor, audit: AuditWriteEntry): Promise<void> {
    await this.appendAuditRow(actor, audit)
  }
}
