import type { PublicPlayerRecord } from './player-analytics.ts'

export type WatchlistCategoryId =
  | 'headline'
  | 'offensive'
  | 'midfield'
  | 'defense'
  | 'goalkeeper'
  | 'youth'

export interface WatchlistEditorialSlotConfig {
  playerSlug: string
  category: WatchlistCategoryId
  editorialTag: string
  headline: string
  summary: string
  season?: string
}

export interface WatchlistSpotlightEntry {
  player: PublicPlayerRecord
  category: WatchlistCategoryId
  editorialTag: string
  headline: string
  summary: string
}

export interface WatchlistCategorySection {
  id: Exclude<WatchlistCategoryId, 'headline'>
  kicker: string
  title: string
  description: string
  items: WatchlistSpotlightEntry[]
}

export interface WatchlistPageModel {
  headline: WatchlistSpotlightEntry | null
  sections: WatchlistCategorySection[]
  totalCurated: number
}

export const YOUTH_MAX_AGE_VERIFIED = 22

/**
 * Configuration éditoriale extensible des « Joueurs à suivre » ONZE CI.
 * Modifier cette liste suffit pour faire évoluer la sélection sans retoucher le composant principal.
 */
export const WATCHLIST_EDITORIAL_CONFIG: readonly WatchlistEditorialSlotConfig[] = [
  {
    playerSlug: 'koffi-yao',
    category: 'headline',
    editorialTag: 'JOUEUR À LA UNE',
    headline: 'Le patron technique de l’entrejeu mimosas',
    summary:
      'Volume de jeu constant, projection dans la surface et influence décisive sur chaque temps fort de l’ASEC Mimosas.',
  },
  {
    playerSlug: 's-traore',
    category: 'offensive',
    editorialTag: 'FINISSEUR PUR',
    headline: 'Référence axiale de l’AFAD Plateau',
    summary:
      'Présence aérienne, appels entre les centraux et sang-froid dans les seize mètres adverses.',
  },
  {
    playerSlug: 's-kone',
    category: 'offensive',
    editorialTag: 'PERCUSSION',
    headline: 'L’accélérateur du Stade d’Abidjan',
    summary:
      'Ruptures en profondeur et régularité devant le but pour étirer les blocs défensifs de Ligue 1.',
  },
  {
    playerSlug: 'k-doumbia',
    category: 'offensive',
    editorialTag: 'CRÉATEUR EXCENTRÉ',
    headline: 'Justesse du pied gauche chez les Magnans',
    summary:
      'Qualité de centre, élimination sur le premier appui et sens du dernier décalage pour ses partenaires.',
  },
  {
    playerSlug: 'd-zokora',
    category: 'midfield',
    editorialTag: 'ÉQUILIBRE',
    headline: 'Sentinelle et relanceur du FC San Pedro',
    summary:
      'Lecture des transitions, agressivité propre à la récupération et première passe vers l’avant.',
  },
  {
    playerSlug: 'y-fofana',
    category: 'midfield',
    editorialTag: 'MENEUR',
    headline: 'La touche créative dans les petits espaces',
    summary:
      'Prise d’information rapide entre les lignes, coups de pied arrêtés précis et passes cachées.',
  },
  {
    playerSlug: 'o-diakite',
    category: 'midfield',
    editorialTag: 'PROJECTION',
    headline: 'Moteur de Lys Sassandra',
    summary:
      'Capable de casser les lignes balle au pied et de répéter les efforts box-to-box sur 90 minutes.',
  },
  {
    playerSlug: 'm-kouadio',
    category: 'defense',
    editorialTag: 'PATRON DÉFENSIF',
    headline: 'Solidité aérienne et lecture des duels',
    summary:
      'Maîtrise de la profondeur, placement sûr dans l’axe et première relance du pied gauche.',
  },
  {
    playerSlug: 'kanon',
    category: 'defense',
    editorialTag: 'EXPÉRIENCE',
    headline: 'Sérénité de la charnière jaune et noir',
    summary:
      'Anticipation des trajectoires, calme sous pressing et leadership dans l’organisation défensive.',
  },
  {
    playerSlug: 'a-ouattara',
    category: 'defense',
    editorialTag: 'COULOIR ACTIF',
    headline: 'Dédoublements incessants côté droit',
    summary:
      'Apporte de la largeur au Stade d’Abidjan tout en fermant son couloir sur les transitions.',
  },
  {
    playerSlug: 'a-diallo',
    category: 'goalkeeper',
    editorialTag: 'DERNIER REMPART',
    headline: 'Réflexes et relances propres au Plateau',
    summary:
      'Décisif sur sa ligne et précieux pour initier les sorties de balle sous pression.',
  },
  {
    playerSlug: 'b-cisse',
    category: 'goalkeeper',
    editorialTag: 'AUTORITÉ',
    headline: 'Régularité dans les buts pétroliers',
    summary:
      'Sorties opportunes dans les pieds et bonne lecture des ballons dans le dos de sa défense.',
  },
  {
    playerSlug: 'y-fofana',
    category: 'youth',
    editorialTag: 'RÉVÉLATION · U21',
    headline: 'Maturité technique dès ses 20 ans',
    summary:
      'S’impose dans les matchs à haute intensité par la qualité de sa première touche et sa vision.',
  },
  {
    playerSlug: 'c-bamba',
    category: 'youth',
    editorialTag: 'ESPOIR · 21 ANS',
    headline: 'Vitesse et percussion sur l’aile droite',
    summary:
      'Provoque balle au pied sur chaque possession et multiplie les centres tendus dans la zone décisive.',
  },
  {
    playerSlug: 's-kone',
    category: 'youth',
    editorialTag: 'JEUNE TALENT · 22 ANS',
    headline: 'Efficacité précoce en pointe',
    summary:
      'Enchaîne les appels tranchants et confirme sa progression devant le but cette saison.',
  },
]

