import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import type {
  AdminAuditEntry,
  AdminMatchItem,
  AdminPlayerGovernanceItem,
  AdminSourceHealthItem,
  AnomalyProposalItem,
  CanonicalClubItem,
  ClubAliasItem,
} from '../../admin-types.ts'
import type { AdminActor } from '../admin-auth.ts'
import { CANONICAL_CLUBS, buildSeedAliases } from './canonical-aliases.ts'
import type {
  AliasHistoryWrite,
  ApprovedAliasRow,
  AuditWriteEntry,
  EditorialDecisionWrite,
  GovernanceRepository,
  GovernanceStore,
} from './repository.ts'

export function createInitialSandboxStore(): GovernanceStore {
  const baselineAliases = buildSeedAliases()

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
      protectionNotice:
        'Invariant Phase 3.16B / 3.17 verrouillé : J2 ASEC Mimosas – Stella Club (0–0, finished, validated) non modifiable.',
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
      protectionNotice:
        'Invariant Phase 3.17 verrouillé : J5 SOL FC – ES Agboville (1–1, pending) maintenu en attente pendant le développement.',
      authorityRecommendation: {
        recommendedSource: '10namic',
        primarySource: '10namic',
        secondarySource: 'afad',
        primaryWeight: 0.9,
        secondaryWeight: 0.8,
        rule: 'authority_hierarchy_advisory_never_newest_wins',
        noteFr:
          'Priorité consultative : 10NAMIC (0.90) sur AFAD (0.80). Invariant Phase 3.17 protégé — maintien en attente jusqu’à preuve officielle (1.00).',
      },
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
      authorityRecommendation: {
        recommendedSource: '10namic',
        primarySource: '10namic',
        secondarySource: 'afad',
        primaryWeight: 0.9,
        secondaryWeight: 0.8,
        rule: 'authority_hierarchy_advisory_never_newest_wins',
        noteFr:
          'Priorité consultative : 10NAMIC (0.90) sur AFAD (0.80). Jamais « le plus récent gagne » — validation humaine obligatoire (1.00).',
      },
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
      retryCount: 0,
      freshnessStatus: 'fresh',
      consecutiveFailures: 0,
      lastSuccessAt: '2026-12-17T03:35:00Z',
      authorityWeight: 0.9,
      staleAfterSeconds: 21600,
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
      retryCount: 0,
      freshnessStatus: 'fresh',
      consecutiveFailures: 0,
      lastSuccessAt: '2026-12-17T03:35:00Z',
      authorityWeight: 0.8,
      staleAfterSeconds: 43200,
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
      retryCount: 0,
      freshnessStatus: 'fresh',
      consecutiveFailures: 0,
      lastSuccessAt: '2026-12-17T03:35:00Z',
      authorityWeight: 0.8,
      staleAfterSeconds: 21600,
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
      retryCount: 0,
      freshnessStatus: 'stale',
      consecutiveFailures: 3,
      lastSuccessAt: null,
      authorityWeight: 0.7,
      staleAfterSeconds: 21600,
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
      note: 'Hors périmètre opérationnel gratuit (collecteurs publics 0 FCFA prioritaires).',
      retryCount: 0,
      freshnessStatus: 'unknown',
      consecutiveFailures: 0,
      lastSuccessAt: null,
      authorityWeight: 0.65,
      staleAfterSeconds: 21600,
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
    clubs: CANONICAL_CLUBS.map((c) => ({ ...c })),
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

export class SandboxGovernanceRepository implements GovernanceRepository {
  readonly mode = 'sandbox' as const
  readonly environment = 'local_sandbox' as const
  readonly environmentMode = 'local_sandbox_non_destructive' as const
  readonly stagingWritesDisabled = true
  private readonly filePath: string

  constructor(sourceEnv: NodeJS.ProcessEnv = process.env) {
    this.filePath = resolveGovernanceStorePath(sourceEnv)
  }

  private read(): GovernanceStore {
    if (!fs.existsSync(this.filePath)) {
      const initial = createInitialSandboxStore()
      this.write(initial)
      return initial
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as GovernanceStore
      if (!parsed || !Array.isArray(parsed.clubs) || !Array.isArray(parsed.aliases)) {
        throw new Error('Malformed sandbox governance store')
      }
      return parsed
    } catch {
      // Preserve corrupt file backup instead of silently destroying local diagnostic evidence.
      try {
        const backupPath = `${this.filePath}.corrupt.${Date.now()}.bak`
        fs.copyFileSync(this.filePath, backupPath)
      } catch {
        // Best-effort backup only.
      }
      const initial = createInitialSandboxStore()
      this.write(initial)
      return initial
    }
  }

  private write(store: GovernanceStore): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
    const tmpFile = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8')
    fs.renameSync(tmpFile, this.filePath)
  }

  private pushAudit(store: GovernanceStore, actor: AdminActor, entry: AuditWriteEntry): void {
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

  async loadStore(): Promise<GovernanceStore> {
    return this.read()
  }

  async loadApprovedAliases(): Promise<{ season: string; aliases: ApprovedAliasRow[] }> {
    const store = this.read()
    const clubsBySlug = new Map(store.clubs.map((c) => [c.canonicalSlug, c]))
    const aliases: ApprovedAliasRow[] = store.aliases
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
          validation_status: 'approved',
          decided_by: a.decidedBy,
          decided_at: a.decidedAt,
          source_sample: a.sourceSample,
        }
      })
    return { season: store.season, aliases }
  }

  async insertAlias(
    alias: ClubAliasItem,
    _history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<ClubAliasItem> {
    const store = this.read()
    store.aliases.unshift(alias)
    this.pushAudit(store, actor, audit)
    this.write(store)
    return alias
  }

  async updateAlias(
    alias: ClubAliasItem,
    _history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
    relatedAnomaliesToAccept: AnomalyProposalItem[] = [],
  ): Promise<ClubAliasItem> {
    const store = this.read()
    const idx = store.aliases.findIndex((a) => a.id === alias.id)
    if (idx !== -1) {
      store.aliases[idx] = alias
    } else {
      store.aliases.unshift(alias)
    }
    for (const anom of relatedAnomaliesToAccept) {
      const aIdx = store.anomalies.findIndex((x) => x.proposalId === anom.proposalId)
      if (aIdx !== -1) {
        store.anomalies[aIdx] = anom
      }
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
    return alias
  }

  async deleteDraftAlias(
    aliasId: string,
    _history: AliasHistoryWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    const store = this.read()
    const idx = store.aliases.findIndex((a) => a.id === aliasId)
    if (idx !== -1) {
      store.aliases.splice(idx, 1)
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
  }

  async updateClubIdentity(
    club: CanonicalClubItem,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<CanonicalClubItem> {
    const store = this.read()
    const idx = store.clubs.findIndex((c) => c.canonicalSlug === club.canonicalSlug)
    if (idx !== -1) {
      store.clubs[idx] = { ...club }
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
    return { ...club }
  }

  async upsertAnomalies(anomalies: AnomalyProposalItem[], actor: AdminActor, audit: AuditWriteEntry): Promise<void> {
    const store = this.read()
    const existingIds = new Set(store.anomalies.map((a) => a.proposalId))
    for (const item of anomalies) {
      if (!existingIds.has(item.proposalId)) {
        store.anomalies.unshift(item)
      }
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
  }

  async updateAnomalyReview(
    anomaly: AnomalyProposalItem,
    actor: AdminActor,
    audit: AuditWriteEntry,
    approvedAlias?: { alias: ClubAliasItem; history: AliasHistoryWrite },
  ): Promise<void> {
    const store = this.read()
    const idx = store.anomalies.findIndex((a) => a.proposalId === anomaly.proposalId)
    if (idx !== -1) {
      store.anomalies[idx] = anomaly
    }
    if (approvedAlias) {
      const alIdx = store.aliases.findIndex((a) => a.id === approvedAlias.alias.id)
      if (alIdx !== -1) {
        store.aliases[alIdx] = approvedAlias.alias
      }
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
  }

  async recordEditorialDecision(
    decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    const store = this.read()
    const retained = decision.retainedValues ?? {}
    if (decision.entityType === 'player') {
      const idx = store.players.findIndex((p) => p.dedupeKey === decision.dedupeKey || p.id === decision.dedupeKey)
      if (idx !== -1) {
        const cur = store.players[idx]
        store.players[idx] = {
          ...cur,
          fullName: typeof retained.full_name === 'string' && retained.full_name ? retained.full_name : cur.fullName,
          clubSlug: typeof retained.club_slug === 'string' && retained.club_slug ? retained.club_slug : cur.clubSlug,
          clubName: typeof retained.club_name === 'string' && retained.club_name ? retained.club_name : cur.clubName,
          shirtNumber: retained.shirt_number !== undefined ? (retained.shirt_number as number | null) : cur.shirtNumber,
          positionCode: retained.position_code !== undefined ? (retained.position_code as string | null) : cur.positionCode,
          positionLabel: typeof retained.position_label === 'string' ? retained.position_label : cur.positionLabel,
          nationality: retained.nationality !== undefined ? (retained.nationality as string | null) : cur.nationality,
          dateOfBirth: retained.date_of_birth !== undefined ? (retained.date_of_birth as string | null) : cur.dateOfBirth,
          age: retained.age !== undefined ? (retained.age as number | null) : cur.age,
          height: retained.height !== undefined ? (retained.height as string | null) : cur.height,
          weight: retained.weight !== undefined ? (retained.weight as string | null) : cur.weight,
          seasonStats: retained.season_stats !== undefined
            ? (retained.season_stats as typeof cur.seasonStats)
            : cur.seasonStats,
          clubTransferHistory: Array.isArray(retained.club_transfer_history)
            ? (retained.club_transfer_history as typeof cur.clubTransferHistory)
            : cur.clubTransferHistory,
          duplicateResolution:
            typeof retained.duplicate_resolution === 'string'
              ? (retained.duplicate_resolution as typeof cur.duplicateResolution)
              : cur.duplicateResolution,
          clubOwnershipVerified:
            typeof retained.club_ownership_verified === 'boolean'
              ? retained.club_ownership_verified
              : cur.clubOwnershipVerified,
          seasonVerified:
            typeof retained.season_verified === 'boolean'
              ? retained.season_verified
              : cur.seasonVerified,
          validationStatus: decision.setValidated
            ? 'validated'
            : decision.actionType === 'reject_proposal'
              ? 'rejected'
              : 'pending',
          quarantineReason: decision.setValidated ? null : cur.quarantineReason,
        }
      }
    } else if (decision.entityType === 'standing' && Array.isArray(store.standings)) {
      const idx = store.standings.findIndex((s) => s.dedupeKey === decision.dedupeKey || s.id === decision.dedupeKey)
      if (idx !== -1) {
        const cur = store.standings[idx]
        store.standings[idx] = {
          ...cur,
          rank: typeof retained.rank === 'number' ? retained.rank : cur.rank,
          played: typeof retained.played === 'number' ? retained.played : cur.played,
          won: typeof retained.won === 'number' ? retained.won : cur.won,
          drawn: typeof retained.drawn === 'number' ? retained.drawn : cur.drawn,
          lost: typeof retained.lost === 'number' ? retained.lost : cur.lost,
          goalsFor: typeof retained.goals_for === 'number' ? retained.goals_for : cur.goalsFor,
          goalsAgainst: typeof retained.goals_against === 'number' ? retained.goals_against : cur.goalsAgainst,
          points: typeof retained.points === 'number' ? retained.points : cur.points,
          validationStatus: decision.setValidated
            ? 'validated'
            : decision.actionType === 'reject_proposal'
              ? 'rejected'
              : 'pending',
          hasDiscrepancy: !decision.setValidated && cur.hasDiscrepancy,
          updatedAt: decision.decidedAt,
        }
      }
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
  }

  async recordMatchArbitration(
    match: AdminMatchItem,
    _decision: EditorialDecisionWrite,
    actor: AdminActor,
    audit: AuditWriteEntry,
  ): Promise<void> {
    const store = this.read()
    const idx = store.matches.findIndex((m) => m.id === match.id || m.dedupeKey === match.dedupeKey)
    if (idx !== -1) {
      store.matches[idx] = match
    }
    this.pushAudit(store, actor, audit)
    this.write(store)
  }

  async recordDryRunSummary(summary: Record<string, unknown>, actor: AdminActor, audit: AuditWriteEntry): Promise<void> {
    const store = this.read()
    store.lastDryRunSummary = summary
    this.pushAudit(store, actor, audit)
    this.write(store)
  }
}

export function loadSandboxStoreSync(sourceEnv: NodeJS.ProcessEnv = process.env): GovernanceStore {
  const repo = new SandboxGovernanceRepository(sourceEnv)
  const filePath = resolveGovernanceStorePath(sourceEnv)
  if (!fs.existsSync(filePath)) {
    const initial = createInitialSandboxStore()
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmpFile, JSON.stringify(initial, null, 2), 'utf-8')
    fs.renameSync(tmpFile, filePath)
    return initial
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf-8')
    const parsed = JSON.parse(raw) as GovernanceStore
    if (!parsed || !Array.isArray(parsed.clubs) || !Array.isArray(parsed.aliases)) {
      throw new Error('Malformed sandbox governance store')
    }
    return parsed
  } catch {
    void repo
    return createInitialSandboxStore()
  }
}
