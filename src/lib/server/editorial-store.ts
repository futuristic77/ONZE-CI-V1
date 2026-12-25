import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type {
  AdminMediaAssetItem,
  AdminSettingsConfig,
  AdminStandingItem,
  AdminStatEntryItem,
  CanonicalClubItem,
  PublicationBatchItem,
  PublicationWorkflowStatus,
  SourceRegistryItem,
} from '../admin-types.ts'
import type { GovernanceStore } from './governance/repository.ts'

export type EditorialCacheTag =
  | 'home'
  | 'matches'
  | 'clubs'
  | 'players'
  | 'standings'
  | 'stats'
  | 'media'
  | 'search'

export interface EditorialClubOverride {
  canonicalSlug: string
  officialName: string
  shortName: string
  city: string
  stadium: string
  primaryColor: string
  secondaryColor: string
  description: string
  logoUrl: string | null
  logoVersion: number
  coverUrl: string | null
  isActive: boolean
  isCustom: boolean
  publicationStatus: PublicationWorkflowStatus
  updatedAt: string
  updatedBy: string
}

export interface EditorialPlayerOverride {
  id: string
  slug: string
  season: string
  fullName: string
  clubSlug: string
  clubName: string
  positionGroup: 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'
  positionCode: string
  shirtNumber: number | null
  nationality: string | null
  dateOfBirth?: string | null
  age?: number | null
  biography: string | null
  height: string | null
  weight?: string | null
  preferredFoot: string | null
  portraitUrl: string | null
  photoVersion: number
  photoCrop: { x: number; y: number; zoom: number } | null
  clubTransferHistory?: Array<{
    fromClubSlug: string
    fromClubName: string
    toClubSlug: string
    toClubName: string
    season: string
    recordedAt: string
    note: string
  }>
  seasonStats: {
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
  verifiedStats: boolean
  source: string
  isCustom: boolean
  publicationStatus: PublicationWorkflowStatus
  updatedAt: string
  updatedBy: string
}

export interface EditorialMatchOverride {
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
  statsJson: Record<string, unknown> | null
  notes: string | null
  source: string
  isCustom: boolean
  publicationStatus: PublicationWorkflowStatus
  updatedAt: string
  updatedBy: string
}

export interface EditorialOverlayAuditEntry {
  id: string
  createdAt: string
  actorId: string
  actorEmail: string | null
  action: string
  targetType: string
  targetId: string
  beforeState: Record<string, unknown> | null
  afterState: Record<string, unknown> | null
  justification: string
}

export interface EditorialOverlayStore {
  version: number
  cacheVersion: number
  cacheTags: Record<EditorialCacheTag, number>
  clubs: EditorialClubOverride[]
  players: EditorialPlayerOverride[]
  matches: EditorialMatchOverride[]
  standings: AdminStandingItem[]
  statsEntries: AdminStatEntryItem[]
  mediaAssets: AdminMediaAssetItem[]
  publications: PublicationBatchItem[]
  auditTrail: EditorialOverlayAuditEntry[]
  settings: AdminSettingsConfig
}

const DEFAULT_TAGS: Record<EditorialCacheTag, number> = {
  home: 1,
  matches: 1,
  clubs: 1,
  players: 1,
  standings: 1,
  stats: 1,
  media: 1,
  search: 1,
}

export function createEmptyEditorialOverlay(season = '2026-2027'): EditorialOverlayStore {
  return {
    version: 1,
    cacheVersion: 1,
    cacheTags: { ...DEFAULT_TAGS },
    clubs: [],
    players: [],
    matches: [],
    standings: [],
    statsEntries: [],
    mediaAssets: [],
    publications: [],
    auditTrail: [],
    settings: {
      season,
      liveMatchEnabled: false,
      autoPublishEnabled: false,
      gsaCollectorEnabled: true,
      sofascoreAutoCollectEnabled: false,
      sofascoreAuthorizationRef: null,
      defaultCacheTtlSeconds: 300,
      maxUploadBytes: 5 * 1024 * 1024,
      svgSanitizationStrict: true,
      defaultBucketName: 'onze-ci-media',
    },
  }
}

export function resolveEditorialOverlayPath(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const custom = (sourceEnv.ONZE_EDITORIAL_STORE_PATH ?? '').trim()
  if (custom) {
    return path.resolve(custom)
  }
  return path.join(os.tmpdir(), 'onze-ci-editorial-phase332', 'editorial-overlay.json')
}

export function resolveLocalMediaRootDir(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const custom = (sourceEnv.ONZE_MEDIA_STORE_DIR ?? '').trim()
  if (custom) {
    return path.resolve(custom)
  }
  return path.join(os.tmpdir(), 'onze-ci-editorial-phase332', 'media')
}

export function loadEditorialOverlay(sourceEnv: NodeJS.ProcessEnv = process.env): EditorialOverlayStore {
  const filePath = resolveEditorialOverlayPath(sourceEnv)
  if (!fs.existsSync(filePath)) {
    return createEmptyEditorialOverlay()
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<EditorialOverlayStore>
    const base = createEmptyEditorialOverlay(raw.settings?.season ?? '2026-2027')
    return {
      ...base,
      ...raw,
      cacheTags: { ...DEFAULT_TAGS, ...(raw.cacheTags ?? {}) },
      clubs: Array.isArray(raw.clubs) ? raw.clubs : [],
      players: Array.isArray(raw.players) ? raw.players : [],
      matches: Array.isArray(raw.matches) ? raw.matches : [],
      standings: Array.isArray(raw.standings) ? raw.standings : [],
      statsEntries: Array.isArray(raw.statsEntries) ? raw.statsEntries : [],
      mediaAssets: Array.isArray(raw.mediaAssets) ? raw.mediaAssets : [],
      publications: Array.isArray(raw.publications) ? raw.publications : [],
      auditTrail: Array.isArray(raw.auditTrail) ? raw.auditTrail : [],
      settings: {
        ...base.settings,
        ...(raw.settings ?? {}),
        // Hard safety invariants: never allow auto-enabling live/auto-publish/sofascore/loose SVG via JSON edit.
        liveMatchEnabled: false,
        autoPublishEnabled: false,
        sofascoreAutoCollectEnabled: false,
        svgSanitizationStrict: true,
      },
    }
  } catch {
    return createEmptyEditorialOverlay()
  }
}

export function saveEditorialOverlay(
  overlay: EditorialOverlayStore,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): void {
  const filePath = resolveEditorialOverlayPath(sourceEnv)
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true })
  const tmpPath = `${filePath}.${crypto.randomUUID().slice(0, 8)}.tmp`
  fs.writeFileSync(tmpPath, JSON.stringify(overlay, null, 2), 'utf-8')
  fs.renameSync(tmpPath, filePath)
}

