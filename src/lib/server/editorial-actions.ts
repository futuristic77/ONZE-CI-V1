import crypto from 'node:crypto'

import type {
  AdminGovernanceState,
  AdminStandingItem,
  AdminStatEntryItem,
  PublicationWorkflowStatus,
} from '../admin-types.ts'
import type { AdminActor } from './admin-auth.ts'
import {
  buildSourceRegistry,
  bumpCacheTags,
  loadEditorialOverlay,
  mergeClubsWithOverlay,
  saveEditorialOverlay,
  type EditorialClubOverride,
  type EditorialMatchOverride,
  type EditorialOverlayStore,
  type EditorialPlayerOverride,
} from './editorial-store.ts'
import { normalizeAliasKey } from './governance/canonical-aliases.ts'
import { GovernanceError, type GovernanceStore } from './governance/repository.ts'
import {
  applyPublicationBatch,
  evaluatePublicationSimulation,
  isStandingMathValid,
  promoteValidatedGovernanceToOverlay,
} from './publication-engine.ts'
import {
  loadEditorialOverlayAsync,
  saveEditorialOverlayAsync,
} from './staging-editorial-adapter.ts'

export const EDITORIAL_ACTION_NAMES = new Set([
  'upsert_club',
  'delete_club',
  'upsert_player',
  'upsert_match',
  'upsert_standing',
  'upsert_stat',
  'update_settings',
  'simulate_publication',
  'publish_to_onze_ci',
  'rollback_publication',
  'update_media_meta',
  'promote_validated_staging',
])

const VALID_PUB_STATUSES = new Set<PublicationWorkflowStatus>([
  'to_verify',
  'pending',
  'validated',
  'ready_to_publish',
  'published',
  'rejected',
  'needs_correction',
])

function normalizeSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function asPubStatus(raw: unknown, fallback: PublicationWorkflowStatus = 'pending'): PublicationWorkflowStatus {
  const s = String(raw ?? '').trim() as PublicationWorkflowStatus
  return VALID_PUB_STATUSES.has(s) ? s : fallback
}

function clampHexColor(raw: unknown, fallback: string): string {
  const val = String(raw ?? '').trim()
  return /^#[0-9a-fA-F]{6}$/.test(val) ? val.toUpperCase() : fallback
}

/**
 * Enriches any GovernanceState with Phase 3.32 editorial overlay data
 * (multi-source registry, clubs/players/matches overlays, standings, stats, media, publications, settings).
 */
