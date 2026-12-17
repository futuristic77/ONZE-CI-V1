export type PlayerPositionGroup = 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'

export type OutfieldAttributeKey = 'vit' | 'tir' | 'pas' | 'dri' | 'def' | 'phy'
export type GoalkeeperAttributeKey = 'plo' | 'jpd' | 'ref' | 'pla' | 'prb' | 'phy'
export type PlayerAttributeKey = OutfieldAttributeKey | GoalkeeperAttributeKey

export type OutfieldRatings = Record<OutfieldAttributeKey, number>
export type GoalkeeperRatings = Record<GoalkeeperAttributeKey, number>

export type EvaluationStatus = 'unavailable' | 'calculated' | 'manual_validated'

export interface AttributeDefinition<K extends string = string> {
  key: K
  code: string
  label: string
}

export const OUTFIELD_ATTRIBUTE_DEFINITIONS: readonly AttributeDefinition<OutfieldAttributeKey>[] = [
  { key: 'vit', code: 'VIT', label: 'Vitesse' },
  { key: 'tir', code: 'TIR', label: 'Tir' },
  { key: 'pas', code: 'PAS', label: 'Passes' },
  { key: 'dri', code: 'DRI', label: 'Dribble' },
  { key: 'def', code: 'DEF', label: 'Défense' },
  { key: 'phy', code: 'PHY', label: 'Physique' },
] as const

export const GOALKEEPER_ATTRIBUTE_DEFINITIONS: readonly AttributeDefinition<GoalkeeperAttributeKey>[] = [
  { key: 'plo', code: 'PLO', label: 'Plongeon' },
  { key: 'jpd', code: 'JPD', label: 'Jeu au pied' },
  { key: 'ref', code: 'REF', label: 'Réflexes' },
  { key: 'pla', code: 'PLA', label: 'Placement' },
  { key: 'prb', code: 'PRB', label: 'Prise de balle' },
  { key: 'phy', code: 'PHY', label: 'Physique' },
] as const

export const GOALKEEPER_WEIGHTS: Readonly<Record<GoalkeeperAttributeKey, number>> = {
  ref: 0.26,
  plo: 0.22,
  pla: 0.20,
  prb: 0.16,
  jpd: 0.09,
  phy: 0.07,
}

export const OUTFIELD_WEIGHTS_BY_ROLE: Readonly<Record<string, Readonly<Record<OutfieldAttributeKey, number>>>> = {
  // Défenseurs
  DC: { def: 0.34, phy: 0.24, pas: 0.15, vit: 0.14, dri: 0.08, tir: 0.05 },
  DEF: { def: 0.34, phy: 0.24, pas: 0.15, vit: 0.14, dri: 0.08, tir: 0.05 },
  DG: { vit: 0.24, def: 0.24, pas: 0.20, phy: 0.16, dri: 0.12, tir: 0.04 },
  DD: { vit: 0.24, def: 0.24, pas: 0.20, phy: 0.16, dri: 0.12, tir: 0.04 },
  // Milieux
  MDC: { def: 0.26, pas: 0.23, phy: 0.21, dri: 0.13, vit: 0.11, tir: 0.06 },
  MC: { pas: 0.28, dri: 0.22, vit: 0.14, phy: 0.14, tir: 0.12, def: 0.10 },
  MIL: { pas: 0.28, dri: 0.22, vit: 0.14, phy: 0.14, tir: 0.12, def: 0.10 },
  MOC: { pas: 0.27, dri: 0.26, tir: 0.20, vit: 0.15, phy: 0.08, def: 0.04 },
  MG: { vit: 0.23, pas: 0.24, dri: 0.24, tir: 0.15, phy: 0.08, def: 0.06 },
  MD: { vit: 0.23, pas: 0.24, dri: 0.24, tir: 0.15, phy: 0.08, def: 0.06 },
  // Attaquants
  AD: { vit: 0.27, dri: 0.27, tir: 0.24, pas: 0.14, phy: 0.06, def: 0.02 },
  AG: { vit: 0.27, dri: 0.27, tir: 0.24, pas: 0.14, phy: 0.06, def: 0.02 },
  BU: { tir: 0.34, vit: 0.22, dri: 0.20, phy: 0.13, pas: 0.08, def: 0.03 },
  AT: { tir: 0.32, dri: 0.23, vit: 0.21, pas: 0.13, phy: 0.08, def: 0.03 },
  ATT: { tir: 0.32, vit: 0.23, dri: 0.22, pas: 0.11, phy: 0.09, def: 0.03 },
}

export const OUTFIELD_WEIGHTS_BY_GROUP: Readonly<Record<Exclude<PlayerPositionGroup, 'Gardiens'>, Readonly<Record<OutfieldAttributeKey, number>>>> = {
  Défenseurs: OUTFIELD_WEIGHTS_BY_ROLE.DEF,
  Milieux: OUTFIELD_WEIGHTS_BY_ROLE.MC,
  Attaquants: OUTFIELD_WEIGHTS_BY_ROLE.ATT,
}