const SECTION_META: readonly Omit<WatchlistCategorySection, 'items'>[] = [
  {
    id: 'offensive',
    kicker: 'ANIMATION OFFENSIVE',
    title: 'Talents offensifs',
    description: 'Buteurs, ailiers percutants et finisseurs qui font basculer les rencontres.',
  },
  {
    id: 'midfield',
    kicker: 'CONTRÔLE DU JEU',
    title: 'Milieux à suivre',
    description: 'Régulateurs, récupérateurs et meneurs qui dictent le rythme du championnat.',
  },
  {
    id: 'defense',
    kicker: 'ASSISE DÉFENSIVE',
    title: 'Défenseurs à suivre',
    description: 'Centraux dominants dans les duels et latéraux décisifs des deux côtés du terrain.',
  },
  {
    id: 'goalkeeper',
    kicker: 'DANS LA CAGE',
    title: 'Gardiens à suivre',
    description: 'Évalués avec leurs six attributs spécifiques (plongeon, jeu au pied, réflexes, placement, prise de balle, physique).',
  },
  {
    id: 'youth',
    kicker: 'ÂGE VÉRIFIÉ ≤ 22 ANS',
    title: 'Jeunes talents et révélations',
    description: 'Sélection strictement réservée aux joueurs dont l’âge réel connu est inférieur ou égal à 22 ans.',
  },
]

function buildDefaultSummary(player: PublicPlayerRecord): string {
  if (player.strengths.length > 0) {
    return `Points forts observés : ${player.strengths.slice(0, 2).join(', ')}.`
  }
  return `Suivi éditorial ONZE CI au poste de ${player.positionLabel.toLowerCase()} avec ${player.clubName}.`
}