export function applyEditorialEnrichment(
  state: AdminGovernanceState,
  store: GovernanceStore,
  overlay: EditorialOverlayStore,
): AdminGovernanceState {
  const mergedClubs = mergeClubsWithOverlay(state.clubs, overlay)

  // Merge player overrides without altering quarantined base players
  const playersById = new Map(state.players.map((p) => [p.id, p]))
  const playersBySlug = new Map(state.players.map((p) => [p.slug ?? '', p]))
  const playersByDedupe = new Map(state.players.map((p) => [p.dedupeKey, p]))
  const extraPlayers = overlay.players
    .filter((op) => {
      if (op.isCustom) return true
      if (playersById.has(op.id)) return false
      if (op.slug && playersBySlug.has(op.slug)) return false
      const synthKey = `player:${op.season}:${op.clubSlug}:${op.slug}`
      if (playersByDedupe.has(synthKey)) return false
      return true
    })
    .map((op) => ({
      id: op.id,
      slug: op.slug,
      season: op.season,
      dedupeKey: `player:${op.season}:${op.clubSlug}:${op.slug}`,
      fullName: op.fullName,
      shirtNumber: op.shirtNumber,
      clubSlug: op.clubSlug,
      clubName: op.clubName,
      positionCode: op.positionCode,
      positionLabel: op.positionGroup,
      nationality: op.nationality,
      dateOfBirth: op.dateOfBirth ?? null,
      age: op.age ?? null,
      portraitUrl: op.portraitUrl,
      source: op.source,
      sourceUrl: '',
      clubOwnershipVerified: true,
      seasonVerified: true,
      seasonStatus: 'verified' as const,
      validationStatus: (op.publicationStatus === 'published' || op.publicationStatus === 'validated' || op.publicationStatus === 'ready_to_publish'
        ? 'validated'
        : op.publicationStatus === 'rejected'
          ? 'rejected'
          : 'pending') as 'validated' | 'pending' | 'divergent' | 'rejected',
      quarantineReason: null,
      publicationStatus: op.publicationStatus,
      photoVersion: op.photoVersion,
      photoCrop: op.photoCrop,
      biography: op.biography,
      height: op.height,
      weight: op.weight ?? null,
      preferredFoot: op.preferredFoot,
      clubTransferHistory: op.clubTransferHistory,
      seasonStats: op.seasonStats,
    }))
  const mergedPlayers = [
    ...state.players.map((p) => {
      const ov = overlay.players.find((o) => o.id === p.id || o.slug === p.slug)
      if (!ov) return { ...p, publicationStatus: p.publicationStatus ?? (p.validationStatus === 'validated' ? 'validated' : 'pending') }
      return {
        ...p,
        fullName: ov.fullName,
        clubSlug: ov.clubSlug,
        clubName: ov.clubName,
        positionCode: ov.positionCode,
        positionLabel: ov.positionGroup,
        shirtNumber: ov.shirtNumber ?? p.shirtNumber ?? null,
        nationality: ov.nationality ?? p.nationality ?? null,
        dateOfBirth: ov.dateOfBirth ?? p.dateOfBirth ?? null,
        age: ov.age ?? p.age ?? null,
        portraitUrl: ov.portraitUrl ?? p.portraitUrl,
        photoVersion: ov.photoVersion,
        photoCrop: ov.photoCrop,
        biography: ov.biography,
        height: ov.height ?? p.height ?? null,
        weight: ov.weight ?? p.weight ?? null,
        preferredFoot: ov.preferredFoot,
        clubTransferHistory: ov.clubTransferHistory ?? p.clubTransferHistory,
        seasonStats: ov.seasonStats ?? p.seasonStats,
        publicationStatus: ov.publicationStatus,
      }
    }),
    ...extraPlayers,
  ]

  // Merge match overrides cleanly without overwriting protected Phase 3.16B/3.17 invariants
  const baseMatchIds = new Set(state.matches.map((m) => m.id))
  const extraMatches = overlay.matches
    .filter((om) => om.isCustom || !baseMatchIds.has(om.id))
    .map((om) => ({
      id: om.id,
      season: om.season,
      matchday: om.matchday,
      dedupeKey: om.dedupeKey,
      homeSlug: om.homeSlug,
      homeName: om.homeName,
      awaySlug: om.awaySlug,
      awayName: om.awayName,
      kickoffLabel: om.kickoffLabel,
      venue: om.venue,
      status: om.status,
      homeScore: om.homeScore,
      awayScore: om.awayScore,
      validationStatus: (om.publicationStatus === 'published' || om.publicationStatus === 'validated' || om.publicationStatus === 'ready_to_publish'
        ? 'validated'
        : om.publicationStatus === 'rejected'
          ? 'rejected'
          : 'pending') as 'validated' | 'pending' | 'divergent' | 'rejected',
      hasDiscrepancy: false,
      discrepancySummary: null,
      phase317Protected: false,
      protectionNotice: null,
      seasonVerified: true,
      seasonStatus: 'verified' as const,
      publicationStatus: om.publicationStatus,
      statsJson: om.statsJson,
      sources: [
        {
          source: om.source,
          url: '',
          snapshotHash: 'editorial',
          collectedAt: om.updatedAt,
          status: om.status,
          homeScore: om.homeScore,
          awayScore: om.awayScore,
          venue: om.venue,
          rawLabels: { home: om.homeName, away: om.awayName },
        },
      ],
      versionHistory: [],
      priorDecisions: [],
    }))

  const mergedMatches = [
    ...state.matches.map((m) => {
      const ov = overlay.matches.find((o) => o.id === m.id || o.dedupeKey === m.dedupeKey)
      if (!ov || m.phase317Protected) {
        return {
          ...m,
          publicationStatus:
            m.publicationStatus ??
            (m.validationStatus === 'validated'
              ? 'validated'
              : m.validationStatus === 'rejected'
                ? 'rejected'
                : 'pending'),
        }
      }
      return {
        ...m,
        matchday: ov.matchday,
        homeSlug: ov.homeSlug,
        homeName: ov.homeName,
        awaySlug: ov.awaySlug,
        awayName: ov.awayName,
        kickoffLabel: ov.kickoffLabel,
        venue: ov.venue,
        status: ov.status,
        homeScore: ov.homeScore,
        awayScore: ov.awayScore,
        statsJson: ov.statsJson,
        publicationStatus: ov.publicationStatus,
      }
    }),
    ...extraMatches,
  ]

  const mergedAudit = [
    ...overlay.auditTrail.map((e) => ({
      id: e.id,
      createdAt: e.createdAt,
      actorId: e.actorId,
      actorEmail: e.actorEmail,
      actorRole: 'admin',
      action: e.action,
      targetType: e.targetType,
      targetId: e.targetId,
      beforeState: e.beforeState,
      afterState: e.afterState,
      justification: e.justification,
      environment: (state.environmentMode === 'staging_supabase' ? 'staging' : 'local_sandbox') as 'local_sandbox' | 'staging',
    })),
    ...state.auditLogs,
  ].slice(0, 200)

  const standingsBySlug = new Map(
    (store.standings ?? []).map((s) => [s.clubSlug, s]),
  )
  for (const ovStanding of overlay.standings) {
    standingsBySlug.set(ovStanding.clubSlug, ovStanding)
  }
  const mergedStandings = Array.from(standingsBySlug.values()).sort(
    (a, b) => a.rank - b.rank || b.points - a.points || a.clubName.localeCompare(b.clubName, 'fr'),
  )

  return {
    ...state,
    clubs: mergedClubs,
    players: mergedPlayers,
    matches: mergedMatches,
    auditLogs: mergedAudit,
    sourceRegistry: buildSourceRegistry(store, overlay),
    standings: mergedStandings,
    statsEntries: overlay.statsEntries,
    mediaAssets: overlay.mediaAssets,
    publications: overlay.publications,
    settings: overlay.settings,
    cacheVersion: overlay.cacheVersion,
    summary: {
      ...state.summary,
      canonicalClubsCount: mergedClubs.length,
      auditEntriesCount: mergedAudit.length,
    },
  }
}

