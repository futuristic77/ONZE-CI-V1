import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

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
import {
  GovernanceRepositoryError,
  type ApprovedAliasPayload,
  type GovernanceRepository,
  type InternalGovernanceStore,
} from './governance-repository.ts'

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

const SEED_TIMESTAMP = '2026-12-17T03:00:00Z'

const CANONICAL_SEED_CLUBS: CanonicalClubItem[] = [
  { canonicalSlug: 'afad-plateau', officialName: 'AFAD Plateau', shortName: 'AFAD', city: 'Abidjan · Plateau', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'asec-mimosas', officialName: 'ASEC Mimosas', shortName: 'ASEC', city: 'Abidjan · Sol Béni', stadium: 'Stade Félix Houphouët-Boigny', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'stella-club', officialName: 'Stella Club', shortName: 'STELLA', city: 'Abidjan · Adjamé', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'stade-abidjan', officialName: 'Stade d’Abidjan', shortName: 'STADE ABJ', city: 'Abidjan', stadium: 'Stade Félix Houphouët-Boigny', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'fc-san-pedro', officialName: 'FC San Pedro', shortName: 'SAN PEDRO', city: 'San-Pédro', stadium: 'Stade Laurent Pokou', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'soa', officialName: 'SOA', shortName: 'SOA', city: 'Yamoussoukro', stadium: 'Stade Charles Konan Banny', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'sol-fc', officialName: 'SOL FC', shortName: 'SOL FC', city: 'Abidjan · Abobo', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'isca', officialName: 'ISCA', shortName: 'ISCA', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'bouake-fc', officialName: 'Bouaké FC', shortName: 'BOUAKÉ', city: 'Bouaké', stadium: 'Stade de la Paix', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'fc-mouna', officialName: 'FC Mouna', shortName: 'MOUNA', city: 'Akoupé', stadium: 'Stade Henri Konan Bédié', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'es-agboville', officialName: 'ES Agboville', shortName: 'AGBOVILLE', city: 'Agboville', stadium: 'Stade d’Agboville', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'ofc-adiake', officialName: 'OFC Adiaké', shortName: 'ADIAKÉ', city: 'Adiaké', stadium: 'Stade Municipal Adiaké', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'yamoussoukro-fc', officialName: 'Yamoussoukro FC', shortName: 'YAMOUSSOUKRO', city: 'Yamoussoukro', stadium: 'Stade Charles Konan Banny', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'co-korhogo', officialName: 'CO Korhogo', shortName: 'KORHOGO', city: 'Korhogo', stadium: 'Stade Amadou Gon Coulibaly', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'lys-sassandra', officialName: 'LYS Sassandra', shortName: 'LYS', city: 'Sassandra', stadium: 'Stade Laurent Pokou', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'rca', officialName: 'RCA', shortName: 'RCA', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'zoman-fc', officialName: 'Zoman FC', shortName: 'ZOMAN', city: 'Abidjan', stadium: 'Stade Robert Champroux', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'us-tchologo', officialName: 'US Tchologo', shortName: 'TCHOLOGO', city: 'Ferkessédougou', stadium: 'Stade Municipal Ferkessédougou', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'asi-abengourou', officialName: 'ASI Abengourou', shortName: 'ASI', city: 'Abengourou', stadium: 'Stade Henri Konan Bédié', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'es-baffing', officialName: 'ES Bafing', shortName: 'BAFING', city: 'Touba', stadium: 'Stade Amadou Gon Coulibaly', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
  { canonicalSlug: 'denguele-odienne', officialName: 'AS Denguélé', shortName: 'DENGUÉLÉ', city: 'Odienné', stadium: 'Stade Municipal Odienné', isActive: true, createdAt: SEED_TIMESTAMP, updatedAt: SEED_TIMESTAMP, updatedBy: 'system:seed' },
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
    decidedAt: opts.decidedAt ?? (validationStatus === 'proposed' ? null : SEED_TIMESTAMP),
    deactivatedAt: opts.deactivatedAt ?? null,
    deactivationReason: opts.deactivationReason ?? null,
    createdAt: opts.createdAt ?? SEED_TIMESTAMP,
  }
}