export function bumpCacheTags(
  overlay: EditorialOverlayStore,
  tags: EditorialCacheTag[],
): EditorialCacheTag[] {
  const uniqueTags = Array.from(new Set(tags))
  if (uniqueTags.length === 0) return []
  overlay.cacheVersion = (overlay.cacheVersion || 1) + 1
  for (const tag of uniqueTags) {
    overlay.cacheTags[tag] = (overlay.cacheTags[tag] || 1) + 1
  }
  return uniqueTags
}

export function buildSourceRegistry(
  store: GovernanceStore,
  overlay: EditorialOverlayStore,
): SourceRegistryItem[] {
  const bySource = new Map(store.sources.map((s) => [s.source, s]))
  const now = new Date().toISOString()

  const mapEntry = (
    id: string,
    defaults: Omit<
      SourceRegistryItem,
      | 'lastCollectedAt'
      | 'lastSuccessAt'
      | 'freshnessStatus'
      | 'recordsCount'
      | 'errorsCount'
      | 'lastDurationMs'
      | 'lastHttpStatus'
      | 'changeHistory'
    >,
  ): SourceRegistryItem => {
    const live = bySource.get(id)
    const collectedAt = live?.lastCollectedAt || null
    const history: Array<{ at: string; summary: string }> = []
    if (collectedAt) {
      history.push({
        at: collectedAt,
        summary: `Statut : ${live?.healthStatus ?? 'inconnu'} · ${live?.collectedCount ?? live?.observationsCount ?? 0} relevé(s) · HTTP ${live?.lastHttpStatus ?? '—'}`,
      })
    }
    return {
      ...defaults,
      lastCollectedAt: collectedAt,
      lastSuccessAt: live?.lastSuccessAt ?? (live?.healthStatus === 'healthy' ? collectedAt : null),
      freshnessStatus: live?.freshnessStatus ?? 'unknown',
      recordsCount: live?.collectedCount ?? live?.observationsCount ?? 0,
      errorsCount: live?.errorsCount ?? 0,
      lastDurationMs: live?.lastDurationMs ?? null,
      lastHttpStatus: live?.lastHttpStatus ?? null,
      changeHistory: history,
    }
  }

  const gsaEntry = mapEntry('gsa', {
    id: 'gsa',
    name: 'Global Sports Archive · LONACI Ligue 1',
    referenceUrl:
      'https://globalsportsarchive.com/en/soccer/competition/lonaci-ligue-1-2026-2027/81742',
    collectionType: 'html_scraper',
    authorizationStatus: 'authorized_robots',
    autoCollectEnabled: overlay.settings.gsaCollectorEnabled,
    robotsAllowed: true,
    accessibleCategories: [
      'Calendrier (journée courante)',
      'Résultats & scores',
      'Classement général',
      'Clubs (noms factuels)',
      'Meilleurs buteurs',
      'Métadonnées saison',
    ],
    authorityWeight: 0.84,
    note:
      'Collecteur HTML public respectant robots.txt (HTTP 200). Aucun logo ni photo tiers copié. Statistiques détaillées par joueur à vérifier auprès des clubs officiels.',
  })
  if (gsaEntry.changeHistory.length === 0) {
    gsaEntry.changeHistory.push({
      at: now,
      summary: 'Audit initial robots.txt HTTP 200 (Allow: /). Extraction HTML vérifiée : 16 lignes classement, 8 matchs J10, 10 buteurs.',
    })
  }

  return [
    mapEntry('10namic', {
      id: '10namic',
      name: '10NAMIC · Hub Ligue 1',
      referenceUrl: 'https://10namic.ci/competitions/ligue-1',
      collectionType: 'html_scraper',
      authorizationStatus: 'authorized_robots',
      autoCollectEnabled: true,
      robotsAllowed: true,
      accessibleCategories: ['Calendrier', 'Résultats & scores', 'Classement', 'Horaires'],
      authorityWeight: 0.9,
      note: 'Source ligue principale gratuite (0 FCFA).',
    }),
    mapEntry('afad', {
      id: 'afad',
      name: 'AFAD Plateau · Portail & Effectif',
      referenceUrl: 'https://afad.ci/',
      collectionType: 'html_scraper',
      authorizationStatus: 'authorized_robots',
      autoCollectEnabled: true,
      robotsAllowed: true,
      accessibleCategories: ['Classement Ligue 1', 'Résultats club', 'Effectif AFAD'],
      authorityWeight: 0.8,
      note: 'Autorité prioritaire (0.95) sur l’effectif AFAD Plateau.',
    }),
    mapEntry('asec', {
      id: 'asec',
      name: 'ASEC Mimosas · Saison & Effectif',
      referenceUrl: 'https://www.asec.ci/season/ranking',
      collectionType: 'html_scraper',
      authorizationStatus: 'authorized_robots',
      autoCollectEnabled: true,
      robotsAllowed: true,
      accessibleCategories: ['Classement', 'Résultats', 'Effectif ASEC'],
      authorityWeight: 0.8,
      note: 'Autorité prioritaire (0.95) sur l’effectif ASEC Mimosas (contrôle saison strict).',
    }),
    gsaEntry,
    {
      id: 'sofascore',
      name: 'SofaScore · Référence externe manuelle',
      referenceUrl:
        'https://www.sofascore.com/fr/football/tournament/ivory-coast/ligue-1/1211#id:104331',
      collectionType: 'manual_reference',
      authorizationStatus: 'pending_authorization',
      autoCollectEnabled: false,
      robotsAllowed: false,
      accessibleCategories: [],
      authorityWeight: 0.0,
      lastCollectedAt: null,
      lastSuccessAt: null,
      freshnessStatus: 'unknown',
      recordsCount: 0,
      errorsCount: 0,
      lastDurationMs: null,
      lastHttpStatus: 403,
      changeHistory: [
        {
          at: now,
          summary:
            'robots.txt HTTP 403 constaté. Maintenu en mode référence manuelle uniquement (zéro collecte automatique, zéro contournement).',
        },
      ],
      note:
        'Référence manuelle uniquement tant qu’aucune autorisation écrite n’est obtenue. Activation configurable sans réécriture si autorisé ultérieurement.',
    },
    mapEntry('fifciv', {
      id: 'fifciv',
      name: 'FIFCIV · Site fédéral',
      referenceUrl: 'https://www.fifciv.com/',
      collectionType: 'html_scraper',
      authorizationStatus: 'blocked_fail_closed',
      autoCollectEnabled: false,
      robotsAllowed: false,
      accessibleCategories: [],
      authorityWeight: 0.0,
      note: 'Fail-closed strict (HTTP 403 / robots.txt indisponible). Aucun contournement.',
    }),
    {
      id: 'api_football',
      name: 'API-Football · Exclu',
      referenceUrl: 'https://v3.football.api-sports.io',
      collectionType: 'api_control',
      authorizationStatus: 'excluded',
      autoCollectEnabled: false,
      robotsAllowed: false,
      accessibleCategories: [],
      authorityWeight: 0.0,
      lastCollectedAt: null,
      lastSuccessAt: null,
      freshnessStatus: 'unknown',
      recordsCount: 0,
      errorsCount: 0,
      lastDurationMs: null,
      lastHttpStatus: null,
      changeHistory: [],
      note: 'Totalement exclu (budget 0 FCFA). Aucune modification ni appel API.',
    },
  ]
}

export function mergeClubsWithOverlay(
  baseClubs: CanonicalClubItem[],
  overlay: EditorialOverlayStore,
): CanonicalClubItem[] {
  const bySlug = new Map<string, CanonicalClubItem>()
  for (const c of baseClubs) {
    bySlug.set(c.canonicalSlug, {
      ...c,
      publicationStatus: c.publicationStatus ?? 'validated',
      logoVersion: c.logoVersion ?? 1,
    })
  }
  for (const o of overlay.clubs) {
    const existing = bySlug.get(o.canonicalSlug)
    bySlug.set(o.canonicalSlug, {
      canonicalSlug: o.canonicalSlug,
      officialName: o.officialName,
      shortName: o.shortName,
      city: o.city,
      stadium: o.stadium,
      isActive: o.isActive,
      primaryColor: o.primaryColor,
      secondaryColor: o.secondaryColor,
      logoUrl: o.logoUrl,
      logoVersion: o.logoVersion,
      coverUrl: o.coverUrl,
      description: o.description,
      publicationStatus: o.publicationStatus,
      ...(existing ? {} : {}),
    })
  }
  return Array.from(bySlug.values()).sort((a, b) =>
    a.officialName.localeCompare(b.officialName, 'fr'),
  )
}
