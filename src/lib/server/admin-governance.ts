import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type {
  AdminAuditEntry,
  AdminGovernanceState,
  AdminMatchItem,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AnomalyProposalItem,
  CanonicalClubItem,
  ClubAliasItem,
  MatchArbitrationAction,
} from '../admin-types.ts'
import type { AdminActor } from './admin-auth.ts'
import {
  buildPythonChildEnv,
  redactSecrets,
  runReadOnlyStagingCheck,
  runStagingPipelineFromServer,
} from './python-scraper-bridge.ts'

export class GovernanceError extends Error {
  statusCode: number
  details?: Record<string, unknown>

  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message)
    this.statusCode = statusCode
    this.details = details
  }
}

export function normalizeAliasKey(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

interface InternalStore {
  version: number
  season: string
  clubs: CanonicalClubItem[]
  aliases: ClubAliasItem[]
  anomalies: AnomalyProposalItem[]
  matches: AdminMatchItem[]
  players: AdminPlayerGovernanceItem[]
  sources: AdminSourceHealthItem[]
  auditLogs: AdminAuditEntry[]
  lastDryRunSummary: Record<string, unknown> | null
}

const CANONICAL_SEED_CLUBS: CanonicalClubItem[] = [
  { canonicalSlug: 'afad-plateau', officialName: 'AFAD Plateau', shortName: 'AFAD', city: 'Abidjan · Plateau', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'asec-mimosas', officialName: 'ASEC Mimosas', shortName: 'ASEC', city: 'Abidjan · Sol Béni', stadium: 'Stade Félix Houphouët-Boigny', isActive: true },
  { canonicalSlug: 'stella-club', officialName: 'Stella Club', shortName: 'STELLA', city: 'Abidjan · Adjamé', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'stade-abidjan', officialName: 'Stade d’Abidjan', shortName: 'STADE ABJ', city: 'Abidjan', stadium: 'Stade Félix Houphouët-Boigny', isActive: true },
  { canonicalSlug: 'fc-san-pedro', officialName: 'FC San Pedro', shortName: 'SAN PEDRO', city: 'San-Pédro', stadium: 'Stade Laurent Pokou', isActive: true },
  { canonicalSlug: 'soa', officialName: 'SOA', shortName: 'SOA', city: 'Yamoussoukro', stadium: 'Stade Charles Konan Banny', isActive: true },
  { canonicalSlug: 'sol-fc', officialName: 'SOL FC', shortName: 'SOL FC', city: 'Abidjan · Abobo', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'isca', officialName: 'ISCA', shortName: 'ISCA', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'bouake-fc', officialName: 'Bouaké FC', shortName: 'BOUAKÉ', city: 'Bouaké', stadium: 'Stade de la Paix', isActive: true },
  { canonicalSlug: 'fc-mouna', officialName: 'FC Mouna', shortName: 'MOUNA', city: 'Akoupé', stadium: 'Stade Henri Konan Bédié', isActive: true },
  { canonicalSlug: 'es-agboville', officialName: 'ES Agboville', shortName: 'AGBOVILLE', city: 'Agboville', stadium: 'Stade d’Agboville', isActive: true },
  { canonicalSlug: 'ofc-adiake', officialName: 'OFC Adiaké', shortName: 'ADIAKÉ', city: 'Adiaké', stadium: 'Stade Municipal Adiaké', isActive: true },
  { canonicalSlug: 'yamoussoukro-fc', officialName: 'Yamoussoukro FC', shortName: 'YAMOUSSOUKRO', city: 'Yamoussoukro', stadium: 'Stade Charles Konan Banny', isActive: true },
  { canonicalSlug: 'co-korhogo', officialName: 'CO Korhogo', shortName: 'KORHOGO', city: 'Korhogo', stadium: 'Stade Amadou Gon Coulibaly', isActive: true },
  { canonicalSlug: 'lys-sassandra', officialName: 'LYS Sassandra', shortName: 'LYS', city: 'Sassandra', stadium: 'Stade Laurent Pokou', isActive: true },
  { canonicalSlug: 'rca', officialName: 'RCA', shortName: 'RCA', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'zoman-fc', officialName: 'Zoman FC', shortName: 'ZOMAN', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true },
  { canonicalSlug: 'us-tchologo', officialName: 'US Tchologo', shortName: 'TCHOLOGO', city: 'Ferkessédougou', stadium: 'Stade Municipal Ferkessédougou', isActive: true },
  { canonicalSlug: 'asi-abengourou', officialName: 'ASI Abengourou', shortName: 'ASI', city: 'Abengourou', stadium: 'Stade Henri Konan Bédié', isActive: true },
  { canonicalSlug: 'es-baffing', officialName: 'ES Bafing', shortName: 'BAFING', city: 'Touba', stadium: 'Stade Amadou Gon Coulibaly', isActive: true },
  { canonicalSlug: 'denguele-odienne', officialName: 'AS Denguélé', shortName: 'DENGUÉLÉ', city: 'Odienné', stadium: 'Stade Municipal Odienné', isActive: true },
]

function makeAlias(
  id: string,
  canonicalSlug: string,
  rawAlias: string,
  provenance: string,
  validationStatus: ClubAliasItem['validationStatus'],
  opts: Partial<ClubAliasItem> = {},
): ClubAliasItem {
  return {
    id,
    canonicalSlug,
    rawAlias,
    normalizedAlias: normalizeAliasKey(rawAlias),
    provenance,
    sourceSample: opts.sourceSample ?? rawAlias,
    validationStatus,
    confidence: opts.confidence ?? (validationStatus === 'approved' ? 1 : 0.94),
    decidedBy: opts.decidedBy ?? (validationStatus === 'proposed' ? null : 'system:phase-3.17-seed'),
    decidedAt: opts.decidedAt ?? (validationStatus === 'proposed' ? null : '2026-12-17T03:00:00Z'),
    deactivatedAt: opts.deactivatedAt ?? null,
    deactivationReason: opts.deactivationReason ?? null,
    createdAt: opts.createdAt ?? '2026-12-17T03:00:00Z',
  }
}

function createInitialStore(): InternalStore {
  const baselineAliases: ClubAliasItem[] = [
    makeAlias('al-afad-1', 'afad-plateau', 'AFAD Plateau', 'canonical_baseline', 'approved'),
    makeAlias('al-afad-2', 'afad-plateau', 'Académie de Football Amadou Diallo', 'afad', 'approved'),
    makeAlias('al-asec-1', 'asec-mimosas', 'ASEC Mimosas', 'canonical_baseline', 'approved'),
    makeAlias('al-asec-2', 'asec-mimosas', 'ASEC', '10namic', 'approved'),
    makeAlias('al-stella-1', 'stella-club', 'Stella Club', 'canonical_baseline', 'approved'),
    makeAlias('al-stella-2', 'stella-club', "Stella Club d'Adjamé", 'afad', 'approved'),
    makeAlias('al-stade-1', 'stade-abidjan', 'Stade d’Abidjan', 'canonical_baseline', 'approved'),
    makeAlias('al-stade-2', 'stade-abidjan', "Stade d'Abidjan", '10namic', 'approved'),
    makeAlias('al-sol-1', 'sol-fc', 'SOL FC', 'canonical_baseline', 'approved', { sourceSample: 'SOL FC (10NAMIC / Ligue 1)' }),
    makeAlias('al-sol-2', 'sol-fc', 'Stars Olympic Football Club', 'afad', 'approved', { sourceSample: 'Stars Olympic Football Club (AFAD)' }),
    makeAlias('al-sol-3', 'sol-fc', "Stars Olympic Football Club d'Abobo", 'afad', 'proposed', {
      sourceSample: "Stars Olympic Football Club d'Abobo (fiche match J5 AFAD)",
      confidence: 0.96,
    }),
    makeAlias('al-yakro-1', 'yamoussoukro-fc', 'Yamoussoukro FC', 'canonical_baseline', 'approved'),
    makeAlias('al-yakro-2', 'yamoussoukro-fc', 'Yakro FC', 'editorial_phase_3.14b', 'approved', {
      decidedBy: 'system:editorial-arbitration-phase-3.14b',
      decidedAt: '2026-12-16T17:45:00Z',
    }),
    makeAlias('al-agboville-1', 'es-agboville', 'ES Agboville', 'canonical_baseline', 'approved'),
    makeAlias('al-agboville-2', 'es-agboville', "ES d'Agboville", 'afad', 'approved'),
    makeAlias('al-sanpedro-1', 'fc-san-pedro', 'FC San Pedro', 'canonical_baseline', 'approved'),
    makeAlias('al-soa-1', 'soa', 'SOA', 'canonical_baseline', 'approved'),
    makeAlias('al-isca-1', 'isca', 'ISCA', 'canonical_baseline', 'approved'),
    makeAlias('al-bouake-1', 'bouake-fc', 'Bouaké FC', 'canonical_baseline', 'approved'),
    makeAlias('al-mouna-1', 'fc-mouna', 'FC Mouna', 'canonical_baseline', 'approved'),
    makeAlias('al-adiake-1', 'ofc-adiake', 'OFC Adiaké', 'canonical_baseline', 'approved'),
    makeAlias('al-korhogo-1', 'co-korhogo', 'CO Korhogo', 'canonical_baseline', 'approved'),
    makeAlias('al-lys-1', 'lys-sassandra', 'LYS Sassandra', 'canonical_baseline', 'approved'),
    makeAlias('al-rca-1', 'rca', 'RCA', 'canonical_baseline', 'approved'),
    makeAlias('al-rca-2', 'rca', "Racing Club d'Abidjan", 'afad', 'approved'),
    makeAlias('al-zoman-1', 'zoman-fc', 'Zoman FC', 'canonical_baseline', 'approved'),
    makeAlias('al-tchologo-1', 'us-tchologo', 'US Tchologo', 'canonical_baseline', 'approved'),
    makeAlias('al-asi-1', 'asi-abengourou', 'ASI Abengourou', 'canonical_baseline', 'approved'),
    makeAlias('al-baffing-1', 'es-baffing', 'ES Bafing', 'canonical_baseline', 'approved'),
    makeAlias('al-denguele-1', 'denguele-odienne', 'AS Denguélé', 'canonical_baseline', 'approved'),
  ]

  const anomalies: AnomalyProposalItem[] = [
    {
      proposalId: 'ANOM-PROBABLE-SOL-DABOBO',
      season: '2026-2027',
      entityType: 'club',
      anomalyType: 'probable_alias',
      dedupeKey: 'club:2026-2027:sol-fc',
      source: 'afad',
      title: "Alias probable : « Stars Olympic Football Club d'Abobo » → SOL FC",
      description:
        "La fiche club AFAD affiche « Stars Olympic Football Club d'Abobo » (normalisé `stars olympic football club dabobo`). Validation humaine requise pour confirmer le rattachement vers `sol-fc` sans fusion automatique.",
      confidence: 0.96,
      evidence: [
        {
          kind: 'alias_similarity',
          raw_name: "Stars Olympic Football Club d'Abobo",
          normalized_alias: 'stars olympic football club dabobo',
          candidate_slug: 'sol-fc',
          url: 'https://afad.ci/club/sol-fc/',
        },
      ],
      suggestedAction: {
        action: 'validate_alias',
        alias_id: 'al-sol-3',
        normalized_alias: 'stars olympic football club dabobo',
        target_canonical_slug: 'sol-fc',
      },
      proposalStatus: 'pending_review',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      detectedAt: '2026-12-17T03:30:00Z',
    },
    {
      proposalId: 'ANOM-DIVERGENT-J5-SOL-AGBOVILLE',
      season: '2026-2027',
      entityType: 'match',
      anomalyType: 'divergent_score',
      dedupeKey: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
      source: '10namic vs afad',
      title: 'Score divergent J5 : SOL FC – ES Agboville (1–1 vs 1–2)',
      description:
        '10NAMIC rapporte 1–1 tandis que la fiche AFAD affiche 1–2. Invariant Phase 3.17 protégé : aucune validation automatique autorisée.',
      confidence: 0.99,
      evidence: [
        { kind: 'source_score', source: '10namic', score: '1-1', url: 'https://10namic.ci/competitions/ligue-1' },
        { kind: 'source_score', source: 'afad', score: '1-2', url: 'https://afad.ci/match/j5-sol-vs-agboville/' },
      ],
      suggestedAction: { action: 'keep_pending_until_official_ftf_sheet', phase317_protected: true },
      proposalStatus: 'pending_review',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      detectedAt: '2026-12-17T03:31:00Z',
    },
    {
      proposalId: 'ANOM-PLAYER-ASEC-UNVERIFIED',
      season: '2026-2027',
      entityType: 'player',
      anomalyType: 'unknown_player',
      dedupeKey: 'player:2026-2027:asec-mimosas:ayayi-charles-folly',
      source: 'asec',
      title: 'Effectif ASEC sans métadonnée de saison confirmée : Ayayi Charles Folly',
      description:
        "La page `asec.ci/season/team` n'affiche pas d'étiquette explicite 2026-2027. Enregistrement maintenu en quarantaine (`season_verified=false`).",
      confidence: 0.87,
      evidence: [{ kind: 'season_guard', url: 'https://www.asec.ci/season/team', season_verified: false }],
      suggestedAction: { action: 'verify_season_on_official_roster' },
      proposalStatus: 'pending_review',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      detectedAt: '2026-12-17T03:32:00Z',
    },
    {
      proposalId: 'ANOM-MATCH-J8-KORHOGO-RCA',
      season: '2026-2027',
      entityType: 'match',
      anomalyType: 'unreliable_match_status',
      dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
      source: '10namic vs afad',
      title: 'Divergence J8 à arbitrer : CO Korhogo – RCA (2–1 vs 1–1)',
      description:
        'Écart de score détecté entre le hub 10NAMIC (2–1) et le relevé secondaire (1–1). Prêt pour arbitrage éditorial humain.',
      confidence: 0.92,
      evidence: [
        { kind: 'source_score', source: '10namic', score: '2-1', url: 'https://10namic.ci/competitions/ligue-1' },
        { kind: 'source_score', source: 'afad', score: '1-1', url: 'https://afad.ci/club/co-korhogo/' },
      ],
      suggestedAction: { action: 'open_match_arbitration' },
      proposalStatus: 'pending_review',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      detectedAt: '2026-12-17T03:33:00Z',
    },
    {
      proposalId: 'ANOM-SOURCE-FIFCIV-ROBOTS',
      season: '2026-2027',
      entityType: 'source',
      anomalyType: 'source_inaccessible',
      dedupeKey: 'source:fifciv',
      source: 'fifciv',
      title: 'Source inaccessible : fifciv.com (blocage robots / HTTP 403)',
      description:
        'La source fédérale `fifciv.com` retourne un refus HTTP/robots lors de la collecte automatisée. Contrôle manuel ou miroir officiel requis.',
      confidence: 0.98,
      evidence: [{ kind: 'http_status', url: 'https://www.fifciv.com/', status: 403 }],
      suggestedAction: { action: 'inspect_source_health', retryable: true },
      proposalStatus: 'pending_review',
      editorialValidated: false,
      requiresHumanValidation: true,
      reviewedBy: null,
      reviewedAt: null,
      reviewReason: null,
      detectedAt: '2026-12-17T03:34:00Z',
    },
  ]

  const matches: AdminMatchItem[] = [
    {
      id: 'm-j2-asec-stella',
      season: '2026-2027',
      matchday: 2,
      dedupeKey: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
      homeSlug: 'asec-mimosas',
      homeName: 'ASEC Mimosas',
      awaySlug: 'stella-club',
      awayName: 'Stella Club',
      kickoffLabel: '2026-10-04 · 16:00 GMT',
      venue: "Stade Alassane Ouattara d'Ebimpé (réserve documentaire)",
      status: 'finished',
      homeScore: 0,
      awayScore: 0,
      validationStatus: 'validated',
      hasDiscrepancy: false,
      discrepancySummary: 'Arbitré 0–0 (10NAMIC affichait 1–1 ; verrouillé contre réouverture Phase 3.16B).',
      phase317Protected: true,
      protectionNotice: 'Invariant Phase 3.16B / 3.17 verrouillé : J2 ASEC Mimosas – Stella Club (0–0, finished, validated) non modifiable.',
      sources: [
        {
          source: 'asec',
          url: 'https://www.asec.ci/season/results',
          snapshotHash: 'snap-asec-j2-00',
          collectedAt: '2026-12-17T03:35:00Z',
          status: 'finished',
          homeScore: 0,
          awayScore: 0,
          venue: "Stade Alassane Ouattara d'Ebimpé",
          rawLabels: { home: 'ASEC Mimosas', away: 'Stella Club' },
        },
        {
          source: 'afad',
          url: 'https://afad.ci/match/j2-asec-vs-stella/',
          snapshotHash: 'snap-afad-j2-00',
          collectedAt: '2026-12-17T03:35:00Z',
          status: 'finished',
          homeScore: 0,
          awayScore: 0,
          venue: 'Stade Robert-Champroux',
          rawLabels: { home: 'ASEC Mimosas', away: "Stella Club d'Adjamé" },
        },
        {
          source: '10namic',
          url: 'https://10namic.ci/competitions/ligue-1',
          snapshotHash: 'snap-10namic-j2-11',
          collectedAt: '2026-12-17T03:35:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 1,
          venue: null,
          rawLabels: { home: 'ASEC Mimosas', away: 'Stella Club' },
        },
      ],
      versionHistory: [
        {
          version: 1,
          updatedAt: '2026-12-17T03:35:00Z',
          actor: 'collector:10namic',
          status: 'finished',
          homeScore: 1,
          awayScore: 1,
          validationStatus: 'divergent',
          note: 'Divergence initiale 10NAMIC (1–1) vs ASEC/AFAD (0–0).',
        },
        {
          version: 2,
          updatedAt: '2026-12-17T03:40:00Z',
          actor: 'system:editorial-arbitration-phase-3.16b',
          status: 'finished',
          homeScore: 0,
          awayScore: 0,
          validationStatus: 'validated',
          note: 'Décision DEC-316B-J2-ASEC-STELLA-10NAMIC appliquée avec preuves officielles.',
        },
      ],
      priorDecisions: [
        {
          decisionId: 'DEC-316B-J2-ASEC-STELLA-10NAMIC',
          actionType: 'editorial_seed',
          retainedScore: '0–0',
          retainedStatus: 'finished',
          decidedBy: 'system:editorial-arbitration-phase-3.16b',
          decidedAt: '2026-12-17T03:40:00Z',
          justification:
            "Arbitrage éditorial Phase 3.16B : 0–0 confirmé par asec.ci/season/results, afad.ci et l'arithmétique des classements.",
          evidenceUrls: [
            'https://www.asec.ci/season/results',
            'https://afad.ci/match/j2-asec-vs-stella/',
            'https://10namic.ci/competitions/ligue-1',
          ],
          provenanceNotes: {
            venue_documentary_reserve:
              "Des sources secondaires indiquent d'autres stades (Stade Robert-Champroux sur afad.ci).",
            venue_verified_independently_on_ground: false,
          },
        },
      ],
    },
    {
      id: 'm-j5-sol-agboville',
      season: '2026-2027',
      matchday: 5,
      dedupeKey: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
      homeSlug: 'sol-fc',
      homeName: 'SOL FC',
      awaySlug: 'es-agboville',
      awayName: 'ES Agboville',
      kickoffLabel: '2026-10-23 · 15:30 GMT',
      venue: 'Stade Robert Champroux',
      status: 'finished',
      homeScore: 1,
      awayScore: 1,
      validationStatus: 'pending',
      hasDiscrepancy: true,
      discrepancySummary: '10NAMIC affiche 1–1 tandis que AFAD affiche 1–2 (`away_score`). Maintenu en attente.',
      phase317Protected: true,
      protectionNotice: 'Invariant Phase 3.17 verrouillé : J5 SOL FC – ES Agboville (1–1, pending) maintenu en attente pendant le développement.',
      sources: [
        {
          source: '10namic',
          url: 'https://10namic.ci/competitions/ligue-1',
          snapshotHash: 'snap-10namic-j5-11',
          collectedAt: '2026-12-17T03:42:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 1,
          venue: null,
          rawLabels: { home: 'SOL FC Abobo', away: 'ES Agboville' },
        },
        {
          source: 'afad',
          url: 'https://afad.ci/match/j5-sol-vs-agboville/',
          snapshotHash: 'snap-afad-j5-12',
          collectedAt: '2026-12-17T03:42:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 2,
          venue: 'Stade Robert Champroux',
          rawLabels: { home: "Stars Olympic Football Club d'Abobo", away: "ES d'Agboville" },
        },
      ],
      versionHistory: [
        {
          version: 1,
          updatedAt: '2026-12-17T03:42:00Z',
          actor: 'collector:reconciliation',
          status: 'finished',
          homeScore: 1,
          awayScore: 1,
          validationStatus: 'pending',
          note: 'Conflit bloquant 1–1 (10NAMIC) vs 1–2 (AFAD) conservé en attente d’arbitrage officiel.',
        },
      ],
      priorDecisions: [],
    },
    {
      id: 'm-j1-yamoussoukro-asec',
      season: '2026-2027',
      matchday: 1,
      dedupeKey: 'match:2026-2027:j1:yamoussoukro-fc-vs-asec-mimosas',
      homeSlug: 'yamoussoukro-fc',
      homeName: 'Yamoussoukro FC',
      awaySlug: 'asec-mimosas',
      awayName: 'ASEC Mimosas',
      kickoffLabel: '2026-09-26 · 15:30 GMT',
      venue: 'Stade Charles Konan Banny',
      status: 'finished',
      homeScore: 1,
      awayScore: 0,
      validationStatus: 'validated',
      hasDiscrepancy: false,
      discrepancySummary: null,
      phase317Protected: false,
      protectionNotice: null,
      sources: [
        {
          source: 'asec',
          url: 'https://www.asec.ci/season/results',
          snapshotHash: 'snap-asec-j1-10',
          collectedAt: '2026-12-16T17:40:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 0,
          venue: 'Stade Charles Konan Banny',
          rawLabels: { home: 'Yakro FC', away: 'ASEC Mimosas' },
        },
        {
          source: '10namic',
          url: 'https://10namic.ci/competitions/ligue-1',
          snapshotHash: 'snap-10namic-j1-10',
          collectedAt: '2026-12-16T17:40:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 0,
          venue: null,
          rawLabels: { home: 'Yakro FC', away: 'ASEC Mimosas' },
        },
      ],
      versionHistory: [
        {
          version: 1,
          updatedAt: '2026-12-16T17:45:00Z',
          actor: 'system:editorial-arbitration-phase-3.14b',
          status: 'finished',
          homeScore: 1,
          awayScore: 0,
          validationStatus: 'validated',
          note: 'Décision DEC-314B-B-J1-YAMOUSSOUKRO-ASEC validée.',
        },
      ],
      priorDecisions: [
        {
          decisionId: 'DEC-314B-B-J1-YAMOUSSOUKRO-ASEC',
          actionType: 'editorial_seed',
          retainedScore: '1–0',
          retainedStatus: 'finished',
          decidedBy: 'system:editorial-arbitration-phase-3.14b',
          decidedAt: '2026-12-16T17:45:00Z',
          justification: 'Consolidation Yakro FC → Yamoussoukro FC et horodatage confirmé.',
          evidenceUrls: ['https://www.asec.ci/season/results', 'https://10namic.ci/competitions/ligue-1'],
        },
      ],
    },
    {
      id: 'm-j8-korhogo-rca',
      season: '2026-2027',
      matchday: 8,
      dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
      homeSlug: 'co-korhogo',
      homeName: 'CO Korhogo',
      awaySlug: 'rca',
      awayName: 'RCA',
      kickoffLabel: '2026-11-15 · 15:30 GMT',
      venue: 'Stade Amadou Gon Coulibaly',
      status: 'finished',
      homeScore: 2,
      awayScore: 1,
      validationStatus: 'divergent',
      hasDiscrepancy: true,
      discrepancySummary: '10NAMIC indique 2–1 ; AFAD indique 1–1 (`home_score`).',
      phase317Protected: false,
      protectionNotice: null,
      sources: [
        {
          source: '10namic',
          url: 'https://10namic.ci/competitions/ligue-1',
          snapshotHash: 'snap-10namic-j8-21',
          collectedAt: '2026-12-17T02:15:00Z',
          status: 'finished',
          homeScore: 2,
          awayScore: 1,
          venue: 'Stade Amadou Gon Coulibaly',
          rawLabels: { home: 'CO Korhogo', away: 'RCA' },
        },
        {
          source: 'afad',
          url: 'https://afad.ci/club/co-korhogo/',
          snapshotHash: 'snap-afad-j8-11',
          collectedAt: '2026-12-17T02:15:00Z',
          status: 'finished',
          homeScore: 1,
          awayScore: 1,
          venue: 'Stade Amadou Gon Coulibaly',
          rawLabels: { home: 'CO Korhogo', away: "Racing Club d'Abidjan" },
        },
      ],
      versionHistory: [
        {
          version: 1,
          updatedAt: '2026-12-17T02:15:00Z',
          actor: 'collector:reconciliation',
          status: 'finished',
          homeScore: 2,
          awayScore: 1,
          validationStatus: 'divergent',
          note: 'Divergence détectée sur home_score (2 vs 1). En attente d’arbitrage administrateur.',
        },
      ],
      priorDecisions: [],
    },
    {
      id: 'm-j9-isca-mouna',
      season: '2026-2027',
      matchday: 9,
      dedupeKey: 'match:2026-2027:j9:isca-vs-fc-mouna',
      homeSlug: 'isca',
      homeName: 'ISCA',
      awaySlug: 'fc-mouna',
      awayName: 'FC Mouna',
      kickoffLabel: '2026-11-22 · 15:30 GMT',
      venue: 'Stade Robert Champroux',
      status: 'unknown',
      homeScore: 1,
      awayScore: 0,
      validationStatus: 'pending',
      hasDiscrepancy: true,
      discrepancySummary: 'Statut ambigu (`unknown`) malgré score 1–0 affiché sur 10NAMIC.',
      phase317Protected: false,
      protectionNotice: null,
      sources: [
        {
          source: '10namic',
          url: 'https://10namic.ci/competitions/ligue-1',
          snapshotHash: 'snap-10namic-j9-10',
          collectedAt: '2026-12-17T02:20:00Z',
          status: 'unknown',
          homeScore: 1,
          awayScore: 0,
          venue: 'Stade Robert Champroux',
          rawLabels: { home: 'ISCA', away: 'FC Mouna' },
        },
      ],
      versionHistory: [
        {
          version: 1,
          updatedAt: '2026-12-17T02:20:00Z',
          actor: 'collector:tennamic',
          status: 'unknown',
          homeScore: 1,
          awayScore: 0,
          validationStatus: 'pending',
          note: 'Statut non confirmé par une seconde source.',
        },
      ],
      priorDecisions: [],
    },
  ]

  const players: AdminPlayerGovernanceItem[] = [
    {
      id: 'pl-afad-1',
      season: '2026-2027',
      dedupeKey: 'player:2026-2027:afad-plateau:minoungou-benedict',
      fullName: 'Minoungou Benedict',
      clubSlug: 'afad-plateau',
      clubName: 'AFAD Plateau',
      positionLabel: 'Attaquant',
      source: 'afad',
      sourceUrl: 'https://afad.ci/equipe/',
      clubOwnershipVerified: true,
      seasonVerified: true,
      validationStatus: 'validated',
      quarantineReason: null,
    },
    {
      id: 'pl-asec-1',
      season: '2026-2027',
      dedupeKey: 'player:2026-2027:asec-mimosas:ayayi-charles-folly',
      fullName: 'Ayayi Charles Folly',
      clubSlug: 'asec-mimosas',
      clubName: 'ASEC Mimosas',
      positionLabel: 'Gardien de but',
      source: 'asec',
      sourceUrl: 'https://www.asec.ci/season/team',
      clubOwnershipVerified: true,
      seasonVerified: false,
      validationStatus: 'pending',
      quarantineReason: 'Aucune métadonnée de saison explicite sur asec.ci/season/team.',
    },
    {
      id: 'pl-afad-blocked',
      season: '2026-2027',
      dedupeKey: 'player:2026-2027:es-agboville:non-afad-quarantine',
      fullName: 'Entrée externe (page club non-AFAD)',
      clubSlug: 'es-agboville',
      clubName: 'ES Agboville',
      positionLabel: 'Attaquant',
      source: 'afad',
      sourceUrl: 'https://afad.ci/club/es-dagboville/',
      clubOwnershipVerified: false,
      seasonVerified: true,
      validationStatus: 'rejected',
      quarantineReason: 'Garde-fou AFAD : import effectif refusé depuis /club/es-dagboville/.',
    },
  ]

  const sources: AdminSourceHealthItem[] = [
    {
      source: '10namic',
      label: '10NAMIC · Hub Ligue 1',
      baseUrl: 'https://10namic.ci/competitions/ligue-1',
      mode: 'scraper',
      healthStatus: 'healthy',
      lastHttpStatus: 200,
      robotsAllowed: true,
      lastCollectedAt: '2026-12-17T03:35:00Z',
      note: 'Classements et journées accessibles en lecture HTTP 200.',
    },
    {
      source: 'afad',
      label: 'AFAD Plateau · Portail & Clubs',
      baseUrl: 'https://afad.ci/',
      mode: 'scraper',
      healthStatus: 'healthy',
      lastHttpStatus: 200,
      robotsAllowed: true,
      lastCollectedAt: '2026-12-17T03:35:00Z',
      note: 'Garde d’appartenance effectif active sur /equipe/ et /club/*.',
    },
    {
      source: 'asec',
      label: 'ASEC Mimosas · Site officiel',
      baseUrl: 'https://www.asec.ci/season/results',
      mode: 'scraper',
      healthStatus: 'warning',
      lastHttpStatus: 200,
      robotsAllowed: true,
      lastCollectedAt: '2026-12-17T03:35:00Z',
      note: 'Classement et résultats vérifiés 2026-2027 ; page /season/team sans saison explicite.',
    },
    {
      source: 'fifciv',
      label: 'FIF · Fédération Ivoirienne',
      baseUrl: 'https://www.fifciv.com/',
      mode: 'scraper',
      healthStatus: 'blocked',
      lastHttpStatus: 403,
      robotsAllowed: false,
      lastCollectedAt: '2026-12-17T03:34:00Z',
      note: 'Source bloquée / robots fail-closed. Aucun contournement automatique.',
    },
    {
      source: 'api_football',
      label: 'API-Football (Contrôle)',
      baseUrl: 'https://v3.football.api-sports.io/',
      mode: 'api_control',
      healthStatus: 'warning',
      lastHttpStatus: null,
      robotsAllowed: true,
      lastCollectedAt: '2026-12-17T03:00:00Z',
      note: 'Source secondaire conditionnelle (clé APIFOOTBALL_API_KEY requise côté serveur).',
    },
  ]

  const auditLogs: AdminAuditEntry[] = [
    {
      id: 'aud-seed-1',
      createdAt: '2026-12-17T03:40:00Z',
      actorId: 'system:editorial-arbitration-phase-3.16b',
      actorEmail: null,
      actorRole: 'system',
      action: 'seed_invariant_verified',
      targetType: 'match',
      targetId: 'match:2026-2027:j2:asec-mimosas-vs-stella-club',
      beforeState: { score: 'divergent (1-1 / 0-0)', validationStatus: 'divergent' },
      afterState: { score: '0-0', status: 'finished', validationStatus: 'validated' },
      justification: 'Invariant J2 ASEC – Stella Club conservé (Phase 3.16B).',
      environment: 'local_sandbox',
    },
    {
      id: 'aud-seed-2',
      createdAt: '2026-12-17T03:42:00Z',
      actorId: 'system:phase-3.17-guard',
      actorEmail: null,
      actorRole: 'system',
      action: 'seed_invariant_verified',
      targetType: 'match',
      targetId: 'match:2026-2027:j5:sol-fc-vs-es-agboville',
      beforeState: null,
      afterState: { score: '1-1', validationStatus: 'pending', phase317Protected: true },
      justification: 'Invariant J5 SOL FC – ES Agboville maintenu en attente pendant Phase 3.17.',
      environment: 'local_sandbox',
    },
  ]

  return {
    version: 1,
    season: '2026-2027',
    clubs: CANONICAL_SEED_CLUBS,
    aliases: baselineAliases,
    anomalies,
    matches,
    players,
    sources,
    auditLogs,
    lastDryRunSummary: null,
  }
}

export function resolveGovernanceStorePath(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const override = (sourceEnv.ONZE_ADMIN_GOVERNANCE_PATH ?? '').trim()
  if (override) {
    return path.resolve(override)
  }
  return path.join(os.tmpdir(), 'onze-ci-phase317-admin-governance.json')
}

function readStore(sourceEnv: NodeJS.ProcessEnv = process.env): InternalStore {
  const filePath = resolveGovernanceStorePath(sourceEnv)
  if (!fs.existsSync(filePath)) {
    const initial = createInitialStore()
    writeStore(initial, sourceEnv)
    return initial
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as InternalStore
    if (!parsed || !Array.isArray(parsed.clubs) || !Array.isArray(parsed.aliases)) {
      throw new Error('Malformed store')
    }
    return parsed
  } catch {
    const initial = createInitialStore()
    writeStore(initial, sourceEnv)
    return initial
  }
}

function writeStore(store: InternalStore, sourceEnv: NodeJS.ProcessEnv = process.env): void {
  const filePath = resolveGovernanceStorePath(sourceEnv)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmpFile = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8')
  fs.renameSync(tmpFile, filePath)
}

function appendAudit(
  store: InternalStore,
  actor: AdminActor,
  entry: Omit<AdminAuditEntry, 'id' | 'createdAt' | 'actorId' | 'actorEmail' | 'actorRole' | 'environment'>,
): void {
  store.auditLogs.unshift({
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: new Date().toISOString(),
    actorId: actor.id,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    beforeState: entry.beforeState,
    afterState: entry.afterState,
    justification: entry.justification,
    environment: 'local_sandbox',
  })
}

export function getAdminGovernanceState(sourceEnv: NodeJS.ProcessEnv = process.env): AdminGovernanceState {
  const store = readStore(sourceEnv)
  return {
    environmentMode: 'local_sandbox_non_destructive',
    season: store.season,
    stagingWritesDisabled: true,
    productionWritesDisabled: true,
    clubs: store.clubs,
    aliases: store.aliases,
    anomalies: store.anomalies,
    matches: store.matches,
    players: store.players,
    sources: store.sources,
    auditLogs: store.auditLogs,
    lastDryRunSummary: store.lastDryRunSummary,
    summary: {
      canonicalClubsCount: store.clubs.length,
      approvedAliasesCount: store.aliases.filter((a) => a.validationStatus === 'approved').length,
      proposedAliasesCount: store.aliases.filter((a) => a.validationStatus === 'proposed').length,
      openAnomaliesCount: store.anomalies.filter((a) => a.proposalStatus === 'pending_review').length,
      pendingOrDivergentMatchesCount: store.matches.filter(
        (m) => m.validationStatus === 'pending' || m.validationStatus === 'divergent',
      ).length,
      quarantinedPlayersCount: store.players.filter(
        (p) => !p.seasonVerified || !p.clubOwnershipVerified || p.validationStatus === 'rejected',
      ).length,
      blockedSourcesCount: store.sources.filter((s) => s.healthStatus === 'blocked').length,
      auditEntriesCount: store.auditLogs.length,
    },
  }
}

export function getApprovedAliasesPayload(sourceEnv: NodeJS.ProcessEnv = process.env): {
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
} {
  const store = readStore(sourceEnv)
  const clubsBySlug = new Map(store.clubs.map((c) => [c.canonicalSlug, c]))
  const approved = store.aliases
    .filter((a) => a.validationStatus === 'approved')
    .map((a) => {
      const club = clubsBySlug.get(a.canonicalSlug)
      return {
        id: a.id,
        canonical_slug: a.canonicalSlug,
        official_name: club?.officialName ?? a.canonicalSlug,
        short_name: club?.shortName ?? a.canonicalSlug.toUpperCase(),
        raw_alias: a.rawAlias,
        normalized_alias: a.normalizedAlias,
        provenance: a.provenance,
        validation_status: 'approved' as const,
        decided_by: a.decidedBy,
        decided_at: a.decidedAt,
        source_sample: a.sourceSample,
      }
    })
  return {
    season: store.season,
    count: approved.length,
    aliases: approved,
  }
}

function assertAliasNoCollision(
  store: InternalStore,
  normalizedAlias: string,
  targetSlug: string,
  excludeAliasId?: string,
): void {
  if (!normalizedAlias) {
    throw new GovernanceError(400, "L'alias normalisé ne peut pas être vide.")
  }
  const clubsBySlug = new Map(store.clubs.map((c) => [c.canonicalSlug, c]))
  if (!clubsBySlug.has(targetSlug)) {
    throw new GovernanceError(404, `Club canonique inconnu : ${targetSlug}.`)
  }
  const conflict = store.aliases.find(
    (a) =>
      a.id !== excludeAliasId &&
      a.normalizedAlias === normalizedAlias &&
      (a.validationStatus === 'approved' || a.validationStatus === 'proposed'),
  )
  if (conflict) {
    const conflictClub = clubsBySlug.get(conflict.canonicalSlug)
    if (conflict.canonicalSlug !== targetSlug) {
      throw new GovernanceError(
        409,
        `Collision détectée : « ${normalizedAlias} » est déjà rattaché au club « ${conflictClub?.officialName ?? conflict.canonicalSlug} » (${conflict.canonicalSlug}). Aucune fusion automatique autorisée.`,
        {
          collisionTargetSlug: conflict.canonicalSlug,
          collisionTargetName: conflictClub?.officialName ?? conflict.canonicalSlug,
          conflictingAliasId: conflict.id,
        },
      )
    }
    throw new GovernanceError(
      409,
      `Doublon actif : l'alias normalisé « ${normalizedAlias} » existe déjà pour ${conflictClub?.officialName ?? targetSlug}.`,
      {
        collisionTargetSlug: conflict.canonicalSlug,
        conflictingAliasId: conflict.id,
      },
    )
  }
}

export type AdminGovernanceActionPayload =
  | {
      action: 'add_alias' | 'attach_alias'
      canonicalSlug: string
      rawAlias: string
      provenance?: string
      sourceSample?: string
      status?: 'proposed' | 'approved'
      justification?: string
    }
  | {
      action: 'update_alias'
      aliasId: string
      rawAlias: string
      provenance?: string
      justification: string
    }
  | {
      action: 'validate_alias'
      aliasId: string
      justification?: string
    }
  | {
      action: 'reject_alias' | 'deactivate_alias'
      aliasId: string
      justification: string
    }
  | {
      action: 'delete_alias'
      aliasId: string
      justification?: string
    }
  | {
      action: 'merge_clubs'
      sourceSlug: string
      targetSlug: string
    }
  | {
      action: 'review_anomaly'
      proposalId: string
      decision: 'accept' | 'reject' | 'dismiss'
      justification: string
    }
  | {
      action: 'run_anomaly_scan'
      probeClubLabel?: string
    }
  | {
      action: 'arbitrate_match'
      matchId: string
      arbitrationAction: MatchArbitrationAction
      selectedSource?: string
      homeScore?: number | null
      awayScore?: number | null
      matchStatus?: string
      justification: string
      derivedFromStandingsOnly?: boolean
    }
  | {
      action: 'run_dry_collection'
      season?: string
    }
  | {
      action: 'check_staging_readonly'
    }

function runPythonAnomalyProbe(store: InternalStore, probeClubLabel?: string, sourceEnv: NodeJS.ProcessEnv = process.env): AnomalyProposalItem[] {
  const pendingAliases = store.aliases.filter((a) => a.validationStatus === 'proposed').map((a) => a.rawAlias)
  const approvedPayload = store.aliases
    .filter((a) => a.validationStatus === 'approved')
    .map((a) => ({
      canonical_slug: a.canonicalSlug,
      raw_alias: a.rawAlias,
      normalized_alias: a.normalizedAlias,
      provenance: a.provenance,
      validation_status: 'approved',
    }))

  const script = `
import json, sys
from onze_scraper.anomalies import detect_anomalies
from onze_scraper.canonical import build_runtime_alias_registry, _parse_alias_payload_rows
from onze_scraper.contracts import CollectionBundle, ErrorLogRecord, MatchRecord, PlayerRecord, StandingRecord
from onze_scraper.reconciliation import reconcile_bundles

payload = json.loads(sys.stdin.read())
reg = build_runtime_alias_registry(
    _parse_alias_payload_rows(payload.get("approved", [])),
    pending_keys=payload.get("pending", []),
)
season = payload.get("season", "2026-2027")
b1 = CollectionBundle(source="10namic", season=season)
b1.standings.append(
    StandingRecord(
        source="10namic", url="https://10namic.ci/competitions/ligue-1", season=season,
        club_slug="sol-fc", club_name=payload.get("probe_label") or "Stars Olympic Football Club Dabobo",
        dedupe_key=f"standing:{season}:sol-fc", payload_hash="probe-1",
        rank=6, played=9, won=3, drawn=3, lost=3, goals_for=10, goals_against=10, goal_diff=0, points=12,
        season_verified=True, detected_season=season,
    )
)
b1.matches.append(
    MatchRecord(
        source="10namic", url="https://10namic.ci/competitions/ligue-1", season=season,
        matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo",
        away_club_slug="rca", away_club_name="RCA",
        status="finished", home_score=2, away_score=1,
        dedupe_key=f"match:{season}:j8:co-korhogo-vs-rca", payload_hash="m-10-j8",
        season_verified=True, detected_season=season,
    )
)
b2 = CollectionBundle(source="afad", season=season)
b2.matches.append(
    MatchRecord(
        source="afad", url="https://afad.ci/club/co-korhogo/", season=season,
        matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo",
        away_club_slug="rca", away_club_name="RCA",
        status="finished", home_score=1, away_score=1,
        dedupe_key=f"match:{season}:j8:co-korhogo-vs-rca", payload_hash="m-afad-j8",
        season_verified=True, detected_season=season,
    )
)
b2.players.append(
    PlayerRecord(
        source="asec", url="https://www.asec.ci/season/team", season=season,
        club_slug="asec-mimosas", club_name="ASEC Mimosas", full_name="Ayayi Charles Folly",
        dedupe_key=f"player:{season}:asec-mimosas:ayayi-charles-folly", payload_hash="p-asec",
        club_ownership_verified=True, ownership_note="asec.ci", season_verified=False,
    )
)
b2.errors.append(
    ErrorLogRecord(
        source="fifciv", url="https://www.fifciv.com/", stage="fetch",
        error_type="HTTP403", error_message="HTTP 403 Forbidden sur fifciv.com",
    )
)
rep = reconcile_bundles([b1, b2], auto_validate_uncontested=False)
anomalies = [a.to_dict() for a in detect_anomalies([b1, b2], rep, requested_season=season, registry=reg)]
print(json.dumps({"anomalies": anomalies}, ensure_ascii=False))
`

  const res = spawnSync('python3', ['-c', script], {
    cwd: process.cwd(),
    env: buildPythonChildEnv(sourceEnv),
    input: JSON.stringify({
      season: store.season,
      approved: approvedPayload,
      pending: pendingAliases,
      probe_label: probeClubLabel ?? '',
    }),
    encoding: 'utf-8',
    timeout: 15_000,
    maxBuffer: 512 * 1024,
  })

  if (res.error || res.status !== 0) {
    throw new GovernanceError(
      500,
      redactSecrets(`Erreur lors du scan Python des anomalies : ${res.stderr || res.error?.message || 'exit non-zéro'}`, sourceEnv),
    )
  }

  const parsed = JSON.parse(res.stdout || '{}') as { anomalies?: Array<Record<string, unknown>> }
  const now = new Date().toISOString()
  return (parsed.anomalies ?? []).map((item) => ({
    proposalId: String(item.proposal_id),
    season: String(item.season || store.season),
    entityType: item.entity_type as AnomalyProposalItem['entityType'],
    anomalyType: item.anomaly_type as AnomalyProposalItem['anomalyType'],
    dedupeKey: item.dedupe_key ? String(item.dedupe_key) : null,
    source: String(item.source || 'python_scanner'),
    title: String(item.title || 'Anomalie détectée'),
    description: String(item.description || ''),
    confidence: Number(item.confidence ?? 0.5),
    evidence: Array.isArray(item.evidence) ? (item.evidence as Array<Record<string, unknown>>) : [],
    suggestedAction:
      item.suggested_action && typeof item.suggested_action === 'object'
        ? (item.suggested_action as Record<string, unknown>)
        : {},
    proposalStatus: 'pending_review',
    editorialValidated: false,
    requiresHumanValidation: true,
    reviewedBy: null,
    reviewedAt: null,
    reviewReason: null,
    detectedAt: now,
  }))
}

export async function executeAdminGovernanceAction(
  payload: AdminGovernanceActionPayload,
  actor: AdminActor,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<{
  ok: true
  message: string
  extra?: Record<string, unknown>
  state: AdminGovernanceState
}> {
  const store = readStore(sourceEnv)
  const now = new Date().toISOString()
  let message = 'Action enregistrée.'
  let extra: Record<string, unknown> | undefined

  switch (payload.action) {
    case 'merge_clubs': {
      throw new GovernanceError(
        400,
        'Fusion automatique interdite : ONZE CI ne fusionne jamais deux clubs canoniques automatiquement. Utilisez les alias rattachés manuellement.',
      )
    }

    case 'add_alias':
    case 'attach_alias': {
      const rawAlias = (payload.rawAlias ?? '').trim()
      const normalized = normalizeAliasKey(rawAlias)
      const status = payload.status === 'proposed' ? 'proposed' : 'approved'
      assertAliasNoCollision(store, normalized, payload.canonicalSlug)

      const newAlias: ClubAliasItem = {
        id: `al-${crypto.randomUUID().slice(0, 8)}`,
        canonicalSlug: payload.canonicalSlug,
        rawAlias,
        normalizedAlias: normalized,
        provenance: (payload.provenance ?? 'manual_admin').trim() || 'manual_admin',
        sourceSample: (payload.sourceSample ?? rawAlias).trim() || rawAlias,
        validationStatus: status,
        confidence: status === 'approved' ? 1 : 0.9,
        decidedBy: status === 'approved' ? (actor.email ?? actor.id) : null,
        decidedAt: status === 'approved' ? now : null,
        deactivatedAt: null,
        deactivationReason: null,
        createdAt: now,
      }
      store.aliases.unshift(newAlias)
      appendAudit(store, actor, {
        action: payload.action,
        targetType: 'club_alias',
        targetId: newAlias.id,
        beforeState: null,
        afterState: { ...newAlias },
        justification: (payload.justification ?? `Ajout alias '${rawAlias}' → ${payload.canonicalSlug}`).trim(),
      })
      message = `Alias « ${rawAlias} » (${normalized}) enregistré pour ${payload.canonicalSlug}.`
      extra = { aliasId: newAlias.id }
      break
    }

    case 'update_alias': {
      const idx = store.aliases.findIndex((a) => a.id === payload.aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour modifier un alias.')
      }
      const current = store.aliases[idx]
      const nextRaw = (payload.rawAlias ?? '').trim()
      const nextNorm = normalizeAliasKey(nextRaw)
      assertAliasNoCollision(store, nextNorm, current.canonicalSlug, current.id)

      const before = { ...current }
      const updated: ClubAliasItem = {
        ...current,
        rawAlias: nextRaw,
        normalizedAlias: nextNorm,
        provenance: payload.provenance?.trim() || current.provenance,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
      }
      store.aliases[idx] = updated
      appendAudit(store, actor, {
        action: 'update_alias',
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Alias mis à jour : « ${nextRaw} » (${nextNorm}).`
      break
    }

    case 'validate_alias': {
      const idx = store.aliases.findIndex((a) => a.id === payload.aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Proposition d’alias introuvable.')
      }
      const current = store.aliases[idx]
      assertAliasNoCollision(store, current.normalizedAlias, current.canonicalSlug, current.id)
      const before = { ...current }
      const updated: ClubAliasItem = {
        ...current,
        validationStatus: 'approved',
        confidence: 1,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        deactivatedAt: null,
        deactivationReason: null,
      }
      store.aliases[idx] = updated

      for (const anom of store.anomalies) {
        if (
          anom.anomalyType === 'probable_alias' &&
          anom.proposalStatus === 'pending_review' &&
          (anom.suggestedAction.alias_id === current.id ||
            anom.suggestedAction.normalized_alias === current.normalizedAlias)
        ) {
          anom.proposalStatus = 'accepted'
          anom.reviewedBy = actor.email ?? actor.id
          anom.reviewedAt = now
          anom.reviewReason = payload.justification?.trim() || `Alias validé vers ${current.canonicalSlug}`
        }
      }

      appendAudit(store, actor, {
        action: 'validate_alias',
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification: payload.justification?.trim() || `Validation éditoriale de ${current.normalizedAlias} → ${current.canonicalSlug}`,
      })
      message = `Alias « ${current.normalizedAlias} → ${current.canonicalSlug} » validé et actif.`
      break
    }

    case 'reject_alias':
    case 'deactivate_alias': {
      const idx = store.aliases.findIndex((a) => a.id === payload.aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est requise pour désactiver ou rejeter un alias.')
      }
      const current = store.aliases[idx]
      const before = { ...current }
      const nextStatus = payload.action === 'reject_alias' ? 'rejected' : 'deactivated'
      const updated: ClubAliasItem = {
        ...current,
        validationStatus: nextStatus,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        deactivatedAt: now,
        deactivationReason: justification,
      }
      store.aliases[idx] = updated
      appendAudit(store, actor, {
        action: payload.action,
        targetType: 'club_alias',
        targetId: updated.id,
        beforeState: before,
        afterState: { ...updated },
        justification,
      })
      message = `Alias « ${current.rawAlias} » marqué comme ${nextStatus} (historique conservé).`
      break
    }

    case 'delete_alias': {
      const idx = store.aliases.findIndex((a) => a.id === payload.aliasId)
      if (idx === -1) {
        throw new GovernanceError(404, 'Alias introuvable.')
      }
      const current = store.aliases[idx]
      // Historical rule: approved or canonical_baseline aliases are deactivated (never hard-erased) to preserve audit trail.
      if (current.validationStatus === 'approved' || current.provenance === 'canonical_baseline') {
        const reason = (payload.justification ?? 'Désactivation avec conservation historique').trim()
        const before = { ...current }
        store.aliases[idx] = {
          ...current,
          validationStatus: 'deactivated',
          decidedBy: actor.email ?? actor.id,
          decidedAt: now,
          deactivatedAt: now,
          deactivationReason: reason,
        }
        appendAudit(store, actor, {
          action: 'deactivate_alias_history_preserved',
          targetType: 'club_alias',
          targetId: current.id,
          beforeState: before,
          afterState: { ...store.aliases[idx] },
          justification: reason,
        })
        message = `Règle d'historique : l'alias « ${current.rawAlias} » a été désactivé sans suppression d'historique.`
      } else {
        const before = { ...current }
        store.aliases.splice(idx, 1)
        appendAudit(store, actor, {
          action: 'delete_alias',
          targetType: 'club_alias',
          targetId: current.id,
          beforeState: before,
          afterState: null,
          justification: (payload.justification ?? 'Suppression brouillon / proposition non approuvée').trim(),
        })
        message = `Brouillon d'alias « ${current.rawAlias} » supprimé.`
      }
      break
    }

    case 'run_anomaly_scan': {
      const detected = runPythonAnomalyProbe(store, payload.probeClubLabel, sourceEnv)
      const existingIds = new Set(store.anomalies.map((a) => a.proposalId))
      let added = 0
      for (const item of detected) {
        if (!existingIds.has(item.proposalId)) {
          store.anomalies.unshift(item)
          added += 1
        }
      }
      appendAudit(store, actor, {
        action: 'run_anomaly_scan',
        targetType: 'anomaly_scanner',
        targetId: store.season,
        beforeState: null,
        afterState: { detectedCount: detected.length, newlyQueuedCount: added },
        justification: `Analyse automatique des anomalies exécutée (${detected.length} détectées, ${added} ajoutées).`,
      })
      message = `Scan Python terminé : ${detected.length} proposition(s) analysée(s), ${added} nouvelle(s) ajoutée(s).`
      extra = { detectedCount: detected.length, newlyQueuedCount: added }
      break
    }

    case 'review_anomaly': {
      const anom = store.anomalies.find((a) => a.proposalId === payload.proposalId)
      if (!anom) {
        throw new GovernanceError(404, 'Proposition d’anomalie introuvable.')
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 4) {
        throw new GovernanceError(400, 'Une justification est obligatoire pour statuer sur une anomalie.')
      }
      const before = { proposalStatus: anom.proposalStatus }
      anom.proposalStatus =
        payload.decision === 'accept' ? 'accepted' : payload.decision === 'reject' ? 'rejected' : 'dismissed'
      anom.reviewedBy = actor.email ?? actor.id
      anom.reviewedAt = now
      anom.reviewReason = justification

      if (payload.decision === 'accept' && anom.anomalyType === 'probable_alias') {
        const targetAliasId = anom.suggestedAction.alias_id
        if (typeof targetAliasId === 'string') {
          const al = store.aliases.find((a) => a.id === targetAliasId)
          if (al && al.validationStatus === 'proposed') {
            assertAliasNoCollision(store, al.normalizedAlias, al.canonicalSlug, al.id)
            al.validationStatus = 'approved'
            al.confidence = 1
            al.decidedBy = actor.email ?? actor.id
            al.decidedAt = now
          }
        }
      }

      appendAudit(store, actor, {
        action: `anomaly_${payload.decision}`,
        targetType: 'anomaly_proposal',
        targetId: anom.proposalId,
        beforeState: before,
        afterState: { proposalStatus: anom.proposalStatus, reviewedBy: anom.reviewedBy },
        justification,
      })
      message = `Proposition ${anom.proposalId} marquée « ${anom.proposalStatus} ».`
      break
    }

    case 'arbitrate_match': {
      const match = store.matches.find((m) => m.id === payload.matchId || m.dedupeKey === payload.matchId)
      if (!match) {
        throw new GovernanceError(404, 'Rencontre introuvable dans le centre d’arbitrage.')
      }
      if (match.phase317Protected) {
        throw new GovernanceError(
          403,
          match.protectionNotice ||
            `Décision protégée (Phase 3.17) : ${match.dedupeKey} ne peut pas être modifié pendant le développement.`,
        )
      }
      if (payload.derivedFromStandingsOnly) {
        throw new GovernanceError(
          400,
          'Validation automatique refusée : un score de match ne peut jamais être validé sur la seule base des calculs de classement.',
        )
      }
      const justification = (payload.justification ?? '').trim()
      if (justification.length < 8) {
        throw new GovernanceError(400, 'Une justification détaillée (≥ 8 caractères) est obligatoire pour tout arbitrage.')
      }

      const before = {
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        validationStatus: match.validationStatus,
      }

      if (payload.arbitrationAction === 'accept_source') {
        const chosen =
          match.sources.find((s) => s.source === payload.selectedSource) ?? match.sources[0]
        if (!chosen) {
          throw new GovernanceError(400, 'Aucune observation source disponible pour cette rencontre.')
        }
        match.homeScore = chosen.homeScore
        match.awayScore = chosen.awayScore
        match.status = chosen.status === 'unknown' ? 'finished' : chosen.status
        match.validationStatus = 'validated'
        match.hasDiscrepancy = false
        match.discrepancySummary = null
      } else if (payload.arbitrationAction === 'correct_score') {
        const hs = payload.homeScore
        const as = payload.awayScore
        if (typeof hs !== 'number' || hs < 0 || typeof as !== 'number' || as < 0) {
          throw new GovernanceError(400, 'Scores valides (entiers ≥ 0) requis pour corriger le résultat.')
        }
        match.homeScore = hs
        match.awayScore = as
        match.status = payload.matchStatus?.trim() || 'finished'
        match.validationStatus = 'validated'
        match.hasDiscrepancy = false
        match.discrepancySummary = null
      } else if (payload.arbitrationAction === 'reject_proposal') {
        match.validationStatus = 'rejected'
      } else if (payload.arbitrationAction === 'keep_pending') {
        match.validationStatus = 'pending'
      } else {
        throw new GovernanceError(400, 'Action d’arbitrage non reconnue.')
      }

      const nextVersion = (match.versionHistory[match.versionHistory.length - 1]?.version ?? 0) + 1
      match.versionHistory.push({
        version: nextVersion,
        updatedAt: now,
        actor: actor.email ?? actor.id,
        status: match.status,
        homeScore: match.homeScore,
        awayScore: match.awayScore,
        validationStatus: match.validationStatus,
        note: justification,
      })

      const decisionId = `DEC-ADMIN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`
      match.priorDecisions.unshift({
        decisionId,
        actionType: payload.arbitrationAction,
        retainedScore:
          match.homeScore !== null && match.awayScore !== null ? `${match.homeScore}–${match.awayScore}` : '—',
        retainedStatus: match.status,
        decidedBy: actor.email ?? actor.id,
        decidedAt: now,
        justification,
        evidenceUrls: match.sources.map((s) => s.url),
      })

      appendAudit(store, actor, {
        action: `arbitrate_match:${payload.arbitrationAction}`,
        targetType: 'match',
        targetId: match.dedupeKey,
        beforeState: before,
        afterState: {
          status: match.status,
          homeScore: match.homeScore,
          awayScore: match.awayScore,
          validationStatus: match.validationStatus,
          decisionId,
        },
        justification,
      })
      message = `Arbitrage enregistré (${decisionId}) pour ${match.homeName} – ${match.awayName}.`
      extra = { decisionId }
      break
    }

    case 'run_dry_collection': {
      const season = payload.season && /^20\d{2}-20\d{2}$/.test(payload.season) ? payload.season : store.season
      const dryRunDir = path.join(os.tmpdir(), 'onze-ci-admin-dry-run')
      const aliasExportPath = path.join(os.tmpdir(), 'onze-ci-approved-aliases.json')
      fs.writeFileSync(aliasExportPath, JSON.stringify(getApprovedAliasesPayload(sourceEnv), null, 2), 'utf-8')
      const result = runStagingPipelineFromServer(
        {
          mode: 'dry-run',
          season,
          confirmIsolatedStaging: false,
          dryRunDir,
        },
        sourceEnv,
      )
      store.lastDryRunSummary = {
        ...result,
        ranAt: now,
        note: 'Exécution --dry-run locale strictement isolée (aucune écriture STAGING ni Production).',
      }
      appendAudit(store, actor, {
        action: 'run_dry_collection',
        targetType: 'pipeline',
        targetId: season,
        beforeState: null,
        afterState: { ok: result.ok, mode: 'dry-run', exitCode: result.exitCode },
        justification: `Relance contrôlée en mode --dry-run pour la saison ${season}.`,
      })
      message = result.ok
        ? `Collecte dry-run terminée pour ${season} (aucune écriture distante).`
        : `Collecte dry-run terminée avec avertissement : ${result.error ?? 'vérifier les sources'}.`
      extra = { dryRunResult: store.lastDryRunSummary }
      break
    }

    case 'check_staging_readonly': {
      const report = runReadOnlyStagingCheck(sourceEnv)
      extra = { stagingStatus: report }
      message = report.connection_ok
        ? 'Contrôle lecture seule STAGING réussi.'
        : `Contrôle lecture seule STAGING : ${report.blocking_reason ?? 'non configuré localement'}.`
      break
    }
  }

  writeStore(store, sourceEnv)
  return {
    ok: true,
    message,
    extra,
    state: getAdminGovernanceState(sourceEnv),
  }
}