export interface EvaluatedAttributeItem {
  key: string
  code: string
  label: string
  value: number | null
  weight: number
}

export interface PlayerEvaluationHistoryEntry {
  season: string
  recordedAt: string
  overall: number | null
  status: EvaluationStatus
  method: string
  actor: string
  note?: string
}

export interface PlayerEvaluationOverride {
  status: 'calculated' | 'manual_validated'
  overall?: number | null
  attributes?: Partial<Record<string, number | null>> | null
  method?: string
  updatedBy?: string | null
  updatedAt?: string | null
  justification?: string | null
  history?: PlayerEvaluationHistoryEntry[]
}

export interface PlayerEvaluationResult {
  /** Note générale ONZE CI sur 100 (distincte d'une note de match). Null si données insuffisantes. */
  overall: number | null
  /** Toujours 'season_overall' pour éviter toute confusion avec les notes de match (1-10). */
  evaluationScope: 'season_overall'
  status: EvaluationStatus
  statusLabel: string
  attributeSet: 'goalkeeper' | 'outfield'
  positionCodeResolved: string
  attributes: EvaluatedAttributeItem[]
  formulaSummary: string
  unavailableReason: string | null
  validatedBy: string | null
  validatedAt: string | null
  justification: string | null
  history: PlayerEvaluationHistoryEntry[]
}

export function normalizePositionToGroup(
  rawCode?: string | null,
  rawLabel?: string | null,
): PlayerPositionGroup {
  const code = (rawCode ?? '').trim().toUpperCase()
  const label = (rawLabel ?? '').trim().toLowerCase()

  if (code === 'GB' || code === 'GK' || label.includes('gardien') || label.includes('goalkeeper')) {
    return 'Gardiens'
  }
  if (
    code === 'DC' ||
    code === 'DG' ||
    code === 'DD' ||
    code === 'DEF' ||
    label.includes('défenseur') ||
    label.includes('defenseur') ||
    label.includes('defender')
  ) {
    return 'Défenseurs'
  }
  if (
    code === 'MC' ||
    code === 'MDC' ||
    code === 'MOC' ||
    code === 'MG' ||
    code === 'MD' ||
    code === 'MIL' ||
    label.includes('milieu') ||
    label.includes('meneur') ||
    label.includes('midfielder')
  ) {
    return 'Milieux'
  }
  if (
    code === 'ATT' ||
    code === 'BU' ||
    code === 'AD' ||
    code === 'AG' ||
    code === 'AT' ||
    label.includes('attaquant') ||
    label.includes('ailier') ||
    label.includes('avant') ||
    label.includes('buteur') ||
    label.includes('striker') ||
    label.includes('forward')
  ) {
    return 'Attaquants'
  }
  return 'Milieux'
}

export function isValidAttributeScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 99
}

export function clampOverallScore(value: number): number {
  return Math.max(40, Math.min(99, Math.round(value)))
}

export function getPositionWeights(
  positionGroup: PlayerPositionGroup,
  positionCode?: string | null,
): { attributeSet: 'goalkeeper' | 'outfield'; positionCodeResolved: string; weights: Record<string, number>; formulaSummary: string } {
  const cleanCode = (positionCode ?? '').trim().toUpperCase()
  if (positionGroup === 'Gardiens') {
    const weights = { ...GOALKEEPER_WEIGHTS }
    return {
      attributeSet: 'goalkeeper',
      positionCodeResolved: 'GB',
      weights,
      formulaSummary: GOALKEEPER_ATTRIBUTE_DEFINITIONS.map(
        (d) => `${Math.round(weights[d.key] * 100)}% ${d.code}`,
      ).join(' · '),
    }
  }

  const roleWeights = OUTFIELD_WEIGHTS_BY_ROLE[cleanCode] ?? OUTFIELD_WEIGHTS_BY_GROUP[positionGroup]
  const resolvedCode = OUTFIELD_WEIGHTS_BY_ROLE[cleanCode]
    ? cleanCode
    : positionGroup === 'Défenseurs'
      ? 'DEF'
      : positionGroup === 'Milieux'
        ? 'MC'
        : 'ATT'

  return {
    attributeSet: 'outfield',
    positionCodeResolved: resolvedCode,
    weights: { ...roleWeights },
    formulaSummary: OUTFIELD_ATTRIBUTE_DEFINITIONS.map(
      (d) => `${Math.round(roleWeights[d.key] * 100)}% ${d.code}`,
    ).join(' · '),
  }
}

export interface ComputeEvaluationInput {
  positionGroup: PlayerPositionGroup
  positionCode?: string | null
  outfieldAttributes?: Partial<Record<OutfieldAttributeKey, number | null>> | null
  goalkeeperAttributes?: Partial<Record<GoalkeeperAttributeKey, number | null>> | null
  manualOverride?: PlayerEvaluationOverride | null
  unavailableReason?: string | null
}

/**
 * Modèle documenté et pondéré par poste de la note générale ONZE CI (/100).
 * - N'utilise jamais de moyenne arithmétique arbitraire.
 * - N'utilise jamais les attributs de joueur de champ pour un gardien.
 * - N'attribue jamais de note artificielle lorsque les données d'attributs fiables sont absentes.
 */