export function buildWatchlistSections(
  players: readonly PublicPlayerRecord[],
  options: {
    season?: string
    config?: readonly WatchlistEditorialSlotConfig[]
  } = {},
): WatchlistPageModel {
  const scoped = options.season
    ? players.filter((p) => p.season === options.season)
    : [...players]

  if (scoped.length === 0) {
    return { headline: null, sections: [], totalCurated: 0 }
  }

  const config = options.config ?? WATCHLIST_EDITORIAL_CONFIG
  const bySlug = new Map<string, PublicPlayerRecord>(scoped.map((p) => [p.slug, p]))

  let configuredMatches = 0
  let headline: WatchlistSpotlightEntry | null = null
  const buckets: Record<Exclude<WatchlistCategoryId, 'headline'>, WatchlistSpotlightEntry[]> = {
    offensive: [],
    midfield: [],
    defense: [],
    goalkeeper: [],
    youth: [],
  }

  const seenPerSection = new Set<string>()

  for (const slot of config) {
    if (slot.season && options.season && slot.season !== options.season) continue
    const player = bySlug.get(slot.playerSlug)
    if (!player) continue

    // Règle stricte : pas de catégorie "Jeune talent" sans âge réellement connu <= 22 ans.
    if (slot.category === 'youth' && (player.age === null || player.age > YOUTH_MAX_AGE_VERIFIED)) {
      continue
    }

    const entry: WatchlistSpotlightEntry = {
      player,
      category: slot.category,
      editorialTag: slot.editorialTag,
      headline: slot.headline,
      summary: slot.summary,
    }

    if (slot.category === 'headline') {
      if (!headline) {
        headline = entry
        configuredMatches += 1
      }
      continue
    }

    const key = `${slot.category}::${player.slug}`
    if (seenPerSection.has(key)) continue
    seenPerSection.add(key)
    buckets[slot.category].push(entry)
    configuredMatches += 1
  }

  // Si aucune configuration explicite ne correspond (ex. pool validé issu de /api/players),
  // constituer dynamiquement une sélection éditoriale propre sans inventer de catégorie "jeune".
  if (configuredMatches === 0) {
    const sortedByEval = [...scoped].sort(
      (a, b) => (b.evaluation.overall ?? -1) - (a.evaluation.overall ?? -1),
    )
    const lead = sortedByEval[0]
    headline = {
      player: lead,
      category: 'headline',
      editorialTag: 'JOUEUR À LA UNE',
      headline: `${lead.name} · ${lead.clubName}`,
      summary: buildDefaultSummary(lead),
    }

    for (const player of scoped) {
      if (player.slug === headline.player.slug) continue
      const targetCategory: Exclude<WatchlistCategoryId, 'headline'> =
        player.positionGroup === 'Attaquants'
          ? 'offensive'
          : player.positionGroup === 'Milieux'
            ? 'midfield'
            : player.positionGroup === 'Défenseurs'
              ? 'defense'
              : 'goalkeeper'

      const key = `${targetCategory}::${player.slug}`
      if (!seenPerSection.has(key) && buckets[targetCategory].length < 3) {
        seenPerSection.add(key)
        buckets[targetCategory].push({
          player,
          category: targetCategory,
          editorialTag: player.positionLabel.toUpperCase(),
          headline: `${player.name} · ${player.clubName}`,
          summary: buildDefaultSummary(player),
        })
      }

      // Jeunes talents uniquement si l'âge réel est connu et <= 22 ans
      if (
        player.age !== null &&
        player.age <= YOUTH_MAX_AGE_VERIFIED &&
        !seenPerSection.has(`youth::${player.slug}`) &&
        buckets.youth.length < 3
      ) {
        seenPerSection.add(`youth::${player.slug}`)
        buckets.youth.push({
          player,
          category: 'youth',
          editorialTag: `${player.age} ANS`,
          headline: `${player.name} · ${player.clubName}`,
          summary: buildDefaultSummary(player),
        })
      }
    }
  } else if (!headline && scoped.length > 0) {
    const lead = scoped[0]
    headline = {
      player: lead,
      category: 'headline',
      editorialTag: 'JOUEUR À LA UNE',
      headline: `${lead.name} · ${lead.clubName}`,
      summary: buildDefaultSummary(lead),
    }
  }

  const sections: WatchlistCategorySection[] = SECTION_META.map((meta) => ({
    ...meta,
    items: buckets[meta.id],
  })).filter((section) => section.items.length > 0)

  const uniqueSlugs = new Set<string>([
    ...(headline ? [headline.player.slug] : []),
    ...sections.flatMap((s) => s.items.map((item) => item.player.slug)),
  ])

  return {
    headline,
    sections,
    totalCurated: uniqueSlugs.size,
  }
}
