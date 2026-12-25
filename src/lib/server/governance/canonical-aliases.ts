import type { CanonicalClubItem, ClubAliasItem } from '../../admin-types.ts'

/**
 * Single TypeScript canonical registry synchronized with `scraper/onze_scraper/canonical.py`.
 * Parity contract enforced by `scraper/tests/test_phase319_staging_integration.mjs`
 * and `scraper/tests/test_phase319_alias_sync.py`.
 */
export const CANONICAL_CLUBS: CanonicalClubItem[] = [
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

/**
 * Exact parity with Python `CLUB_ALIASES` in `scraper/onze_scraper/canonical.py`.
 * Note: editorial governance queue separates `proposed` aliases from `approved` aliases;
 * this baseline map feeds static parity checks and collision guards.
 */
export const BASELINE_CLUB_ALIASES: Record<string, string> = {
  afad: 'afad-plateau',
  'afad plateau': 'afad-plateau',
  'academie de football amadou diallo': 'afad-plateau',
  'afad djekanou': 'afad-plateau',
  asec: 'asec-mimosas',
  'asec mimosas': 'asec-mimosas',
  stella: 'stella-club',
  'stella club': 'stella-club',
  'stella dadjame': 'stella-club',
  'stella adjame': 'stella-club',
  'stella club dadjame': 'stella-club',
  'stella club adjame': 'stella-club',
  'stade dabidjan': 'stade-abidjan',
  'stade abidjan': 'stade-abidjan',
  'stade dbidjan': 'stade-abidjan',
  'san pedro': 'fc-san-pedro',
  'fc san pedro': 'fc-san-pedro',
  'san-pedro': 'fc-san-pedro',
  soa: 'soa',
  'so armee': 'soa',
  'societe omnisports de larmee': 'soa',
  'societe omnisports armee': 'soa',
  sol: 'sol-fc',
  'sol fc': 'sol-fc',
  'sol fc abobo': 'sol-fc',
  'stars olympic': 'sol-fc',
  'stars olympic fc': 'sol-fc',
  'stars olympic football club': 'sol-fc',
  'stars olympic football club dabobo': 'sol-fc',
  'stars olympic football club d abobo': 'sol-fc',
  isca: 'isca',
  'inova sca': 'isca',
  bouake: 'bouake-fc',
  'bouake fc': 'bouake-fc',
  'bouake football club': 'bouake-fc',
  mouna: 'fc-mouna',
  'fc mouna': 'fc-mouna',
  'mouna fc': 'fc-mouna',
  'es agboville': 'es-agboville',
  'es dagboville': 'es-agboville',
  'es agbolllive': 'es-agboville',
  'es bafing': 'es-baffing',
  'ofc adiake': 'ofc-adiake',
  'olympique fc dadiake': 'ofc-adiake',
  'olympique fc d adiake': 'ofc-adiake',
  yamoussoukro: 'yamoussoukro-fc',
  'yamoussoukro fc': 'yamoussoukro-fc',
  yakro: 'yamoussoukro-fc',
  'yakro fc': 'yamoussoukro-fc',
  korhogo: 'co-korhogo',
  'korhogo fc': 'co-korhogo',
  'co korhogo': 'co-korhogo',
  'co de korhogo': 'co-korhogo',
  'co de korhogo cw': 'co-korhogo',
  lys: 'lys-sassandra',
  'lys sassandra': 'lys-sassandra',
  rca: 'rca',
  'racing club dabidjan': 'rca',
  'racing club abidjan': 'rca',
  zoman: 'zoman-fc',
  'zoman fc': 'zoman-fc',
  'us tchologo': 'us-tchologo',
  'asi abengourou': 'asi-abengourou',
  'as denguele': 'denguele-odienne',
  denguele: 'denguele-odienne',
}

/**
 * Exact byte-for-byte behavioral mirror of Python `strip_accents_and_punct`.
 */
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

/**
 * Exact mirror of Python `slugify`.
 */
export function slugifyClubName(raw: string): string {
  return normalizeAliasKey(raw).replace(/ /g, '-')
}

export function normalizePlayerNameTokens(raw: string): string[] {
  const norm = normalizeAliasKey(raw)
  if (!norm) return []
  const parts = norm.split(' ').filter(Boolean)
  const longTokens = Array.from(new Set(parts.filter((p) => p.length >= 2))).sort()
  return longTokens.length > 0 ? longTokens : Array.from(new Set(parts)).sort()
}

export function playerTokenSignature(raw: string): string {
  return normalizePlayerNameTokens(raw).join(' ')
}

export function comparePlayerNames(
  nameA: string,
  nameB: string,
): { kind: 'exact' | 'token_reordered' | 'subset_tokens' | 'partial' | 'none'; confidence: number } {
  const normA = normalizeAliasKey(nameA)
  const normB = normalizeAliasKey(nameB)
  if (!normA || !normB) return { kind: 'none', confidence: 0 }
  if (normA === normB) return { kind: 'exact', confidence: 1 }

  const setA = new Set(normalizePlayerNameTokens(nameA))
  const setB = new Set(normalizePlayerNameTokens(nameB))
  if (setA.size === 0 || setB.size === 0) return { kind: 'none', confidence: 0 }

  let shared = 0
  for (const t of setA) {
    if (setB.has(t)) shared += 1
  }
  if (shared === setA.size && shared === setB.size) {
    return { kind: 'token_reordered', confidence: 0.96 }
  }
  const union = new Set([...setA, ...setB]).size
  const jaccard = union > 0 ? shared / union : 0
  if (shared >= 2 && (shared === setA.size || shared === setB.size)) {
    return { kind: 'subset_tokens', confidence: Number(Math.max(0.84, jaccard).toFixed(3)) }
  }
  if (shared >= 2 && jaccard >= 0.5) {
    return { kind: 'partial', confidence: Number(jaccard.toFixed(3)) }
  }
  return { kind: 'none', confidence: 0 }
}

export interface AliasCollisionCheck {
  collision: boolean
  sameClub: boolean
  normalizedAlias: string
  existingSlug: string | null
  existingAliasId: string | null
  reason: string | null
}

/**
 * Pure anti-collision check against a club list and active aliases (`proposed` | `approved`).
 * Never auto-merges two distinct canonical clubs.
 */
export function detectAliasCollision(
  clubs: CanonicalClubItem[],
  aliases: ClubAliasItem[],
  candidateAlias: string,
  targetSlug: string,
  excludeAliasId?: string,
): AliasCollisionCheck {
  const normalizedAlias = normalizeAliasKey(candidateAlias)
  if (!normalizedAlias) {
    return {
      collision: true,
      sameClub: false,
      normalizedAlias,
      existingSlug: null,
      existingAliasId: null,
      reason: "L'alias normalisé ne peut pas être vide.",
    }
  }
  const clubsBySlug = new Map(clubs.map((c) => [c.canonicalSlug, c]))
  if (!clubsBySlug.has(targetSlug)) {
    return {
      collision: true,
      sameClub: false,
      normalizedAlias,
      existingSlug: null,
      existingAliasId: null,
      reason: `Club canonique inconnu : ${targetSlug}.`,
    }
  }
  const conflict = aliases.find(
    (a) =>
      a.id !== excludeAliasId &&
      a.normalizedAlias === normalizedAlias &&
      (a.validationStatus === 'approved' || a.validationStatus === 'proposed'),
  )
  if (conflict) {
    const conflictClub = clubsBySlug.get(conflict.canonicalSlug)
    const sameClub = conflict.canonicalSlug === targetSlug
    return {
      collision: true,
      sameClub,
      normalizedAlias,
      existingSlug: conflict.canonicalSlug,
      existingAliasId: conflict.id,
      reason: sameClub
        ? `Doublon actif : l'alias normalisé « ${normalizedAlias} » existe déjà pour ${conflictClub?.officialName ?? targetSlug}.`
        : `Collision détectée : « ${normalizedAlias} » est déjà rattaché au club « ${conflictClub?.officialName ?? conflict.canonicalSlug} » (${conflict.canonicalSlug}). Aucune fusion automatique autorisée.`,
    }
  }
  return {
    collision: false,
    sameClub: false,
    normalizedAlias,
    existingSlug: null,
    existingAliasId: null,
    reason: null,
  }
}

export interface DynamicClubResolution {
  canonicalSlug: string
  canonicalName: string
  normalizedKey: string
  matched: boolean
  isPending: boolean
  provenance: string
}

/**
 * Resolves a raw club label strictly from `approved` aliases (never promoting `proposed`).
 */
export function resolveClubIdentity(
  clubs: CanonicalClubItem[],
  aliases: ClubAliasItem[],
  rawName: string,
): DynamicClubResolution {
  const normalizedKey = normalizeAliasKey(rawName)
  const clubsBySlug = new Map(clubs.map((c) => [c.canonicalSlug, c]))
  const approved = aliases.find(
    (a) => a.validationStatus === 'approved' && a.normalizedAlias === normalizedKey,
  )
  if (approved) {
    const club = clubsBySlug.get(approved.canonicalSlug)
    return {
      canonicalSlug: approved.canonicalSlug,
      canonicalName: club?.officialName ?? approved.canonicalSlug,
      normalizedKey,
      matched: true,
      isPending: false,
      provenance: approved.provenance,
    }
  }
  const pending = aliases.some(
    (a) => a.validationStatus === 'proposed' && a.normalizedAlias === normalizedKey,
  )
  return {
    canonicalSlug: slugifyClubName(rawName),
    canonicalName: rawName.replace(/\s+/g, ' ').trim(),
    normalizedKey,
    matched: false,
    isPending: pending,
    provenance: pending ? 'proposed_unvalidated' : 'unresolved',
  }
}

function makeSeedAlias(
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

export function buildSeedAliases(): ClubAliasItem[] {
  return [
    makeSeedAlias('al-afad-1', 'afad-plateau', 'AFAD Plateau', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-afad-2', 'afad-plateau', 'Académie de Football Amadou Diallo', 'afad', 'approved'),
    makeSeedAlias('al-asec-1', 'asec-mimosas', 'ASEC Mimosas', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-asec-2', 'asec-mimosas', 'ASEC', '10namic', 'approved'),
    makeSeedAlias('al-stella-1', 'stella-club', 'Stella Club', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-stella-2', 'stella-club', "Stella Club d'Adjamé", 'afad', 'approved'),
    makeSeedAlias('al-stade-1', 'stade-abidjan', 'Stade d’Abidjan', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-stade-2', 'stade-abidjan', "Stade d'Abidjan", '10namic', 'approved'),
    makeSeedAlias('al-sol-1', 'sol-fc', 'SOL FC', 'canonical_baseline', 'approved', { sourceSample: 'SOL FC (10NAMIC / Ligue 1)' }),
    makeSeedAlias('al-sol-2', 'sol-fc', 'Stars Olympic Football Club', 'afad', 'approved', { sourceSample: 'Stars Olympic Football Club (AFAD)' }),
    // Intentionally kept as `proposed` until explicit admin editorial validation.
    makeSeedAlias('al-sol-3', 'sol-fc', "Stars Olympic Football Club d'Abobo", 'afad', 'proposed', {
      sourceSample: "Stars Olympic Football Club d'Abobo (fiche match J5 AFAD)",
      confidence: 0.96,
    }),
    makeSeedAlias('al-yakro-1', 'yamoussoukro-fc', 'Yamoussoukro FC', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-yakro-2', 'yamoussoukro-fc', 'Yakro FC', 'editorial_phase_3.14b', 'approved', {
      decidedBy: 'system:editorial-arbitration-phase-3.14b',
      decidedAt: '2026-12-16T17:45:00Z',
    }),
    makeSeedAlias('al-agboville-1', 'es-agboville', 'ES Agboville', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-agboville-2', 'es-agboville', "ES d'Agboville", 'afad', 'approved'),
    makeSeedAlias('al-sanpedro-1', 'fc-san-pedro', 'FC San Pedro', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-soa-1', 'soa', 'SOA', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-isca-1', 'isca', 'ISCA', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-bouake-1', 'bouake-fc', 'Bouaké FC', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-mouna-1', 'fc-mouna', 'FC Mouna', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-adiake-1', 'ofc-adiake', 'OFC Adiaké', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-korhogo-1', 'co-korhogo', 'CO Korhogo', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-lys-1', 'lys-sassandra', 'LYS Sassandra', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-rca-1', 'rca', 'RCA', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-rca-2', 'rca', "Racing Club d'Abidjan", 'afad', 'approved'),
    makeSeedAlias('al-zoman-1', 'zoman-fc', 'Zoman FC', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-tchologo-1', 'us-tchologo', 'US Tchologo', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-asi-1', 'asi-abengourou', 'ASI Abengourou', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-baffing-1', 'es-baffing', 'ES Bafing', 'canonical_baseline', 'approved'),
    makeSeedAlias('al-denguele-1', 'denguele-odienne', 'AS Denguélé', 'canonical_baseline', 'approved'),
  ]
}