export function createInitialGovernanceStore(): InternalGovernanceStore {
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
    makeAlias('al-sol-4', 'sol-fc', 'Stars Olympic Football Club d Abobo', 'canonical_baseline', 'approved', {
      sourceSample: 'Stars Olympic Football Club d-Abobo (variante séparée)',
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

  const clubHistory: ClubModificationEntry[] = [
    {
      id: 'ch-seed-sol',
      canonicalSlug: 'sol-fc',
      action: 'created',
      beforeState: null,
      afterState: { canonicalSlug: 'sol-fc', officialName: 'SOL FC', shortName: 'SOL FC', city: 'Abidjan · Abobo' },
      actor: 'system:seed',
      justification: 'Initialisation du référentiel canonique Ligue 1 (21 clubs).',
      createdAt: SEED_TIMESTAMP,
    },
  ]

  const aliasHistory: AliasHistoryEntry[] = [
    {
      id: 'ah-seed-sol3',
      aliasId: 'al-sol-3',
      action: 'proposed',
      canonicalSlug: 'sol-fc',
      normalizedAlias: 'stars olympic football club dabobo',
      previousState: null,
      newState: { validationStatus: 'proposed', rawAlias: "Stars Olympic Football Club d'Abobo" },
      actorId: 'collector:afad',
      actorEmail: null,
      reason: 'Proposition détectée sur fiche match AFAD J5 (attente validation humaine).',
      createdAt: SEED_TIMESTAMP,
    },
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
          observationStatus: 'accepted',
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
          observationStatus: 'accepted',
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
          observationStatus: 'rejected',
          rejectionReason: 'Divergence 1-1 écartée par arbitrage éditorial Phase 3.16B.',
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
          observationStatus: 'active',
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
          observationStatus: 'active',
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
          observationStatus: 'accepted',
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
          observationStatus: 'accepted',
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
          observationStatus: 'active',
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
          observationStatus: 'active',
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
          observationStatus: 'active',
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
      outcome: 'success',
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
      outcome: 'success',
      environment: 'local_sandbox',
    },
  ]

  return {
    version: 2,
    season: '2026-2027',
    clubs: CANONICAL_SEED_CLUBS,
    clubHistory,
    aliases: baselineAliases,
    aliasHistory,
    anomalies,
    matches,
    players,
    sources,
    auditLogs,
    lastDryRunSummary: null,
  }
}

export function resolveLocalGovernanceStorePath(sourceEnv: NodeJS.ProcessEnv = process.env): string {
  const override = (sourceEnv.ONZE_ADMIN_GOVERNANCE_PATH ?? '').trim()
  if (override) {
    if (override.includes('\0') || !override.toLowerCase().endsWith('.json')) {
      throw new GovernanceRepositoryError(
        400,
        'Chemin ONZE_ADMIN_GOVERNANCE_PATH invalide : un fichier .json valide sans caractère nul est requis.',
      )
    }
    return path.resolve(override)
  }
  const baseDir = path.resolve(process.cwd(), '.onze-local-data')
  const resolved = path.resolve(baseDir, 'admin-governance.json')
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new GovernanceRepositoryError(500, 'Confinement de chemin local invalide.')
  }
  return resolved
}