export function enrichGovernanceStateWithEditorial(
  state: AdminGovernanceState,
  store: GovernanceStore,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): AdminGovernanceState {
  const overlay = loadEditorialOverlay(sourceEnv)
  return applyEditorialEnrichment(state, store, overlay)
}

export async function enrichGovernanceStateWithEditorialAsync(
  state: AdminGovernanceState,
  store: GovernanceStore,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<AdminGovernanceState> {
  const overlay = await loadEditorialOverlayAsync(sourceEnv)
  return applyEditorialEnrichment(state, store, overlay)
}

function applyEditorialActionToOverlay(params: {
  overlay: EditorialOverlayStore
  payload: Record<string, unknown>
  actor: AdminActor
  store: GovernanceStore
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
}): {
  message: string
  extra?: Record<string, unknown>
  dirty: boolean
} {
  const { overlay, payload, actor, store, environmentMode } = params
  const action = String(payload.action ?? '')
  const now = new Date().toISOString()
  const actorLabel = actor.email ?? actor.id
  let message = 'Modification enregistrée en brouillon.'
  let extra: Record<string, unknown> | undefined

  const pushAudit = (
    act: string,
    targetType: string,
    targetId: string,
    beforeState: Record<string, unknown> | null,
    afterState: Record<string, unknown> | null,
    justification: string,
  ) => {
    overlay.auditTrail.unshift({
      id: `aud-ed-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      actorId: actor.id,
      actorEmail: actor.email,
      action: act,
      targetType,
      targetId,
      beforeState,
      afterState,
      justification,
    })
  }

  switch (action) {
    case 'upsert_club': {
      const rawSlug = String(payload.canonicalSlug ?? payload.officialName ?? '').trim()
      const slug = normalizeSlug(rawSlug)
      const officialName = String(payload.officialName ?? '').trim()
      const shortName = String(payload.shortName ?? '').trim()
      if (!slug || officialName.length < 2 || shortName.length < 2) {
        throw new GovernanceError(400, 'Slug, nom officiel et nom court (≥ 2 car.) sont requis.')
      }
      const existingBase = store.clubs.find((c) => c.canonicalSlug === slug)
      const existingOv = overlay.clubs.find((c) => c.canonicalSlug === slug)
      const normOfficial = normalizeAliasKey(officialName)
      const collision = store.clubs.find(
        (c) => c.canonicalSlug !== slug && normalizeAliasKey(c.officialName) === normOfficial,
      )
      if (collision) {
        throw new GovernanceError(409, `Collision avec le club canonique ${collision.officialName} (${collision.canonicalSlug}).`)
      }
      const nextStatus = asPubStatus(payload.publicationStatus, 'ready_to_publish')
      const record: EditorialClubOverride = {
        canonicalSlug: slug,
        officialName,
        shortName,
        city: String(payload.city ?? existingOv?.city ?? existingBase?.city ?? '').trim(),
        stadium: String(payload.stadium ?? existingOv?.stadium ?? existingBase?.stadium ?? '').trim(),
        primaryColor: clampHexColor(payload.primaryColor, existingOv?.primaryColor ?? '#0EA652'),
        secondaryColor: clampHexColor(payload.secondaryColor, existingOv?.secondaryColor ?? '#141715'),
        description: String(payload.description ?? existingOv?.description ?? '').trim(),
        logoUrl: existingOv?.logoUrl ?? null,
        logoVersion: existingOv?.logoVersion ?? 1,
        coverUrl: existingOv?.coverUrl ?? null,
        isActive: payload.isActive !== false,
        isCustom: !existingBase,
        publicationStatus: nextStatus === 'published' ? 'ready_to_publish' : nextStatus,
        updatedAt: now,
        updatedBy: actorLabel,
      }
      if (existingOv) {
        const before = { ...existingOv }
        Object.assign(existingOv, record)
        pushAudit('update_club', 'club', slug, before, { ...record }, String(payload.justification ?? 'Mise à jour éditoriale club'))
      } else {
        overlay.clubs.push(record)
        pushAudit('create_club', 'club', slug, null, { ...record }, String(payload.justification ?? 'Création brouillon club'))
      }
      message = `Club « ${record.officialName} » enregistré (${record.publicationStatus}). Cliquez sur « Publier sur ONZE CI » pour diffuser.`
      extra = { canonicalSlug: slug }
      break
    }

    case 'delete_club': {
      const slug = String(payload.canonicalSlug ?? '').trim()
      const isBase = store.clubs.some((c) => c.canonicalSlug === slug)
      if (isBase) {
        throw new GovernanceError(409, 'Impossible de supprimer un club canonique historique. Désactivez-le plutôt.')
      }
      const hasDeps =
        overlay.players.some((p) => p.clubSlug === slug) ||
        overlay.matches.some((m) => m.homeSlug === slug || m.awaySlug === slug) ||
        store.matches.some((m) => m.homeSlug === slug || m.awaySlug === slug)
      if (hasDeps) {
        throw new GovernanceError(409, 'Suppression bloquée : ce club est lié à des joueurs ou des matchs.')
      }
      const idx = overlay.clubs.findIndex((c) => c.canonicalSlug === slug)
      if (idx === -1) {
        throw new GovernanceError(404, 'Club personnalisé introuvable.')
      }
      const removed = overlay.clubs.splice(idx, 1)[0]
      pushAudit('delete_club', 'club', slug, { ...removed }, null, String(payload.justification ?? 'Suppression club sans dépendance'))
      message = `Club personnalisé « ${removed.officialName} » supprimé.`
      break
    }

    case 'upsert_player': {
      const fullName = String(payload.fullName ?? '').trim()
      const clubSlug = String(payload.clubSlug ?? '').trim()
      if (fullName.length < 2 || !clubSlug) {
        throw new GovernanceError(400, 'Nom complet du joueur et club associé requis.')
      }
      const mergedClubs = mergeClubsWithOverlay(store.clubs, overlay)
      const club = mergedClubs.find((c) => c.canonicalSlug === clubSlug)
      if (!club) {
        throw new GovernanceError(404, `Club inconnu : ${clubSlug}.`)
      }
      const validGroups = new Set(['Gardiens', 'Défenseurs', 'Milieux', 'Attaquants'])
      const positionGroup = validGroups.has(String(payload.positionGroup))
        ? (String(payload.positionGroup) as EditorialPlayerOverride['positionGroup'])
        : 'Milieux'
      const slug = normalizeSlug(String(payload.slug ?? fullName))
      const id = String(payload.id ?? `pl-${slug}`).trim()
      const existing = overlay.players.find((p) => p.id === id)
      const isBase = store.players.some((p) => p.id === id)
      const rawStats = (payload.seasonStats && typeof payload.seasonStats === 'object'
        ? (payload.seasonStats as Record<string, unknown>)
        : {}) as Record<string, unknown>
      const optNum = (v: unknown) => (v === '' || v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null)
      const nextStatus = asPubStatus(payload.publicationStatus, 'ready_to_publish')

      const record: EditorialPlayerOverride = {
        id,
        slug,
        season: String(payload.season ?? store.season),
        fullName,
        clubSlug: club.canonicalSlug,
        clubName: club.officialName,
        positionGroup,
        positionCode: String(payload.positionCode ?? existing?.positionCode ?? positionGroup.slice(0, 3).toUpperCase()).trim(),
        shirtNumber: optNum(payload.shirtNumber),
        nationality: String(payload.nationality ?? existing?.nationality ?? '').trim() || null,
        dateOfBirth: String(payload.dateOfBirth ?? existing?.dateOfBirth ?? '').trim() || null,
        age: optNum(payload.age ?? existing?.age),
        biography: String(payload.biography ?? '').trim() || null,
        height: String(payload.height ?? existing?.height ?? '').trim() || null,
        weight: String(payload.weight ?? existing?.weight ?? '').trim() || null,
        preferredFoot: String(payload.preferredFoot ?? '').trim() || null,
        portraitUrl: existing?.portraitUrl ?? null,
        photoVersion: existing?.photoVersion ?? 1,
        photoCrop: existing?.photoCrop ?? null,
        ...(existing?.clubTransferHistory ? { clubTransferHistory: existing.clubTransferHistory } : {}),
        seasonStats: {
          appearances: optNum(rawStats.appearances ?? existing?.seasonStats.appearances),
          starts: optNum(rawStats.starts ?? existing?.seasonStats.starts),
          minutes: optNum(rawStats.minutes ?? existing?.seasonStats.minutes),
          goals: optNum(rawStats.goals ?? existing?.seasonStats.goals),
          assists: optNum(rawStats.assists ?? existing?.seasonStats.assists),
          yellowCards: optNum(rawStats.yellowCards ?? existing?.seasonStats.yellowCards),
          redCards: optNum(rawStats.redCards ?? existing?.seasonStats.redCards),
          saves: optNum(rawStats.saves ?? existing?.seasonStats.saves),
          goalsConceded: optNum(rawStats.goalsConceded ?? existing?.seasonStats.goalsConceded),
          cleanSheets: optNum(rawStats.cleanSheets ?? existing?.seasonStats.cleanSheets),
          shotsOnTargetFaced: optNum(rawStats.shotsOnTargetFaced ?? existing?.seasonStats.shotsOnTargetFaced),
        },
        verifiedStats: Boolean(payload.verifiedStats),
        source: String(payload.source ?? 'manual_admin'),
        isCustom: !isBase,
        publicationStatus: nextStatus === 'published' ? 'ready_to_publish' : nextStatus,
        updatedAt: now,
        updatedBy: actorLabel,
      }
      if (existing) {
        const before = { ...existing }
        Object.assign(existing, record)
        pushAudit('update_player', 'player', id, before, { ...record }, String(payload.justification ?? 'Mise à jour fiche joueur'))
      } else {
        overlay.players.push(record)
        pushAudit('create_player', 'player', id, null, { ...record }, String(payload.justification ?? 'Création fiche joueur'))
      }
      message = `Joueur « ${record.fullName} » enregistré (${record.publicationStatus}).`
      extra = { playerId: id }
      break
    }

    case 'upsert_match': {
      const homeSlug = String(payload.homeSlug ?? '').trim()
      const awaySlug = String(payload.awaySlug ?? '').trim()
      const matchday = Number(payload.matchday ?? 1)
      if (!homeSlug || !awaySlug || homeSlug === awaySlug) {
        throw new GovernanceError(400, 'Deux clubs distincts sont obligatoires pour un match.')
      }
      if (!Number.isInteger(matchday) || matchday < 1 || matchday > 50) {
        throw new GovernanceError(400, 'Numéro de journée invalide (1 à 50).')
      }
      const existingBase = store.matches.find(
        (m) => m.id === String(payload.id ?? '') || m.dedupeKey === String(payload.dedupeKey ?? ''),
      )
      if (existingBase?.phase317Protected) {
        throw new GovernanceError(409, existingBase.protectionNotice ?? 'Match protégé par un invariant éditorial.')
      }
      const mergedClubs = mergeClubsWithOverlay(store.clubs, overlay)
      const homeClub = mergedClubs.find((c) => c.canonicalSlug === homeSlug)
      const awayClub = mergedClubs.find((c) => c.canonicalSlug === awaySlug)
      if (!homeClub || !awayClub) {
        throw new GovernanceError(404, 'Club domicile ou extérieur introuvable.')
      }
      const season = String(payload.season ?? store.season)
      const dedupeKey =
        existingBase?.dedupeKey ??
        `match:${season}:j${matchday}:${homeClub.canonicalSlug}-vs-${awayClub.canonicalSlug}`
      const id = String(payload.id ?? existingBase?.id ?? `m-ed-${crypto.randomUUID().slice(0, 8)}`)
      const optScore = (v: unknown) => {
        if (v === '' || v === null || v === undefined) return null
        const n = Number(v)
        if (!Number.isInteger(n) || n < 0 || n > 30) {
          throw new GovernanceError(400, 'Score invalide (entier entre 0 et 30).')
        }
        return n
      }
      const nextStatus = asPubStatus(payload.publicationStatus, 'ready_to_publish')
      const record: EditorialMatchOverride = {
        id,
        season,
        matchday,
        dedupeKey,
        homeSlug: homeClub.canonicalSlug,
        homeName: homeClub.officialName,
        awaySlug: awayClub.canonicalSlug,
        awayName: awayClub.officialName,
        kickoffLabel: String(payload.kickoffLabel ?? '').trim() || 'À programmer',
        venue: String(payload.venue ?? homeClub.stadium).trim(),
        status: String(payload.status ?? 'scheduled').trim(),
        homeScore: optScore(payload.homeScore),
        awayScore: optScore(payload.awayScore),
        statsJson:
          payload.statsJson && typeof payload.statsJson === 'object'
            ? (payload.statsJson as Record<string, unknown>)
            : null,
        notes: String(payload.notes ?? '').trim() || null,
        source: String(payload.source ?? 'manual_admin'),
        isCustom: !existingBase,
        publicationStatus: nextStatus === 'published' ? 'ready_to_publish' : nextStatus,
        updatedAt: now,
        updatedBy: actorLabel,
      }
      const existingOv = overlay.matches.find((m) => m.id === id || m.dedupeKey === dedupeKey)
      if (existingOv) {
        const before = { ...existingOv }
        Object.assign(existingOv, record)
        pushAudit('update_match', 'match', id, before, { ...record }, String(payload.justification ?? 'Mise à jour éditoriale match'))
      } else {
        overlay.matches.push(record)
        pushAudit('create_match', 'match', id, null, { ...record }, String(payload.justification ?? 'Création brouillon match'))
      }
      message = `Match J${record.matchday} (${record.homeName} – ${record.awayName}) enregistré (${record.publicationStatus}).`
      extra = { matchId: id }
      break
    }

    case 'upsert_standing': {
      const clubSlug = String(payload.clubSlug ?? '').trim()
      const mergedClubs = mergeClubsWithOverlay(store.clubs, overlay)
      const club = mergedClubs.find((c) => c.canonicalSlug === clubSlug)
      if (!club) {
        throw new GovernanceError(404, `Club inconnu : ${clubSlug}.`)
      }
      const played = Number(payload.played ?? 0)
      const won = Number(payload.won ?? 0)
      const drawn = Number(payload.drawn ?? 0)
      const lost = Number(payload.lost ?? 0)
      const goalsFor = Number(payload.goalsFor ?? 0)
      const goalsAgainst = Number(payload.goalsAgainst ?? 0)
      const points = Number(payload.points ?? won * 3 + drawn)
      const rank = Number(payload.rank ?? 1)
      if (!isStandingMathValid({ played, won, drawn, lost, points })) {
        throw new GovernanceError(400, 'Classement incohérent : vérifier V+N+D = J et 3V+N = Points.')
      }
      const season = String(payload.season ?? store.season)
      const id = String(payload.id ?? `st-${season}-${clubSlug}`)
      const nextStatus = asPubStatus(payload.publicationStatus, 'ready_to_publish')
      const entry: AdminStandingItem = {
        id,
        season,
        clubSlug,
        clubName: club.officialName,
        rank,
        played,
        won,
        drawn,
        lost,
        goalsFor,
        goalsAgainst,
        points,
        source: String(payload.source ?? 'manual_admin'),
        validationStatus: nextStatus === 'rejected' ? 'rejected' : 'validated',
        publicationStatus: nextStatus === 'published' ? 'ready_to_publish' : nextStatus,
        updatedAt: now,
      }
      const existing = overlay.standings.find((s) => s.id === id)
      if (existing) {
        const before = { ...existing }
        Object.assign(existing, entry)
        pushAudit('update_standing', 'standing', id, before, { ...entry }, String(payload.justification ?? 'Mise à jour classement'))
      } else {
        overlay.standings.push(entry)
        pushAudit('create_standing', 'standing', id, null, { ...entry }, String(payload.justification ?? 'Ajout ligne classement'))
      }
      overlay.standings.sort((a, b) => a.rank - b.rank || b.points - a.points)
      message = `Classement ${club.officialName} enregistré (${points} pts, ${entry.publicationStatus}).`
      break
    }

    case 'upsert_stat': {
      const entityName = String(payload.entityName ?? '').trim()
      const metricLabel = String(payload.metricLabel ?? '').trim()
      const metricValue = Number(payload.metricValue)
      if (!entityName || !metricLabel || !Number.isFinite(metricValue)) {
        throw new GovernanceError(400, 'Entité, libellé de statistique et valeur numérique valides requis.')
      }
      const id = String(payload.id ?? `stat-${crypto.randomUUID().slice(0, 8)}`)
      const validCats = new Set(['scorer', 'assist', 'decisive', 'rating', 'match_stat', 'team_stat'])
      const category = (validCats.has(String(payload.category))
        ? String(payload.category)
        : 'scorer') as AdminStatEntryItem['category']
      const validETypes = new Set(['player', 'club', 'match'])
      const entityType = (validETypes.has(String(payload.entityType))
        ? String(payload.entityType)
        : 'player') as AdminStatEntryItem['entityType']
      const nextStatus = asPubStatus(payload.publicationStatus, 'pending')
      const entry: AdminStatEntryItem = {
        id,
        season: String(payload.season ?? store.season),
        category,
        entityType,
        entityId: String(payload.entityId ?? normalizeSlug(entityName)),
        entityName,
        clubSlug: String(payload.clubSlug ?? '').trim(),
        metricLabel,
        metricValue,
        verified: Boolean(payload.verified),
        source: String(payload.source ?? 'manual_admin'),
        note: String(payload.note ?? '').trim(),
        publicationStatus: nextStatus === 'published' ? 'ready_to_publish' : nextStatus,
        updatedAt: now,
      }
      const existing = overlay.statsEntries.find((s) => s.id === id)
      if (existing) {
        const before = { ...existing }
        Object.assign(existing, entry)
        pushAudit('update_stat', 'stat', id, before, { ...entry }, String(payload.justification ?? 'Mise à jour statistique'))
      } else {
        overlay.statsEntries.unshift(entry)
        pushAudit('create_stat', 'stat', id, null, { ...entry }, String(payload.justification ?? 'Ajout statistique'))
      }
      message = `Statistique « ${entityName} — ${metricLabel}: ${metricValue} » enregistrée (${entry.verified ? 'vérifiée' : 'non vérifiée'}).`
      break
    }

    case 'update_media_meta': {
      const assetId = String(payload.assetId ?? '').trim()
      const asset = overlay.mediaAssets.find((m) => m.id === assetId && !m.archived)
      if (!asset) {
        throw new GovernanceError(404, 'Média introuvable.')
      }
      if (typeof payload.altText === 'string') asset.altText = payload.altText.trim()
      if (typeof payload.credit === 'string') asset.credit = payload.credit.trim()
      if (payload.cropHint && typeof payload.cropHint === 'object') {
        const c = payload.cropHint as Record<string, unknown>
        asset.cropHint = {
          x: Math.min(100, Math.max(0, Math.round(Number(c.x ?? 50)))),
          y: Math.min(100, Math.max(0, Math.round(Number(c.y ?? 50)))),
          zoom: Math.min(3, Math.max(1, Number(Number(c.zoom ?? 1).toFixed(2)))),
        }
      }
      if (typeof payload.publicationStatus === 'string') {
        const nextSt = asPubStatus(payload.publicationStatus, asset.publicationStatus)
        asset.publicationStatus = nextSt === 'published' ? 'ready_to_publish' : nextSt
      }
      pushAudit('update_media_meta', 'media_asset', assetId, null, { altText: asset.altText, cropHint: asset.cropHint, status: asset.publicationStatus }, 'Ajustement recadrage/métadonnées média')
      message = 'Métadonnées et recadrage du média enregistrés.'
      break
    }

    case 'update_settings': {
      const before = { ...overlay.settings }
      overlay.settings.gsaCollectorEnabled = Boolean(payload.gsaCollectorEnabled)
      if (typeof payload.defaultCacheTtlSeconds === 'number') {
        overlay.settings.defaultCacheTtlSeconds = Math.min(3600, Math.max(30, Math.round(payload.defaultCacheTtlSeconds)))
      }
      if (typeof payload.sofascoreAuthorizationRef === 'string') {
        overlay.settings.sofascoreAuthorizationRef = payload.sofascoreAuthorizationRef.trim() || null
      }
      // Hard invariants always enforced
      overlay.settings.liveMatchEnabled = false
      overlay.settings.autoPublishEnabled = false
      overlay.settings.sofascoreAutoCollectEnabled = false
      overlay.settings.svgSanitizationStrict = true
      pushAudit('update_settings', 'settings', 'global', before, { ...overlay.settings }, 'Mise à jour des paramètres opérationnels')
      message = 'Paramètres enregistrés (live_match, auto-publication et SofaScore auto-collect restent désactivés).'
      break
    }

    case 'promote_validated_staging': {
      const promotionResult = promoteValidatedGovernanceToOverlay({
        store,
        overlay,
        actor,
        season: typeof payload.season === 'string' ? payload.season : store.season,
      })
      extra = { promotionResult }
      const totalPromoted = promotionResult.promotedIds.length
      message =
        totalPromoted > 0
          ? `${totalPromoted} entité(s) STAGING validée(s) importée(s) en brouillon prêt à publier (${promotionResult.promotedCounts.clubs} clubs, ${promotionResult.promotedCounts.matches} matchs, ${promotionResult.promotedCounts.standings} classements, ${promotionResult.promotedCounts.players} joueurs).`
          : 'Aucune nouvelle entité STAGING validée à importer (les éléments validés sont déjà en brouillon ou publiés).'
      break
    }

    case 'simulate_publication': {
      const selectedEntityIds = Array.isArray(payload.selectedEntityIds)
        ? payload.selectedEntityIds.map(String)
        : undefined
      const simulation = evaluatePublicationSimulation({
        store,
        overlay,
        actor,
        selectedEntityIds,
        environmentMode,
      })
      extra = { publicationSimulation: simulation }
      message = simulation.canPublish
        ? `Simulation réussie : ${simulation.readyIds.length} élément(s) prêt(s) à publier sur ONZE CI.`
        : `Simulation : ${simulation.readyIds.length} élément(s) prêt(s) — vérification ou sélection requise.`
      return { message, extra, dirty: false }
    }

    case 'publish_to_onze_ci': {
      if (payload.confirmed !== true) {
        throw new GovernanceError(400, 'Confirmation explicite requise avant de publier sur ONZE CI.')
      }
      const selectedEntityIds = Array.isArray(payload.selectedEntityIds)
        ? payload.selectedEntityIds.map(String)
        : undefined
      const justification = String(payload.justification ?? 'Publication globale validée depuis /administration').trim()
      const { batch, simulation } = applyPublicationBatch({
        store,
        overlay,
        actor,
        selectedEntityIds,
        justification,
        environmentMode,
      })
      extra = { publicationBatch: batch, publicationSimulation: simulation }
      message = batch.summary
      break
    }

    case 'rollback_publication': {
      const batchId = String(payload.batchId ?? '').trim()
      const target = overlay.publications.find((b) => b.id === batchId)
      if (!target) {
        throw new GovernanceError(404, 'Lot de publication introuvable.')
      }
      let reverted = 0
      for (const key of target.publishedIds) {
        const [kind, rawId] = key.split(':', 2)
        if (kind === 'club') {
          const c = overlay.clubs.find((x) => x.canonicalSlug === rawId)
          if (c && c.publicationStatus === 'published') {
            c.publicationStatus = 'ready_to_publish'
            reverted += 1
          }
        } else if (kind === 'player') {
          const p = overlay.players.find((x) => x.id === rawId)
          if (p && p.publicationStatus === 'published') {
            p.publicationStatus = 'ready_to_publish'
            reverted += 1
          }
        } else if (kind === 'match') {
          const m = overlay.matches.find((x) => x.id === rawId)
          if (m && m.publicationStatus === 'published') {
            m.publicationStatus = 'ready_to_publish'
            reverted += 1
          }
        } else if (kind === 'standing') {
          const s = overlay.standings.find((x) => x.id === rawId)
          if (s && s.publicationStatus === 'published') {
            s.publicationStatus = 'ready_to_publish'
            reverted += 1
          }
        } else if (kind === 'stat') {
          const st = overlay.statsEntries.find((x) => x.id === rawId)
          if (st && st.publicationStatus === 'published') {
            st.publicationStatus = 'ready_to_publish'
            reverted += 1
          }
        } else if (kind === 'media') {
          const med = overlay.mediaAssets.find((x) => x.id === rawId)
          if (med && med.publicationStatus === 'published') {
            med.publicationStatus = 'ready_to_publish'
            med.visibility = 'draft'
            for (const c of overlay.clubs) {
              if (c.logoUrl?.includes(med.id)) c.logoUrl = null
              if (c.coverUrl?.includes(med.id)) c.coverUrl = null
            }
            for (const p of overlay.players) {
              if (p.portraitUrl?.includes(med.id)) p.portraitUrl = null
            }
            reverted += 1
          }
        }
      }
      const tags = bumpCacheTags(overlay, ['home', 'clubs', 'players', 'matches', 'standings', 'stats', 'media', 'search'])
      pushAudit('rollback_publication', 'publication', batchId, { publishedIds: target.publishedIds }, { reverted, cacheTagsInvalidated: tags }, String(payload.justification ?? 'Retour arrière publication'))
      message = `Retour arrière effectué : ${reverted} élément(s) repassé(s) en brouillon prêt à publier (cache #${overlay.cacheVersion}).`
      break
    }

    default:
      throw new GovernanceError(400, `Action éditoriale inconnue : ${action}.`)
  }

  return { message, extra, dirty: true }
}

export function executeEditorialAction(params: {
  payload: Record<string, unknown>
  actor: AdminActor
  store: GovernanceStore
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
  sourceEnv?: NodeJS.ProcessEnv
}): {
  message: string
  extra?: Record<string, unknown>
} {
  const sourceEnv = params.sourceEnv ?? process.env
  const overlay = loadEditorialOverlay(sourceEnv)
  const result = applyEditorialActionToOverlay({
    overlay,
    payload: params.payload,
    actor: params.actor,
    store: params.store,
    environmentMode: params.environmentMode,
  })
  if (result.dirty) {
    saveEditorialOverlay(overlay, sourceEnv)
  }
  return { message: result.message, extra: result.extra }
}

export async function executeEditorialActionAsync(params: {
  payload: Record<string, unknown>
  actor: AdminActor
  store: GovernanceStore
  environmentMode: 'local_sandbox_non_destructive' | 'staging_supabase'
  sourceEnv?: NodeJS.ProcessEnv
}): Promise<{
  message: string
  extra?: Record<string, unknown>
}> {
  const sourceEnv = params.sourceEnv ?? process.env
  const overlay = await loadEditorialOverlayAsync(sourceEnv)
  const result = applyEditorialActionToOverlay({
    overlay,
    payload: params.payload,
    actor: params.actor,
    store: params.store,
    environmentMode: params.environmentMode,
  })
  if (result.dirty) {
    await saveEditorialOverlayAsync(overlay, {
      actor: params.actor,
      store: params.store,
      sourceEnv,
    })
  }
  return { message: result.message, extra: result.extra }
}