export function computePlayerEvaluation(input: ComputeEvaluationInput): PlayerEvaluationResult {
  const { attributeSet, positionCodeResolved, weights, formulaSummary } = getPositionWeights(
    input.positionGroup,
    input.positionCode,
  )

  const definitions =
    attributeSet === 'goalkeeper' ? GOALKEEPER_ATTRIBUTE_DEFINITIONS : OUTFIELD_ATTRIBUTE_DEFINITIONS

  const override = input.manualOverride ?? null
  const overrideAttrs = override?.attributes ?? null
  const baseAttrs: Partial<Record<string, number | null>> =
    attributeSet === 'goalkeeper'
      ? (input.goalkeeperAttributes ?? {})
      : (input.outfieldAttributes ?? {})

  const attributes: EvaluatedAttributeItem[] = definitions.map((def) => {
    const candidate =
      overrideAttrs && Object.prototype.hasOwnProperty.call(overrideAttrs, def.key)
        ? overrideAttrs[def.key]
        : baseAttrs[def.key]
    return {
      key: def.key,
      code: def.code,
      label: def.label,
      value: isValidAttributeScore(candidate) ? Math.round(candidate) : null,
      weight: weights[def.key] ?? 0,
    }
  })

  const allAttributesValid = attributes.every((a) => a.value !== null)

  // Cas 1 : Validation manuelle avec note explicite ou attributs complets validés manuellement
  if (override && override.status === 'manual_validated') {
    const manualOverallValid = isValidAttributeScore(override.overall)
    if (manualOverallValid || allAttributesValid) {
      const computedWeighted = allAttributesValid
        ? clampOverallScore(
            attributes.reduce((sum, item) => sum + (item.value ?? 0) * item.weight, 0),
          )
        : null
      const finalOverall = manualOverallValid
        ? clampOverallScore(override.overall as number)
        : computedWeighted

      return {
        overall: finalOverall,
        evaluationScope: 'season_overall',
        status: 'manual_validated',
        statusLabel: 'Validée manuellement',
        attributeSet,
        positionCodeResolved,
        attributes,
        formulaSummary,
        unavailableReason: null,
        validatedBy: override.updatedBy ?? null,
        validatedAt: override.updatedAt ?? null,
        justification: override.justification ?? null,
        history: Array.isArray(override.history) ? override.history : [],
      }
    }
  }

  // Cas 2 : Données insuffisantes -> jamais de note artificielle
  if (!allAttributesValid) {
    return {
      overall: null,
      evaluationScope: 'season_overall',
      status: 'unavailable',
      statusLabel: 'Évaluation indisponible',
      attributeSet,
      positionCodeResolved,
      attributes,
      formulaSummary,
      unavailableReason:
        input.unavailableReason ??
        'Données individuelles ou attributs vérifiés insuffisants pour calculer une note générale fiable.',
      validatedBy: null,
      validatedAt: null,
      justification: null,
      history: Array.isArray(override?.history) ? override.history : [],
    }
  }

  // Cas 3 : Évaluation calculée via la pondération officielle par poste
  const weightedSum = attributes.reduce((sum, item) => sum + (item.value ?? 0) * item.weight, 0)
  const calculatedOverall = clampOverallScore(weightedSum)

  return {
    overall: calculatedOverall,
    evaluationScope: 'season_overall',
    status: 'calculated',
    statusLabel: 'Calculée (modèle pondéré)',
    attributeSet,
    positionCodeResolved,
    attributes,
    formulaSummary,
    unavailableReason: null,
    validatedBy: override?.updatedBy ?? null,
    validatedAt: override?.updatedAt ?? null,
    justification: override?.justification ?? null,
    history: Array.isArray(override?.history) ? override.history : [],
  }
}

export type RatingTone = 'elite' | 'strong' | 'solid' | 'developing' | 'unavailable'

export function getRatingTone(overall: number | null): RatingTone {
  if (overall === null) return 'unavailable'
  if (overall >= 85) return 'elite'
  if (overall >= 78) return 'strong'
  if (overall >= 70) return 'solid'
  return 'developing'
}

export function getRatingToneColors(overall: number | null): {
  text: string
  accent: string
  subtleBg: string
} {
  switch (getRatingTone(overall)) {
    case 'elite':
      return { text: '#045D30', accent: '#0EA652', subtleBg: 'rgba(14, 166, 82, 0.10)' }
    case 'strong':
      return { text: '#0B6E3A', accent: '#16A34A', subtleBg: 'rgba(22, 163, 74, 0.09)' }
    case 'solid':
      return { text: '#B45309', accent: '#F27D16', subtleBg: 'rgba(242, 125, 22, 0.10)' }
    case 'developing':
      return { text: '#334155', accent: '#64748B', subtleBg: 'rgba(100, 116, 139, 0.10)' }
    case 'unavailable':
    default:
      return { text: '#64748B', accent: '#94A3B8', subtleBg: 'rgba(148, 163, 184, 0.10)' }
  }
}