export function buildApprovedAliasesPayloadFromStore(store: InternalGovernanceStore): ApprovedAliasPayload {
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

function hydrateLegacyStore(raw: Partial<InternalGovernanceStore>): InternalGovernanceStore {
  const seed = createInitialGovernanceStore()
  return {
    version: typeof raw.version === 'number' ? raw.version : seed.version,
    season: typeof raw.season === 'string' && raw.season ? raw.season : seed.season,
    clubs: Array.isArray(raw.clubs) ? raw.clubs : seed.clubs,
    clubHistory: Array.isArray(raw.clubHistory) ? raw.clubHistory : seed.clubHistory,
    aliases: Array.isArray(raw.aliases) ? raw.aliases : seed.aliases,
    aliasHistory: Array.isArray(raw.aliasHistory) ? raw.aliasHistory : seed.aliasHistory,
    anomalies: Array.isArray(raw.anomalies) ? raw.anomalies : seed.anomalies,
    matches: Array.isArray(raw.matches) ? raw.matches : seed.matches,
    players: Array.isArray(raw.players) ? raw.players : seed.players,
    sources: Array.isArray(raw.sources) ? raw.sources : seed.sources,
    auditLogs: Array.isArray(raw.auditLogs)
      ? raw.auditLogs.map((entry) => ({
          ...entry,
          outcome: entry.outcome ?? 'success',
        }))
      : seed.auditLogs,
    lastDryRunSummary: raw.lastDryRunSummary ?? null,
  }
}

function validateStoreBeforeWrite(store: InternalGovernanceStore): void {
  if (!store || typeof store !== 'object') {
    throw new GovernanceRepositoryError(400, 'Structure du magasin de gouvernance invalide.')
  }
  if (
    !Array.isArray(store.clubs) ||
    !Array.isArray(store.aliases) ||
    !Array.isArray(store.anomalies) ||
    !Array.isArray(store.matches) ||
    !Array.isArray(store.auditLogs)
  ) {
    throw new GovernanceRepositoryError(400, 'Collections obligatoires manquantes dans le magasin local.')
  }
  const seenSlugs = new Set<string>()
  for (const club of store.clubs) {
    if (!club?.canonicalSlug || typeof club.officialName !== 'string') {
      throw new GovernanceRepositoryError(400, 'Entrée de club canonique invalide avant écriture.')
    }
    if (seenSlugs.has(club.canonicalSlug)) {
      throw new GovernanceRepositoryError(409, `Doublon critique détecté sur canonicalSlug=${club.canonicalSlug}.`)
    }
    seenSlugs.add(club.canonicalSlug)
  }
  for (const audit of store.auditLogs) {
    if (
      !audit?.id ||
      typeof audit.action !== 'string' ||
      typeof audit.targetId !== 'string' ||
      typeof audit.createdAt !== 'string' ||
      typeof audit.actorId !== 'string'
    ) {
      throw new GovernanceRepositoryError(400, 'Entrée du journal d’audit invalide avant écriture.')
    }
  }
}

function canonicalAuditSnapshot(entry: AdminAuditEntry): string {
  return JSON.stringify({
    id: entry.id,
    createdAt: entry.createdAt,
    actorId: entry.actorId,
    actorEmail: entry.actorEmail ?? null,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    beforeState: entry.beforeState ?? null,
    afterState: entry.afterState ?? null,
    justification: entry.justification,
    outcome: entry.outcome ?? 'success',
    environment: entry.environment,
  })
}

const memoryFallbackStores = new Map<string, InternalGovernanceStore>()
const storeMutexQueues = new Map<string, Promise<void>>()

/**
 * Local development repository backed by `.onze-local-data/admin-governance.json`
 * (or `ONZE_ADMIN_GOVERNANCE_PATH` in tests), with serialized FIFO lock,
 * atomic writes, JSON corruption protection, and strict append-only audit guard.
 */
export class LocalGovernanceRepository implements GovernanceRepository {
  private readonly filePath: string
  private readonly usesCustomPath: boolean

  constructor(sourceEnv: NodeJS.ProcessEnv = process.env) {
    this.usesCustomPath = Boolean((sourceEnv.ONZE_ADMIN_GOVERNANCE_PATH ?? '').trim())
    this.filePath = resolveLocalGovernanceStorePath(sourceEnv)
  }

  getStorageInfo(): GovernanceStorageInfo {
    const relativeDisplay = this.usesCustomPath
      ? path.basename(this.filePath)
      : path.relative(process.cwd(), this.filePath) || '.onze-local-data/admin-governance.json'
    return {
      adapter: 'LocalGovernanceRepository',
      environmentMode: 'local_dev_sandbox',
      isPersistentAcrossRestarts: true,
      isServerlessSafe: false,
      locationDisplay: relativeDisplay,
      limitationNotice:
        'Stockage fichier local de développement (.onze-local-data/). Non persistant en environnement serverless éphémère et ne remplace pas les triggers PostgreSQL + RLS Supabase STAGING.',
    }
  }

  async withTransaction<T>(fn: () => Promise<T> | T): Promise<T> {
    const previous = storeMutexQueues.get(this.filePath) ?? Promise.resolve()
    let release!: () => void
    const currentLock = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = previous.then(() => currentLock)
    storeMutexQueues.set(this.filePath, chained)

    await previous
    try {
      return await fn()
    } finally {
      release()
      if (storeMutexQueues.get(this.filePath) === chained) {
        storeMutexQueues.delete(this.filePath)
      }
    }
  }

  async loadStore(): Promise<InternalGovernanceStore> {
    return this.loadStoreSync()
  }

  private loadStoreSync(): InternalGovernanceStore {
    if (!fs.existsSync(this.filePath)) {
      const mem = memoryFallbackStores.get(this.filePath)
      if (mem) return structuredClone(mem)
      const initial = createInitialGovernanceStore()
      this.persistUnchecked(initial)
      return initial
    }

    let raw: string
    let parsed: Partial<InternalGovernanceStore>
    try {
      raw = fs.readFileSync(this.filePath, 'utf-8')
      parsed = JSON.parse(raw) as Partial<InternalGovernanceStore>
    } catch {
      // NEVER silently overwrite a corrupted store file — preserve evidence on disk and fail closed!
      throw new GovernanceRepositoryError(
        500,
        'Fichier local de gouvernance corrompu ou illisible : réinitialisation automatique bloquée pour préserver les données et le journal d’audit.',
      )
    }

    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.clubs) ||
      !Array.isArray(parsed.aliases) ||
      !Array.isArray(parsed.auditLogs)
    ) {
      throw new GovernanceRepositoryError(
        500,
        'Structure JSON du magasin local invalide : sauvegarde bloquée pour éviter toute perte de données.',
      )
    }

    const hydrated = hydrateLegacyStore(parsed)
    memoryFallbackStores.set(this.filePath, structuredClone(hydrated))
    return hydrated
  }

  async saveStore(nextStore: InternalGovernanceStore): Promise<void> {
    this.saveStoreSync(nextStore)
  }

  private saveStoreSync(nextStore: InternalGovernanceStore): void {
    validateStoreBeforeWrite(nextStore)

    // Enforce append-only audit integrity against BOTH on-disk store and memory mirror.
    let current: InternalGovernanceStore | null = null
    if (fs.existsSync(this.filePath)) {
      current = this.loadStoreSync()
    } else if (memoryFallbackStores.has(this.filePath)) {
      current = structuredClone(memoryFallbackStores.get(this.filePath)!)
    }

    if (current) {
      const nextById = new Map(nextStore.auditLogs.map((entry) => [entry.id, entry]))
      for (const existing of current.auditLogs) {
        const candidate = nextById.get(existing.id)
        if (!candidate) {
          throw new GovernanceRepositoryError(
            403,
            `Journal d’audit immuable : la suppression de l’événement '${existing.id}' est interdite.`,
          )
        }
        if (canonicalAuditSnapshot(candidate) !== canonicalAuditSnapshot(existing)) {
          throw new GovernanceRepositoryError(
            403,
            `Journal d’audit immuable : la modification de l’événement '${existing.id}' est interdite.`,
          )
        }
      }
    }

    this.persistUnchecked(nextStore)
  }

  async appendAuditEntry(entry: AdminAuditEntry): Promise<void> {
    return this.withTransaction(() => {
      const store = this.loadStoreSync()
      if (store.auditLogs.some((e) => e.id === entry.id)) {
        throw new GovernanceRepositoryError(409, `Entrée d'audit dupliquée : ${entry.id}`)
      }
      store.auditLogs.unshift(entry)
      this.saveStoreSync(store)
    })
  }

  async getAuditLogs(): Promise<readonly AdminAuditEntry[]> {
    return this.loadStoreSync().auditLogs
  }

  async getApprovedAliasesPayload(): Promise<ApprovedAliasPayload> {
    return buildApprovedAliasesPayloadFromStore(this.loadStoreSync())
  }

  private persistUnchecked(store: InternalGovernanceStore): void {
    validateStoreBeforeWrite(store)
    const snapshot = structuredClone(store)
    const tmpFile = `${this.filePath}.${process.pid}.${crypto.randomUUID().slice(0, 6)}.tmp`
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), { encoding: 'utf-8', mode: 0o600 })
      fs.renameSync(tmpFile, this.filePath)
      memoryFallbackStores.set(this.filePath, snapshot)
    } catch {
      try {
        if (fs.existsSync(tmpFile)) {
          fs.unlinkSync(tmpFile)
        }
      } catch {
        // Ignore temp cleanup errors
      }
      // If filesystem is read-only in a constrained dev environment, preserve in memory mirror.
      memoryFallbackStores.set(this.filePath, snapshot)
    }
  }
}
