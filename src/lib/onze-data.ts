import type { Match } from '@/lib/domain'

export type CardFamily = 'base' | 'totw' | 'potm' | 'revelation' | 'special'
export type PaletteMode = 'onze' | 'club' | 'kit'
export type MatchUiStatus = Match['status'] | 'suspended'

export interface ClubProfile {
  id: string
  slug: string
  name: string
  shortName: string
  city: string
  stadium: string
  capacity: string
  founded: number
  coach: string
  rank: number
  points: number
  played: number
  wins: number
  draws: number
  losses: number
  goalsFor: number
  goalsAgainst: number
  homeRecord: string
  awayRecord: string
  form: Array<'V' | 'N' | 'D'>
  primaryColor: string
  secondaryColor: string
  kitPrimary: string
  kitSecondary: string
  tone: 'gold' | 'blue' | 'orange' | 'navy' | 'green' | 'crimson'
  honors: Array<{ count: string; title: string }>
  historyTimeline: Array<{ year: string; label: string }>
}

export type PlayerPositionGroup = 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'

export interface PlayerRatings {
  vit: number
  tir: number
  pas: number
  dri: number
  def: number
  phy: number
}

export interface PlayerSeasonStats {
  appearances: number
  starts: number
  goals: number
  assists: number
  minutes: number
  yellowCards: number
}

export interface PlayerCareerEntry {
  period: string
  club: string
  clubSlug: string
  summary: string
  highlight?: boolean
}

export interface PlayerCardVariant {
  family: CardFamily
  label: string
  rating: number
  position: string
  imageUrl: string
}

export interface PlayerProfile {
  id: string
  slug: string
  name: string
  firstName: string
  lastName: string
  shirtNumber: number
  positionCode: string
  positionLabel: string
  positionGroup: PlayerPositionGroup
  clubSlug: string
  clubName: string
  nationality: string
  age: number
  height: string
  foot: string
  international: string
  rating: number
  portraitUrl: string | null
  tag?: { label: string; tone: 'green' | 'orange' | 'dark' | 'blue' }
  radar: PlayerRatings
  strengths: string[]
  improvements: string[]
  seasonStats: PlayerSeasonStats
  career: PlayerCareerEntry[]
  awards: string[]
  cards: PlayerCardVariant[]
}

export interface FixtureItem {
  id: string
  matchday: number
  competition: string
  season: string
  homeSlug: string
  awaySlug: string
  homeName: string
  awayName: string
  homeShort: string
  awayShort: string
  homeScore: number | null
  awayScore: number | null
  status: MatchUiStatus
  statusLabel: string
  minuteOrTime: string
  dateLabel: string
  venue: string
  featuredOrder?: number
  broadcaster?: string
  events?: Array<{
    minute: string
    team: 'home' | 'away'
    kind?: 'goal' | 'yellow' | 'red' | 'sub'
    title: string
    detail: string
  }>
  stats?: {
    possessionHome: number
    shotsOnTargetHome: number
    shotsOnTargetAway: number
    cornersHome: number
    cornersAway: number
    referee: string
  }
}

export interface StandingRow {
  rank: number
  clubSlug: string
  clubName: string
  shortName: string
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  diff: string
  points: number
}

export interface NewsItem {
  id: string
  category: string
  title: string
  excerpt: string
  publishedAgo: string
  readTime: string
  clubSlug?: string
  imageUrl: string
}

// Clean transparent player bust cutouts (foreground portrait only, no nested card graphics)
export const PLAYER_IMAGE_BASE = '/players/a-diallo.png'
export const PLAYER_IMAGE_REVEAL = '/players/s-kone.png'
export const PLAYER_IMAGE_POTM = '/players/koffi-yao.png'

const PLAYER_THUMBNAILS: Record<string, string> = {
  [PLAYER_IMAGE_BASE]: '/players/thumbs/a-diallo.webp',
  [PLAYER_IMAGE_REVEAL]: '/players/thumbs/s-kone.webp',
  [PLAYER_IMAGE_POTM]: '/players/thumbs/koffi-yao.webp',
}

export function getPlayerThumbnailUrl(portraitUrl: string | null) {
  return portraitUrl ? PLAYER_THUMBNAILS[portraitUrl] ?? null : null
}

export const CLUBS: ClubProfile[] = [
  {
    id: 'club-asec',
    slug: 'asec-mimosas',
    name: 'ASEC Mimosas',
    shortName: 'ASEC',
    city: 'Abidjan · Sol Béni',
    stadium: 'Stade Félix-Houphouët-Boigny',
    capacity: '33 000 places',
    founded: 1948,
    coach: 'Ibrahim Traoré',
    rank: 1,
    points: 25,
    played: 12,
    wins: 8,
    draws: 1,
    losses: 3,
    goalsFor: 21,
    goalsAgainst: 9,
    homeRecord: '5V-1N-0D',
    awayRecord: '3V-0N-3D',
    form: ['V', 'V', 'N', 'D', 'V'],
    primaryColor: '#EAB308',
    secondaryColor: '#141715',
    kitPrimary: '#F1C40F',
    kitSecondary: '#1A1A1A',
    tone: 'gold',
    honors: [
      { count: '29x', title: 'Champion de Côte d’Ivoire' },
      { count: '21x', title: 'Coupe nationale' },
      { count: '1x', title: 'CAF Champions League' },
    ],
    historyTimeline: [
      { year: '1948', label: 'Aux origines du club à Abidjan' },
      { year: '1998', label: 'Sacre en Ligue des Champions CAF' },
      { year: '2025', label: 'Titre national et formation MimoSifcom' },
    ],
  },
  {
    id: 'club-demo-abidjan',
    slug: 'demo-abidjan',
    name: 'Club Démo Abidjan',
    shortName: 'DÉMO',
    city: 'Abidjan, Côte d’Ivoire',
    stadium: 'Stade Démo (25 000 places)',
    capacity: '25 000 places',
    founded: 1994,
    coach: 'Ibrahim Traoré',
    rank: 2,
    points: 34,
    played: 15,
    wins: 10,
    draws: 4,
    losses: 1,
    goalsFor: 28,
    goalsAgainst: 11,
    homeRecord: '6V-2N-0D',
    awayRecord: '4V-2N-1D',
    form: ['V', 'N', 'D', 'V', 'V'],
    primaryColor: '#00A651',
    secondaryColor: '#F57C00',
    kitPrimary: '#F57C00',
    kitSecondary: '#FFFFFF',
    tone: 'green',
    honors: [
      { count: '1x', title: 'Coupe de Côte d’Ivoire (2019)' },
      { count: '2x', title: 'Coupe de la Ligue (2016, 2021)' },
      { count: '2e', title: 'Vice-champion de Côte d’Ivoire (2024)' },
    ],
    historyTimeline: [
      { year: '1994', label: 'Fondation du club' },
      { year: '2012', label: 'Promotion en Ligue 1' },
      { year: '2019', label: 'Vainqueur de la Coupe Nationale' },
      { year: '2024', label: 'Vice-champion de Côte d’Ivoire' },
    ],
  },
  {
    id: 'club-afad',
    slug: 'afad-plateau',
    name: 'AFAD Plateau',
    shortName: 'AFAD',
    city: 'Abidjan · Plateau',
    stadium: 'Stade Robert Champroux',
    capacity: '20 000 places',
    founded: 2005,
    coach: 'N. Diomandé',
    rank: 2,
    points: 23,
    played: 12,
    wins: 7,
    draws: 2,
    losses: 3,
    goalsFor: 18,
    goalsAgainst: 10,
    homeRecord: '4V-1N-1D',
    awayRecord: '3V-1N-2D',
    form: ['V', 'D', 'V', 'V', 'N'],
    primaryColor: '#145BDB',
    secondaryColor: '#FFFFFF',
    kitPrimary: '#145BDB',
    kitSecondary: '#0E2E6E',
    tone: 'blue',
    honors: [
      { count: '1x', title: 'Coupe de la Ligue' },
      { count: '3x', title: 'Podium de Ligue 1 LONACI' },
    ],
    historyTimeline: [
      { year: '2005', label: 'Fondation de l’académie et du club' },
      { year: '2011', label: 'Accession en première division' },
    ],
  },
  {
    id: 'club-sol',
    slug: 'sol-fc',
    name: 'SOL FC',
    shortName: 'SOL FC',
    city: 'Abidjan · Abobo',
    stadium: 'Complexe Sportif d’Abobo',
    capacity: '12 000 places',
    founded: 2009,
    coach: 'K. Ouattara',
    rank: 3,
    points: 21,
    played: 12,
    wins: 6,
    draws: 3,
    losses: 3,
    goalsFor: 16,
    goalsAgainst: 10,
    homeRecord: '4V-1N-1D',
    awayRecord: '2V-2N-2D',
    form: ['V', 'V', 'D', 'N', 'V'],
    primaryColor: '#C62828',
    secondaryColor: '#1B2A4A',
    kitPrimary: '#C62828',
    kitSecondary: '#FFFFFF',
    tone: 'crimson',
    honors: [{ count: '1x', title: 'Champion de Ligue 2' }],
    historyTimeline: [
      { year: '2009', label: 'Création du SOL FC à Abobo' },
      { year: '2019', label: 'Montée en Ligue 1' },
    ],
  },
  {
    id: 'club-san-pedro',
    slug: 'fc-san-pedro',
    name: 'FC San Pedro',
    shortName: 'SAN PEDRO',
    city: 'San-Pédro',
    stadium: 'Stade Laurent Pokou',
    capacity: '20 000 places',
    founded: 2004,
    coach: 'M. Coulibaly',
    rank: 4,
    points: 19,
    played: 12,
    wins: 6,
    draws: 1,
    losses: 5,
    goalsFor: 15,
    goalsAgainst: 14,
    homeRecord: '4V-0N-2D',
    awayRecord: '2V-1N-3D',
    form: ['D', 'V', 'V', 'N', 'V'],
    primaryColor: '#F57C00',
    secondaryColor: '#141715',
    kitPrimary: '#F57C00',
    kitSecondary: '#141715',
    tone: 'orange',
    honors: [
      { count: '1x', title: 'Champion de Côte d’Ivoire (2024)' },
      { count: '1x', title: 'Coupe nationale (2019)' },
    ],
    historyTimeline: [
      { year: '2004', label: 'Fondation à San-Pédro' },
      { year: '2024', label: 'Premier titre historique en Ligue 1' },
    ],
  },
  {
    id: 'club-stade',
    slug: 'stade-abidjan',
    name: 'Stade d’Abidjan',
    shortName: 'STADE ABJ',
    city: 'Abidjan · Treichville',
    stadium: 'Stade Robert Champroux',
    capacity: '20 000 places',
    founded: 1936,
    coach: 'A. Kéita',
    rank: 5,
    points: 18,
    played: 12,
    wins: 5,
    draws: 3,
    losses: 4,
    goalsFor: 14,
    goalsAgainst: 13,
    homeRecord: '3V-2N-1D',
    awayRecord: '2V-1N-3D',
    form: ['V', 'N', 'D', 'V', 'D'],
    primaryColor: '#1E3A8A',
    secondaryColor: '#DC2626',
    kitPrimary: '#1E3A8A',
    kitSecondary: '#DC2626',
    tone: 'navy',
    honors: [
      { count: '5x', title: 'Champion de Côte d’Ivoire' },
      { count: '1x', title: 'Coupe d’Afrique des Clubs Champions (1966)' },
    ],
    historyTimeline: [
      { year: '1936', label: 'Club doyen du football abidjanais' },
      { year: '1966', label: 'Premier club ivoirien champion d’Afrique' },
    ],
  },
  {
    id: 'club-lys',
    slug: 'lys-sassandra',
    name: 'Lys Sassandra',
    shortName: 'LYS',
    city: 'Sassandra',
    stadium: 'Stade Municipal de Sassandra',
    capacity: '8 000 places',
    founded: 2010,
    coach: 'B. Dosso',
    rank: 6,
    points: 17,
    played: 12,
    wins: 4,
    draws: 5,
    losses: 3,
    goalsFor: 13,
    goalsAgainst: 11,
    homeRecord: '3V-2N-1D',
    awayRecord: '1V-3N-2D',
    form: ['N', 'V', 'N', 'D', 'V'],
    primaryColor: '#2B77C9',
    secondaryColor: '#FFFFFF',
    kitPrimary: '#2B77C9',
    kitSecondary: '#FFFFFF',
    tone: 'blue',
    honors: [{ count: '1x', title: 'Finaliste Coupe de la Ligue' }],
    historyTimeline: [{ year: '2010', label: 'Fondation à Sassandra' }],
  },
  {
    id: 'club-stella',
    slug: 'stella-club',
    name: 'Stella Club',
    shortName: 'STELLA',
    city: 'Abidjan · Adjamé',
    stadium: 'Stade Robert Champroux',
    capacity: '20 000 places',
    founded: 1953,
    coach: 'S. Fofana',
    rank: 7,
    points: 16,
    played: 12,
    wins: 4,
    draws: 4,
    losses: 4,
    goalsFor: 12,
    goalsAgainst: 12,
    homeRecord: '3V-2N-1D',
    awayRecord: '1V-2N-3D',
    form: ['N', 'D', 'V', 'N', 'V'],
    primaryColor: '#00A651',
    secondaryColor: '#FFFFFF',
    kitPrimary: '#00A651',
    kitSecondary: '#FFFFFF',
    tone: 'green',
    honors: [
      { count: '3x', title: 'Champion de Côte d’Ivoire' },
      { count: '1x', title: 'Coupe de la CAF (1993)' },
    ],
    historyTimeline: [{ year: '1953', label: 'Fondation à Adjamé' }],
  },
  {
    id: 'club-rca',
    slug: 'rca',
    name: 'RCA',
    shortName: 'RCA',
    city: 'Abidjan · Yopougon',
    stadium: 'Parc des Sports',
    capacity: '15 000 places',
    founded: 2006,
    coach: 'D. Touré',
    rank: 8,
    points: 14,
    played: 12,
    wins: 3,
    draws: 5,
    losses: 4,
    goalsFor: 11,
    goalsAgainst: 13,
    homeRecord: '2V-3N-1D',
    awayRecord: '1V-2N-3D',
    form: ['D', 'N', 'V', 'N', 'D'],
    primaryColor: '#1E4F8A',
    secondaryColor: '#F57C00',
    kitPrimary: '#1E4F8A',
    kitSecondary: '#FFFFFF',
    tone: 'navy',
    honors: [{ count: '1x', title: 'Champion de Côte d’Ivoire (2020)' }],
    historyTimeline: [{ year: '2006', label: 'Création du Racing Club Abidjan' }],
  },
]

export const STANDINGS_BY_MODE: Record<'general' | 'home' | 'away', StandingRow[]> = {
  general: [
    { rank: 1, clubSlug: 'asec-mimosas', clubName: 'ASEC Mimosas', shortName: 'ASEC', played: 12, won: 8, drawn: 1, lost: 3, goalsFor: 21, goalsAgainst: 9, diff: '+12', points: 25 },
    { rank: 2, clubSlug: 'afad-plateau', clubName: 'AFAD', shortName: 'AFAD', played: 12, won: 7, drawn: 2, lost: 3, goalsFor: 18, goalsAgainst: 10, diff: '+8', points: 23 },
    { rank: 3, clubSlug: 'sol-fc', clubName: 'SOL FC', shortName: 'SOL FC', played: 12, won: 6, drawn: 3, lost: 3, goalsFor: 16, goalsAgainst: 10, diff: '+6', points: 21 },
    { rank: 4, clubSlug: 'demo-abidjan', clubName: 'Club D', shortName: 'CLUB D', played: 12, won: 6, drawn: 1, lost: 5, goalsFor: 15, goalsAgainst: 14, diff: '+1', points: 19 },
    { rank: 5, clubSlug: 'stade-abidjan', clubName: 'Stade d’Abidjan', shortName: 'STADE', played: 12, won: 5, drawn: 3, lost: 4, goalsFor: 14, goalsAgainst: 13, diff: '+1', points: 18 },
    { rank: 6, clubSlug: 'lys-sassandra', clubName: 'LYS Sassandra', shortName: 'LYS', played: 12, won: 4, drawn: 5, lost: 3, goalsFor: 13, goalsAgainst: 11, diff: '+2', points: 17 },
    { rank: 7, clubSlug: 'stella-club', clubName: 'Stella Club', shortName: 'STELLA', played: 12, won: 4, drawn: 4, lost: 4, goalsFor: 12, goalsAgainst: 12, diff: '0', points: 16 },
    { rank: 8, clubSlug: 'rca', clubName: 'RCA', shortName: 'RCA', played: 12, won: 3, drawn: 5, lost: 4, goalsFor: 11, goalsAgainst: 13, diff: '-2', points: 14 },
  ],
  home: [
    { rank: 1, clubSlug: 'asec-mimosas', clubName: 'ASEC Mimosas', shortName: 'ASEC', played: 6, won: 5, drawn: 1, lost: 0, goalsFor: 13, goalsAgainst: 3, diff: '+10', points: 16 },
    { rank: 2, clubSlug: 'afad-plateau', clubName: 'AFAD', shortName: 'AFAD', played: 6, won: 4, drawn: 1, lost: 1, goalsFor: 10, goalsAgainst: 4, diff: '+6', points: 13 },
    { rank: 3, clubSlug: 'sol-fc', clubName: 'SOL FC', shortName: 'SOL FC', played: 6, won: 4, drawn: 1, lost: 1, goalsFor: 9, goalsAgainst: 4, diff: '+5', points: 13 },
    { rank: 4, clubSlug: 'fc-san-pedro', clubName: 'FC San Pedro', shortName: 'FCSP', played: 6, won: 4, drawn: 0, lost: 2, goalsFor: 10, goalsAgainst: 6, diff: '+4', points: 12 },
    { rank: 5, clubSlug: 'stade-abidjan', clubName: 'Stade d’Abidjan', shortName: 'STADE', played: 6, won: 3, drawn: 2, lost: 1, goalsFor: 8, goalsAgainst: 5, diff: '+3', points: 11 },
    { rank: 6, clubSlug: 'lys-sassandra', clubName: 'LYS Sassandra', shortName: 'LYS', played: 6, won: 3, drawn: 2, lost: 1, goalsFor: 8, goalsAgainst: 5, diff: '+3', points: 11 },
    { rank: 7, clubSlug: 'stella-club', clubName: 'Stella Club', shortName: 'STELLA', played: 6, won: 3, drawn: 2, lost: 1, goalsFor: 7, goalsAgainst: 5, diff: '+2', points: 11 },
    { rank: 8, clubSlug: 'rca', clubName: 'RCA', shortName: 'RCA', played: 6, won: 2, drawn: 3, lost: 1, goalsFor: 6, goalsAgainst: 5, diff: '+1', points: 9 },
  ],
  away: [
    { rank: 1, clubSlug: 'afad-plateau', clubName: 'AFAD', shortName: 'AFAD', played: 6, won: 3, drawn: 1, lost: 2, goalsFor: 8, goalsAgainst: 6, diff: '+2', points: 10 },
    { rank: 2, clubSlug: 'asec-mimosas', clubName: 'ASEC Mimosas', shortName: 'ASEC', played: 6, won: 3, drawn: 0, lost: 3, goalsFor: 8, goalsAgainst: 6, diff: '+2', points: 9 },
    { rank: 3, clubSlug: 'sol-fc', clubName: 'SOL FC', shortName: 'SOL FC', played: 6, won: 2, drawn: 2, lost: 2, goalsFor: 7, goalsAgainst: 6, diff: '+1', points: 8 },
    { rank: 4, clubSlug: 'demo-abidjan', clubName: 'Club Démo', shortName: 'DÉMO', played: 6, won: 2, drawn: 2, lost: 2, goalsFor: 6, goalsAgainst: 6, diff: '0', points: 8 },
    { rank: 5, clubSlug: 'stade-abidjan', clubName: 'Stade d’Abidjan', shortName: 'STADE', played: 6, won: 2, drawn: 1, lost: 3, goalsFor: 6, goalsAgainst: 8, diff: '-2', points: 7 },
    { rank: 6, clubSlug: 'lys-sassandra', clubName: 'LYS Sassandra', shortName: 'LYS', played: 6, won: 1, drawn: 3, lost: 2, goalsFor: 5, goalsAgainst: 6, diff: '-1', points: 6 },
    { rank: 7, clubSlug: 'stella-club', clubName: 'Stella Club', shortName: 'STELLA', played: 6, won: 1, drawn: 2, lost: 3, goalsFor: 5, goalsAgainst: 7, diff: '-2', points: 5 },
    { rank: 8, clubSlug: 'rca', clubName: 'RCA', shortName: 'RCA', played: 6, won: 1, drawn: 2, lost: 3, goalsFor: 5, goalsAgainst: 8, diff: '-3', points: 5 },
  ],
}

export const PLAYERS: PlayerProfile[] = [
  {
    id: 'pl-koffi-yao',
    slug: 'koffi-yao',
    name: 'Koffi Yao',
    firstName: 'Koffi',
    lastName: 'Yao',
    shirtNumber: 8,
    positionCode: 'MC',
    positionLabel: 'Milieu de terrain',
    positionGroup: 'Milieux',
    clubSlug: 'asec-mimosas',
    clubName: 'ASEC Mimosas',
    nationality: 'Côte d’Ivoire',
    age: 23,
    height: '1m82',
    foot: 'Droitier',
    international: 'International Ivoirien',
    rating: 93,
    portraitUrl: PLAYER_IMAGE_POTM,
    tag: { label: 'Joueur du mois', tone: 'green' },
    radar: { vit: 91, tir: 87, pas: 85, dri: 90, def: 76, phy: 88 },
    strengths: ['Vision de jeu', 'Percussion', 'Endurance'],
    improvements: ['Jeu aérien', 'Duel défensif'],
    seasonStats: {
      appearances: 28,
      starts: 26,
      goals: 12,
      assists: 9,
      minutes: 2340,
      yellowCards: 3,
    },
    career: [
      { period: '2024 — Présent', club: 'ASEC Mimosas', clubSlug: 'asec-mimosas', summary: '62 m. · 19 buts' },
      { period: '2022 — 2024', club: 'FC San Pedro', clubSlug: 'fc-san-pedro', summary: '48 m. · 11 buts' },
      { period: '2020 — 2022', club: 'Académie MimoSifcom', clubSlug: 'asec-mimosas', summary: 'Formation', highlight: true },
    ],
    awards: [
      'Champion de Côte d’Ivoire 2025',
      'Vainqueur Coupe Nationale 2024',
      'Révélation ONZE CI 2024',
    ],
    cards: [
      { family: 'base', label: 'BASE', rating: 87, position: 'MC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 90, position: 'MC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 93, position: 'MC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 77, position: 'ATT', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 92, position: 'MC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-a-diallo',
    slug: 'a-diallo',
    name: 'A. Diallo',
    firstName: 'A.',
    lastName: 'Diallo',
    shirtNumber: 1,
    positionCode: 'GB',
    positionLabel: 'Gardien de but',
    positionGroup: 'Gardiens',
    clubSlug: 'afad-plateau',
    clubName: 'AFAD Plateau',
    nationality: 'Côte d’Ivoire',
    age: 24,
    height: '1m89',
    foot: 'Droitier',
    international: 'Équipe A’',
    rating: 81,
    portraitUrl: PLAYER_IMAGE_BASE,
    tag: { label: 'Mur du Plateau', tone: 'blue' },
    radar: { vit: 68, tir: 52, pas: 79, dri: 64, def: 86, phy: 84 },
    strengths: ['Réflexes sur la ligne', 'Relance au pied'],
    improvements: ['Sorties aériennes'],
    seasonStats: { appearances: 22, starts: 22, goals: 0, assists: 1, minutes: 1980, yellowCards: 1 },
    career: [{ period: '2023 — Présent', club: 'AFAD Plateau', clubSlug: 'afad-plateau', summary: '44 m. · 19 clean sheets' }],
    awards: ['Gant d’Argent ONZE CI 2025'],
    cards: [
      { family: 'base', label: 'BASE', rating: 81, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 85, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 87, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 78, position: 'GB', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 86, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
    ],
  },
  {
    id: 'pl-m-kouadio',
    slug: 'm-kouadio',
    name: 'M. Kouadio',
    firstName: 'M.',
    lastName: 'Kouadio',
    shirtNumber: 4,
    positionCode: 'DC',
    positionLabel: 'Défenseur central',
    positionGroup: 'Défenseurs',
    clubSlug: 'fc-san-pedro',
    clubName: 'FC San Pedro',
    nationality: 'Côte d’Ivoire',
    age: 25,
    height: '1m86',
    foot: 'Gaucher',
    international: 'International A’',
    rating: 83,
    portraitUrl: null,
    tag: { label: 'Révélation', tone: 'orange' },
    radar: { vit: 79, tir: 61, pas: 78, dri: 72, def: 88, phy: 89 },
    strengths: ['Anticipation', 'Duels aériens'],
    improvements: ['Relance longue'],
    seasonStats: { appearances: 24, starts: 23, goals: 2, assists: 2, minutes: 2090, yellowCards: 4 },
    career: [{ period: '2022 — Présent', club: 'FC San Pedro', clubSlug: 'fc-san-pedro', summary: '68 m. · 5 buts' }],
    awards: ['Champion de Côte d’Ivoire 2024'],
    cards: [
      { family: 'base', label: 'BASE', rating: 83, position: 'DC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 86, position: 'DC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 88, position: 'DC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 82, position: 'DC', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 87, position: 'DC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-s-kone',
    slug: 's-kone',
    name: 'S. Koné',
    firstName: 'S.',
    lastName: 'Koné',
    shirtNumber: 9,
    positionCode: 'ATT',
    positionLabel: 'Attaquant',
    positionGroup: 'Attaquants',
    clubSlug: 'stade-abidjan',
    clubName: 'Stade d’Abidjan',
    nationality: 'Côte d’Ivoire',
    age: 22,
    height: '1m79',
    foot: 'Droitier',
    international: 'Espoirs CI',
    rating: 85,
    portraitUrl: PLAYER_IMAGE_REVEAL,
    tag: { label: 'Top buteur', tone: 'dark' },
    radar: { vit: 90, tir: 86, pas: 77, dri: 85, def: 48, phy: 80 },
    strengths: ['Appels en profondeur', 'Finition'],
    improvements: ['Repli défensif'],
    seasonStats: { appearances: 25, starts: 21, goals: 11, assists: 7, minutes: 1920, yellowCards: 2 },
    career: [{ period: '2023 — Présent', club: 'Stade d’Abidjan', clubSlug: 'stade-abidjan', summary: '51 m. · 21 buts' }],
    awards: ['Soulier d’Argent J10'],
    cards: [
      { family: 'base', label: 'BASE', rating: 85, position: 'ATT', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 88, position: 'ATT', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 90, position: 'ATT', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 84, position: 'ATT', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 89, position: 'ATT', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-c-bamba',
    slug: 'c-bamba',
    name: 'C. Bamba',
    firstName: 'C.',
    lastName: 'Bamba',
    shirtNumber: 11,
    positionCode: 'ATT',
    positionLabel: 'Ailier droit',
    positionGroup: 'Attaquants',
    clubSlug: 'demo-abidjan',
    clubName: 'Club Démo Abidjan',
    nationality: 'Côte d’Ivoire',
    age: 21,
    height: '1m76',
    foot: 'Gaucher',
    international: 'U23 CI',
    rating: 85,
    portraitUrl: null,
    radar: { vit: 92, tir: 80, pas: 82, dri: 88, def: 52, phy: 74 },
    strengths: ['Dribble court', 'Centres tendus'],
    improvements: ['Pied faible'],
    seasonStats: { appearances: 15, starts: 14, goals: 6, assists: 5, minutes: 1240, yellowCards: 1 },
    career: [{ period: '2024 — Présent', club: 'Club Démo Abidjan', clubSlug: 'demo-abidjan', summary: '15 m. · 6 buts' }],
    awards: ['Homme du match J14'],
    cards: [
      { family: 'base', label: 'BASE', rating: 85, position: 'ATT', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 87, position: 'ATT', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 89, position: 'ATT', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 86, position: 'ATT', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 88, position: 'ATT', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-y-fofana',
    slug: 'y-fofana',
    name: 'Y. Fofana',
    firstName: 'Y.',
    lastName: 'Fofana',
    shirtNumber: 10,
    positionCode: 'MOC',
    positionLabel: 'Meneur de jeu',
    positionGroup: 'Milieux',
    clubSlug: 'asec-mimosas',
    clubName: 'ASEC Mimosas',
    nationality: 'Côte d’Ivoire',
    age: 20,
    height: '1m78',
    foot: 'Droitier',
    international: 'U20 CI',
    rating: 84,
    portraitUrl: null,
    radar: { vit: 84, tir: 78, pas: 87, dri: 86, def: 60, phy: 73 },
    strengths: ['Dernière passe', 'Coups francs'],
    improvements: ['Impact physique'],
    seasonStats: { appearances: 19, starts: 15, goals: 4, assists: 8, minutes: 1410, yellowCards: 2 },
    career: [{ period: '2023 — Présent', club: 'ASEC Mimosas', clubSlug: 'asec-mimosas', summary: '34 m. · 7 buts' }],
    awards: ['Équipe type J12'],
    cards: [
      { family: 'base', label: 'BASE', rating: 84, position: 'MOC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 86, position: 'MOC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 88, position: 'MOC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 85, position: 'MOC', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 87, position: 'MOC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-coulibaly',
    slug: 'coulibaly',
    name: 'Coulibaly',
    firstName: 'I.',
    lastName: 'Coulibaly',
    shirtNumber: 16,
    positionCode: 'GB',
    positionLabel: 'Gardien',
    positionGroup: 'Gardiens',
    clubSlug: 'asec-mimosas',
    clubName: 'ASEC Mimosas',
    nationality: 'Côte d’Ivoire',
    age: 26,
    height: '1m91',
    foot: 'Droitier',
    international: 'Équipe A’',
    rating: 81,
    portraitUrl: null,
    radar: { vit: 66, tir: 49, pas: 77, dri: 61, def: 85, phy: 86 },
    strengths: ['Jeu aérien', 'Autorité dans la surface'],
    improvements: ['Jeu court sous pression'],
    seasonStats: { appearances: 12, starts: 12, goals: 0, assists: 0, minutes: 1080, yellowCards: 0 },
    career: [{ period: '2021 — Présent', club: 'ASEC Mimosas', clubSlug: 'asec-mimosas', summary: '74 m. · 36 clean sheets' }],
    awards: ['Champion de Côte d’Ivoire 2025'],
    cards: [
      { family: 'base', label: 'BASE', rating: 81, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 84, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 86, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 79, position: 'GB', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 85, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-kanon',
    slug: 'kanon',
    name: 'Kanon',
    firstName: 'W.',
    lastName: 'Kanon',
    shirtNumber: 4,
    positionCode: 'DC',
    positionLabel: 'Défenseur',
    positionGroup: 'Défenseurs',
    clubSlug: 'asec-mimosas',
    clubName: 'ASEC Mimosas',
    nationality: 'Côte d’Ivoire',
    age: 27,
    height: '1m87',
    foot: 'Gaucher',
    international: 'International Ivoirien',
    rating: 83,
    portraitUrl: null,
    radar: { vit: 76, tir: 58, pas: 79, dri: 71, def: 87, phy: 88 },
    strengths: ['Placement', 'Relance propre'],
    improvements: ['Vitesse de pointe'],
    seasonStats: { appearances: 12, starts: 12, goals: 1, assists: 1, minutes: 1080, yellowCards: 2 },
    career: [{ period: '2023 — Présent', club: 'ASEC Mimosas', clubSlug: 'asec-mimosas', summary: '49 m. · 3 buts' }],
    awards: ['Champion de Côte d’Ivoire 2025'],
    cards: [
      { family: 'base', label: 'BASE', rating: 83, position: 'DC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 85, position: 'DC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 87, position: 'DC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 80, position: 'DC', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 86, position: 'DC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-s-traore',
    slug: 's-traore',
    name: 'S. Traoré',
    firstName: 'S.',
    lastName: 'Traoré',
    shirtNumber: 9,
    positionCode: 'BU',
    positionLabel: 'Avant-centre',
    positionGroup: 'Attaquants',
    clubSlug: 'afad-plateau',
    clubName: 'AFAD Plateau',
    nationality: 'Côte d’Ivoire',
    age: 24,
    height: '1m84',
    foot: 'Droitier',
    international: 'Équipe A’',
    rating: 86,
    portraitUrl: null,
    tag: { label: 'Co-meilleur buteur', tone: 'green' },
    radar: { vit: 87, tir: 89, pas: 73, dri: 82, def: 38, phy: 84 },
    strengths: ['Jeu de tête', 'Sang-froid dans la surface', 'Appels croisés'],
    improvements: ['Jeu dos au but sous pression'],
    seasonStats: { appearances: 24, starts: 23, goals: 12, assists: 3, minutes: 2040, yellowCards: 2 },
    career: [
      { period: '2024 — Présent', club: 'AFAD Plateau', clubSlug: 'afad-plateau', summary: '46 m. · 22 buts' },
      { period: '2021 — 2024', club: 'Stella Club', clubSlug: 'stella-club', summary: '58 m. · 18 buts' },
    ],
    awards: ['Joueur du mois ONZE CI · Octobre'],
    cards: [
      { family: 'base', label: 'BASE', rating: 84, position: 'BU', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 86, position: 'BU', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 88, position: 'BU', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 82, position: 'BU', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 87, position: 'BU', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-k-doumbia',
    slug: 'k-doumbia',
    name: 'K. Doumbia',
    firstName: 'K.',
    lastName: 'Doumbia',
    shirtNumber: 7,
    positionCode: 'AD',
    positionLabel: 'Ailier droit',
    positionGroup: 'Attaquants',
    clubSlug: 'stella-club',
    clubName: 'Stella Club',
    nationality: 'Côte d’Ivoire',
    age: 22,
    height: '1m75',
    foot: 'Gaucher',
    international: 'U23 CI',
    rating: 84,
    portraitUrl: null,
    tag: { label: 'Meilleur passeur', tone: 'orange' },
    radar: { vit: 90, tir: 78, pas: 86, dri: 87, def: 44, phy: 72 },
    strengths: ['Centres rentrants', 'Un-contre-un', 'Transitions rapides'],
    improvements: ['Efficacité du pied droit'],
    seasonStats: { appearances: 26, starts: 24, goals: 8, assists: 10, minutes: 2150, yellowCards: 3 },
    career: [{ period: '2023 — Présent', club: 'Stella Club', clubSlug: 'stella-club', summary: '52 m. · 14 buts · 17 passes d.' }],
    awards: ['Meilleur passeur mi-saison (Test)'],
    cards: [
      { family: 'base', label: 'BASE', rating: 83, position: 'AD', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 85, position: 'AD', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 87, position: 'AD', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 84, position: 'AD', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 86, position: 'AD', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-i-sangare',
    slug: 'i-sangare',
    name: 'I. Sangaré',
    firstName: 'I.',
    lastName: 'Sangaré',
    shirtNumber: 17,
    positionCode: 'AG',
    positionLabel: 'Ailier gauche',
    positionGroup: 'Attaquants',
    clubSlug: 'sol-fc',
    clubName: 'SOL FC',
    nationality: 'Côte d’Ivoire',
    age: 23,
    height: '1m78',
    foot: 'Droitier',
    international: 'Espoirs CI',
    rating: 82,
    portraitUrl: null,
    radar: { vit: 88, tir: 81, pas: 79, dri: 85, def: 46, phy: 75 },
    strengths: ['Frappes enroulées', 'Changements de rythme'],
    improvements: ['Constance sur 90 minutes'],
    seasonStats: { appearances: 23, starts: 21, goals: 9, assists: 6, minutes: 1860, yellowCards: 2 },
    career: [{ period: '2022 — Présent', club: 'SOL FC', clubSlug: 'sol-fc', summary: '60 m. · 19 buts' }],
    awards: ['Équipe type J9'],
    cards: [
      { family: 'base', label: 'BASE', rating: 82, position: 'AG', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 84, position: 'AG', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 86, position: 'AG', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 81, position: 'AG', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 85, position: 'AG', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-d-zokora',
    slug: 'd-zokora',
    name: 'D. Zokora',
    firstName: 'D.',
    lastName: 'Zokora',
    shirtNumber: 6,
    positionCode: 'MDC',
    positionLabel: 'Milieu défensif',
    positionGroup: 'Milieux',
    clubSlug: 'fc-san-pedro',
    clubName: 'FC San Pedro',
    nationality: 'Côte d’Ivoire',
    age: 26,
    height: '1m81',
    foot: 'Droitier',
    international: 'Équipe A’',
    rating: 83,
    portraitUrl: null,
    radar: { vit: 75, tir: 70, pas: 84, dri: 79, def: 85, phy: 86 },
    strengths: ['Récupération haute', 'Orientation du jeu'],
    improvements: ['Projection dans la surface'],
    seasonStats: { appearances: 27, starts: 27, goals: 3, assists: 7, minutes: 2410, yellowCards: 6 },
    career: [{ period: '2021 — Présent', club: 'FC San Pedro', clubSlug: 'fc-san-pedro', summary: '94 m. · 8 buts' }],
    awards: ['Champion de Côte d’Ivoire 2024'],
    cards: [
      { family: 'base', label: 'BASE', rating: 83, position: 'MDC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 85, position: 'MDC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 87, position: 'MDC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 80, position: 'MDC', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 86, position: 'MDC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-o-diakite',
    slug: 'o-diakite',
    name: 'O. Diakité',
    firstName: 'O.',
    lastName: 'Diakité',
    shirtNumber: 14,
    positionCode: 'MC',
    positionLabel: 'Milieu relayeur',
    positionGroup: 'Milieux',
    clubSlug: 'lys-sassandra',
    clubName: 'Lys Sassandra',
    nationality: 'Côte d’Ivoire',
    age: 24,
    height: '1m80',
    foot: 'Gaucher',
    international: 'Ligue 1 CI',
    rating: 79,
    portraitUrl: null,
    radar: { vit: 78, tir: 74, pas: 82, dri: 80, def: 72, phy: 78 },
    strengths: ['Volume de jeu', 'Passes cassant les lignes'],
    improvements: ['Finition à mi-distance'],
    seasonStats: { appearances: 25, starts: 23, goals: 5, assists: 6, minutes: 2070, yellowCards: 3 },
    career: [{ period: '2023 — Présent', club: 'Lys Sassandra', clubSlug: 'lys-sassandra', summary: '48 m. · 9 buts' }],
    awards: ['Homme du match J11'],
    cards: [
      { family: 'base', label: 'BASE', rating: 79, position: 'MC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 81, position: 'MC', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 83, position: 'MC', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 78, position: 'MC', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 82, position: 'MC', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-a-ouattara',
    slug: 'a-ouattara',
    name: 'A. Ouattara',
    firstName: 'A.',
    lastName: 'Ouattara',
    shirtNumber: 2,
    positionCode: 'DD',
    positionLabel: 'Latéral droit',
    positionGroup: 'Défenseurs',
    clubSlug: 'stade-abidjan',
    clubName: 'Stade d’Abidjan',
    nationality: 'Côte d’Ivoire',
    age: 22,
    height: '1m77',
    foot: 'Droitier',
    international: 'U23 CI',
    rating: 80,
    portraitUrl: null,
    radar: { vit: 86, tir: 62, pas: 79, dri: 78, def: 79, phy: 78 },
    strengths: ['Dédoublements offensifs', 'Qualité de centre'],
    improvements: ['Alignement défensif'],
    seasonStats: { appearances: 24, starts: 22, goals: 1, assists: 5, minutes: 1960, yellowCards: 4 },
    career: [{ period: '2023 — Présent', club: 'Stade d’Abidjan', clubSlug: 'stade-abidjan', summary: '47 m. · 2 buts' }],
    awards: ['Équipe type J6'],
    cards: [
      { family: 'base', label: 'BASE', rating: 80, position: 'DD', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 82, position: 'DD', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 84, position: 'DD', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 79, position: 'DD', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 83, position: 'DD', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-b-cisse',
    slug: 'b-cisse',
    name: 'B. Cissé',
    firstName: 'B.',
    lastName: 'Cissé',
    shirtNumber: 1,
    positionCode: 'GB',
    positionLabel: 'Gardien de but',
    positionGroup: 'Gardiens',
    clubSlug: 'fc-san-pedro',
    clubName: 'FC San Pedro',
    nationality: 'Côte d’Ivoire',
    age: 25,
    height: '1m90',
    foot: 'Droitier',
    international: 'Équipe A’',
    rating: 83,
    portraitUrl: null,
    radar: { vit: 64, tir: 48, pas: 78, dri: 60, def: 84, phy: 83 },
    strengths: ['Sorties dans les pieds', 'Lecture des trajectoires'],
    improvements: ['Relance longue côté opposé'],
    seasonStats: { appearances: 21, starts: 21, goals: 0, assists: 0, minutes: 1890, yellowCards: 1 },
    career: [{ period: '2022 — Présent', club: 'FC San Pedro', clubSlug: 'fc-san-pedro', summary: '66 m. · 28 clean sheets' }],
    awards: ['Champion de Côte d’Ivoire 2024'],
    cards: [
      { family: 'base', label: 'BASE', rating: 83, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 85, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 87, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 81, position: 'GB', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 86, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
  {
    id: 'pl-m-toure',
    slug: 'm-toure',
    name: 'M. Touré',
    firstName: 'M.',
    lastName: 'Touré',
    shirtNumber: 23,
    positionCode: 'GB',
    positionLabel: 'Gardien de but',
    positionGroup: 'Gardiens',
    clubSlug: 'rca',
    clubName: 'RCA',
    nationality: 'Côte d’Ivoire',
    age: 23,
    height: '1m88',
    foot: 'Gaucher',
    international: 'Ligue 1 CI',
    rating: 78,
    portraitUrl: null,
    radar: { vit: 62, tir: 45, pas: 74, dri: 58, def: 80, phy: 81 },
    strengths: ['Réflexes sur frappe sèche', 'Prise de balle sûre'],
    improvements: ['Jeu au pied sous pressing'],
    seasonStats: { appearances: 18, starts: 18, goals: 0, assists: 0, minutes: 1620, yellowCards: 2 },
    career: [{ period: '2023 — Présent', club: 'RCA', clubSlug: 'rca', summary: '39 m. · 14 clean sheets' }],
    awards: ['Arrêt de la journée J8'],
    cards: [
      { family: 'base', label: 'BASE', rating: 78, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'totw', label: 'ÉQUIPE DE LA SEMAINE', rating: 80, position: 'GB', imageUrl: PLAYER_IMAGE_BASE },
      { family: 'potm', label: 'JOUEUR DU MOIS', rating: 82, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
      { family: 'revelation', label: 'RÉVÉLATION', rating: 77, position: 'GB', imageUrl: PLAYER_IMAGE_REVEAL },
      { family: 'special', label: 'PERFORMANCE SPÉCIALE', rating: 81, position: 'GB', imageUrl: PLAYER_IMAGE_POTM },
    ],
  },
]

export const FIXTURES: FixtureItem[] = [
  {
    id: 'asec-afad-j12',
    featuredOrder: 1,
    matchday: 12,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'asec-mimosas',
    awaySlug: 'afad-plateau',
    homeName: 'ASEC Mimosas',
    awayName: 'AFAD',
    homeShort: 'ASEC',
    awayShort: 'AFAD',
    homeScore: 2,
    awayScore: 1,
    status: 'live',
    statusLabel: 'EN DIRECT',
    minuteOrTime: "67e'",
    dateLabel: 'Aujourd’hui · 17:00',
    venue: 'Stade Félix-Houphouët-Boigny',
    broadcaster: 'ONZE TV',
    events: [
      { minute: "12'", team: 'home', kind: 'goal', title: 'BUT • ASEC MIMOSAS (1 - 0)', detail: "Koffi Yao (12') • Frappe du pied droit" },
      { minute: "44'", team: 'away', kind: 'goal', title: 'ÉGALISATION • AFAD (1 - 1)', detail: "Y. Konaté (44') • Tête sur corner" },
      { minute: "58'", team: 'home', kind: 'yellow', title: 'Carton Jaune • ASEC MIMOSAS', detail: 'Koffi Yao • Faute tactique' },
      { minute: "67'", team: 'home', kind: 'goal', title: 'BUT • ASEC MIMOSAS (2 - 1)', detail: "Koffi Yao (67') • Doublé, tir croisé" },
    ],
    stats: {
      possessionHome: 54,
      shotsOnTargetHome: 7,
      shotsOnTargetAway: 4,
      cornersHome: 6,
      cornersAway: 3,
      referee: 'K. Bamba',
    },
  },
  {
    id: 'san-pedro-rca-j12',
    featuredOrder: 2,
    matchday: 12,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'fc-san-pedro',
    awaySlug: 'rca',
    homeName: 'FC San Pedro',
    awayName: 'RCA',
    homeShort: 'SAN PEDRO',
    awayShort: 'RCA',
    homeScore: null,
    awayScore: null,
    status: 'scheduled',
    statusLabel: 'À venir',
    minuteOrTime: '16:00',
    dateLabel: 'Demain · 16:00',
    venue: 'Stade Laurent Pokou',
  },
  {
    id: 'stella-stade-j12',
    featuredOrder: 3,
    matchday: 12,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'stella-club',
    awaySlug: 'stade-abidjan',
    homeName: 'Stella Club',
    awayName: 'Stade d’Abidjan',
    homeShort: 'STELLA',
    awayShort: 'STADE ABJ',
    homeScore: 1,
    awayScore: 0,
    status: 'finished',
    statusLabel: 'Terminé',
    minuteOrTime: 'Score final',
    dateLabel: 'Hier · 18:00',
    venue: 'Stade Robert Champroux',
  },
  {
    id: 'demo-san-pedro-j16',
    featuredOrder: 4,
    matchday: 16,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'demo-abidjan',
    awaySlug: 'fc-san-pedro',
    homeName: 'Club Démo Abidjan',
    awayName: 'FC San Pedro',
    homeShort: 'DÉMO',
    awayShort: 'SAN PEDRO',
    homeScore: null,
    awayScore: null,
    status: 'scheduled',
    statusLabel: 'Prochain match · J16',
    minuteOrTime: '17:00',
    dateLabel: 'Samedi 19 Décembre — 17:00',
    venue: 'Stade Démo, Abidjan',
    broadcaster: 'ONZE TV',
  },
  {
    id: 'lys-sol-j12',
    matchday: 12,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'lys-sassandra',
    awaySlug: 'sol-fc',
    homeName: 'LYS Sassandra',
    awayName: 'SOL FC',
    homeShort: 'LYS',
    awayShort: 'SOL FC',
    homeScore: null,
    awayScore: null,
    status: 'postponed',
    statusLabel: 'Reporté',
    minuteOrTime: 'Nouvelle date à venir',
    dateLabel: 'Date à confirmer',
    venue: 'Stade Municipal de Sassandra',
  },
  {
    id: 'asec-sol-j11',
    matchday: 11,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'asec-mimosas',
    awaySlug: 'sol-fc',
    homeName: 'ASEC Mimosas',
    awayName: 'SOL FC',
    homeShort: 'ASEC',
    awayShort: 'SOL FC',
    homeScore: 2,
    awayScore: 1,
    status: 'finished',
    statusLabel: 'Terminé',
    minuteOrTime: 'Score final',
    dateLabel: 'J11 · Terminé',
    venue: 'Stade Félix-Houphouët-Boigny',
  },
  {
    id: 'afad-stade-j12',
    matchday: 12,
    competition: 'LIGUE 1 LONACI',
    season: 'Saison 2026–2027',
    homeSlug: 'afad-plateau',
    awaySlug: 'stade-abidjan',
    homeName: 'AFAD',
    awayName: 'Stade d’Abidjan',
    homeShort: 'AFAD',
    awayShort: 'STADE',
    homeScore: 0,
    awayScore: 0,
    status: 'suspended',
    statusLabel: 'Suspendu',
    minuteOrTime: 'Décision à venir',
    dateLabel: 'Rencontre interrompue',
    venue: 'Stade Robert Champroux',
  },
]

export const NEWS_ITEMS: NewsItem[] = [
  {
    id: 'news-derby-abidjan',
    category: 'À la une',
    title: "DERBY D'ABIDJAN : Les enjeux tactiques d'un choc décisif",
    excerpt: "Analyse approfondie du milieu à trois, des transitions rapides et du duel à distance en tête de la Ligue 1 LONACI.",
    publishedAgo: 'Il y a 2h',
    readTime: '3 min',
    clubSlug: 'asec-mimosas',
    imageUrl: '/onze-match-hero.webp',
  },
  {
    id: 'news-revelations',
    category: 'Révélations de la saison',
    title: 'Les 5 jeunes talents issus des académies ivoiriennes à suivre',
    excerpt: 'Focus sur la nouvelle génération qui bouscule la hiérarchie du championnat cette saison.',
    publishedAgo: 'Il y a 1 jour',
    readTime: '4 min',
    clubSlug: 'demo-abidjan',
    imageUrl: '/onze-match-hero.webp',
  },
  {
    id: 'news-koffi-potm',
    category: 'Distinction',
    title: 'Koffi Yao élu Joueur du Mois de Décembre par ONZE CI',
    excerpt: 'Avec 4 buts et 3 passes décisives sur le mois écoulé, le milieu international domine le classement.',
    publishedAgo: 'Il y a 3 jours',
    readTime: '2 min',
    clubSlug: 'asec-mimosas',
    imageUrl: '/onze-ci-brand-board.png',
  },
]

export function getClubBySlug(slug: string): ClubProfile {
  return CLUBS.find((c) => c.slug === slug) ?? CLUBS[1]
}

export function getPlayerBySlug(slug: string): PlayerProfile {
  return PLAYERS.find((p) => p.slug === slug) ?? PLAYERS[0]
}

export function getMatchById(id: string): FixtureItem {
  return FIXTURES.find((m) => m.id === id) ?? FIXTURES[0]
}

export interface MatchStarter {
  id: string
  number: number
  shortName: string
  fullName: string
  position: string
  rating: number
  x: number
  y: number
  portraitUrl?: string | null
  playerSlug?: string
}

export interface MatchSubstitute {
  number: number
  name: string
  position: string
  rating: number
  playerSlug?: string
  stats?: { vit: number; tir: number; pas: number; dri: number; def: number; phy: number }
}

export interface MatchSubstitutionEvent {
  id: string
  minute: string
  team: 'home' | 'away'
  teamName: string
  reason: string
  playerIn: {
    number: number
    name: string
    position: string
    rating: number
    playerSlug?: string
  }
  playerOut: {
    number: number
    name: string
    position: string
    rating: number
    playerSlug?: string
  }
}

export interface MatchDuelPlayer {
  id: string
  playerSlug?: string
  name: string
  shirtNumber: number
  rating: number
  position: string
  clubName: string
  clubShort: string
  imageUrl: string | null
  stats: { vit: number; tir: number; pas: number; dri: number; def: number; phy: number }
}

export interface MatchLineupData {
  homeFormation: string
  awayFormation: string
  homeCoach: string
  awayCoach: string
  homeStarters: MatchStarter[]
  awayStarters: MatchStarter[]
  homeBench: MatchSubstitute[]
  awayBench: MatchSubstitute[]
  substitutions: MatchSubstitutionEvent[]
  keyDuel: {
    home: MatchDuelPlayer
    away: MatchDuelPlayer
  }
}

const ASEC_AFAD_LINEUP: MatchLineupData = {
  homeFormation: '4-3-3',
  awayFormation: '4-2-3-1',
  homeCoach: 'J. Kaboré',
  awayCoach: 'K. N’Dri',
  homeStarters: [
    { id: 'h-gk', number: 1, shortName: 'Diallo', fullName: 'M. Diallo', position: 'GB', rating: 81, x: 50, y: 7.5 },
    { id: 'h-lb', number: 16, shortName: 'Coulibaly', fullName: 'I. Coulibaly', position: 'DG', rating: 80, x: 16, y: 18.5 },
    { id: 'h-lcb', number: 4, shortName: 'Kanon', fullName: 'W. Kanon', position: 'DC', rating: 82, x: 38.5, y: 18.5 },
    { id: 'h-rcb', number: 5, shortName: 'Diomandé', fullName: 'S. Diomandé', position: 'DC', rating: 83, x: 61.5, y: 18.5 },
    { id: 'h-rb', number: 3, shortName: 'Z. Coulibaly', fullName: 'Z. Coulibaly', position: 'DD', rating: 80, x: 84, y: 18.5 },
    { id: 'h-lcm', number: 8, shortName: 'Koffi Yao', fullName: 'Koffi Yao', position: 'MC', rating: 87, x: 26, y: 30.5, portraitUrl: PLAYER_IMAGE_POTM, playerSlug: 'koffi-yao' },
    { id: 'h-cdm', number: 18, shortName: 'Yao', fullName: 'D. Yao', position: 'MDC', rating: 80, x: 50, y: 29 },
    { id: 'h-rcm', number: 10, shortName: 'Fofana', fullName: 'Y. Fofana', position: 'MOC', rating: 84, x: 74, y: 30.5, playerSlug: 'y-fofana' },
    { id: 'h-lw', number: 11, shortName: 'Diabaté', fullName: 'K. Diabaté', position: 'AG', rating: 82, x: 22, y: 41.5 },
    { id: 'h-st', number: 9, shortName: 'Traoré', fullName: 'B. Traoré', position: 'BU', rating: 84, x: 50, y: 42.5 },
    { id: 'h-rw', number: 7, shortName: 'Touré', fullName: 'I. Touré', position: 'AD', rating: 80, x: 78, y: 41.5 },
  ],
  awayStarters: [
    { id: 'a-st', number: 11, shortName: 'S. Koné', fullName: 'S. Koné', position: 'AT', rating: 85, x: 50, y: 56.5, portraitUrl: PLAYER_IMAGE_REVEAL, playerSlug: 's-kone' },
    { id: 'a-lam', number: 7, shortName: 'Koré', fullName: 'L. Koré', position: 'MG', rating: 78, x: 20, y: 65.5 },
    { id: 'a-cam', number: 10, shortName: 'Bamba', fullName: 'A. Bamba', position: 'MOC', rating: 83, x: 50, y: 65.5 },
    { id: 'a-ram', number: 17, shortName: 'Kanté', fullName: 'O. Kanté', position: 'MD', rating: 80, x: 80, y: 65.5 },
    { id: 'a-ldm', number: 6, shortName: 'S. Bamba', fullName: 'S. Bamba', position: 'MDC', rating: 79, x: 35, y: 74.5 },
    { id: 'a-rdm', number: 14, shortName: 'Fofana', fullName: 'M. Fofana', position: 'MDC', rating: 81, x: 65, y: 74.5 },
    { id: 'a-lb', number: 3, shortName: 'Kambou', fullName: 'H. Kambou', position: 'DG', rating: 78, x: 16, y: 84 },
    { id: 'a-lcb', number: 4, shortName: 'Konaté', fullName: 'I. Konaté', position: 'DC', rating: 80, x: 38.5, y: 84 },
    { id: 'a-rcb', number: 5, shortName: 'Ouattara', fullName: 'Y. Ouattara', position: 'DC', rating: 80, x: 61.5, y: 84 },
    { id: 'a-rb', number: 15, shortName: 'Kouadio', fullName: 'E. Kouadio', position: 'DD', rating: 79, x: 84, y: 84 },
    { id: 'a-gk', number: 1, shortName: 'A. Diallo', fullName: 'A. Diallo', position: 'GB', rating: 81, x: 50, y: 93, portraitUrl: PLAYER_IMAGE_BASE, playerSlug: 'a-diallo' },
  ],
  substitutions: [
    {
      id: 'sub-asec-54',
      minute: "54'",
      team: 'home',
      teamName: 'ASEC Mimosas',
      reason: 'Apport créatif au milieu',
      playerIn: { number: 14, name: 'M. Sylla', position: 'MC', rating: 82 },
      playerOut: { number: 18, name: 'D. Yao', position: 'MDC', rating: 80 },
    },
    {
      id: 'sub-afad-61',
      minute: "61'",
      team: 'away',
      teamName: 'AFAD',
      reason: 'Renfort offensif',
      playerIn: { number: 27, name: 'Y. Bakayoko', position: 'BU', rating: 79 },
      playerOut: { number: 7, name: 'L. Koré', position: 'MG', rating: 78 },
    },
    {
      id: 'sub-asec-65',
      minute: "65'",
      team: 'home',
      teamName: 'ASEC Mimosas',
      reason: 'Fraîcheur sur le couloir droit',
      playerIn: { number: 20, name: 'A. Doumbia', position: 'AD', rating: 79 },
      playerOut: { number: 7, name: 'I. Touré', position: 'AD', rating: 80 },
    },
  ],
  homeBench: [
    {
      number: 16,
      name: 'K. Sangaré',
      position: 'GB',
      rating: 80,
      stats: { vit: 64, tir: 48, pas: 76, dri: 58, def: 82, phy: 81 },
    },
    {
      number: 2,
      name: 'C. Ouattara',
      position: 'DC',
      rating: 78,
      stats: { vit: 74, tir: 52, pas: 73, dri: 66, def: 80, phy: 82 },
    },
    {
      number: 21,
      name: 'L. Bamba',
      position: 'MC',
      rating: 79,
      stats: { vit: 77, tir: 72, pas: 81, dri: 79, def: 71, phy: 76 },
    },
    {
      number: 15,
      name: 'H. Koné',
      position: 'DG',
      rating: 77,
      stats: { vit: 82, tir: 61, pas: 74, dri: 75, def: 76, phy: 74 },
    },
    {
      number: 23,
      name: 'F. Zadi',
      position: 'BU',
      rating: 78,
      stats: { vit: 84, tir: 79, pas: 69, dri: 77, def: 42, phy: 78 },
    },
  ],
  awayBench: [
    {
      number: 30,
      name: 'B. Cissé',
      position: 'GB',
      rating: 77,
      stats: { vit: 61, tir: 45, pas: 72, dri: 54, def: 79, phy: 80 },
    },
    {
      number: 12,
      name: 'R. Gnahoré',
      position: 'DC',
      rating: 78,
      stats: { vit: 73, tir: 50, pas: 72, dri: 65, def: 81, phy: 83 },
    },
    {
      number: 10,
      name: 'K. Dembélé',
      position: 'MC',
      rating: 81,
      stats: { vit: 79, tir: 75, pas: 83, dri: 82, def: 72, phy: 77 },
    },
    {
      number: 22,
      name: 'T. Méité',
      position: 'AG',
      rating: 77,
      stats: { vit: 85, tir: 73, pas: 74, dri: 80, def: 46, phy: 71 },
    },
    {
      number: 19,
      name: 'A. Traoré',
      position: 'MDC',
      rating: 78,
      stats: { vit: 72, tir: 66, pas: 78, dri: 74, def: 79, phy: 82 },
    },
  ],
  keyDuel: {
    home: {
      id: 'duel-koffi-yao',
      playerSlug: 'koffi-yao',
      name: 'KOFFI YAO',
      shirtNumber: 8,
      rating: 87,
      position: 'MC',
      clubName: 'ASEC Mimosas',
      clubShort: 'ASEC',
      imageUrl: PLAYER_IMAGE_POTM,
      stats: { vit: 91, tir: 87, pas: 85, dri: 90, def: 76, phy: 88 },
    },
    away: {
      id: 'duel-s-kone',
      playerSlug: 's-kone',
      name: 'S. KONÉ',
      shirtNumber: 11,
      rating: 85,
      position: 'AT',
      clubName: 'AFAD',
      clubShort: 'AFAD',
      imageUrl: PLAYER_IMAGE_REVEAL,
      stats: { vit: 84, tir: 85, pas: 80, dri: 83, def: 45, phy: 81 },
    },
  },
}

const GENERIC_HOME_COORDS_433: Array<{ pos: string; x: number; y: number; num: number; rating: number }> = [
  { pos: 'GB', x: 50, y: 7.5, num: 1, rating: 79 },
  { pos: 'DG', x: 16, y: 18.5, num: 3, rating: 77 },
  { pos: 'DC', x: 38.5, y: 18.5, num: 4, rating: 80 },
  { pos: 'DC', x: 61.5, y: 18.5, num: 5, rating: 79 },
  { pos: 'DD', x: 84, y: 18.5, num: 2, rating: 78 },
  { pos: 'MC', x: 26, y: 30.5, num: 8, rating: 82 },
  { pos: 'MDC', x: 50, y: 29, num: 6, rating: 80 },
  { pos: 'MOC', x: 74, y: 30.5, num: 10, rating: 83 },
  { pos: 'AG', x: 22, y: 41.5, num: 11, rating: 81 },
  { pos: 'BU', x: 50, y: 42.5, num: 9, rating: 82 },
  { pos: 'AD', x: 78, y: 41.5, num: 7, rating: 80 },
]

const GENERIC_AWAY_COORDS_4231: Array<{ pos: string; x: number; y: number; num: number; rating: number }> = [
  { pos: 'AT', x: 50, y: 56.5, num: 9, rating: 82 },
  { pos: 'MG', x: 20, y: 65.5, num: 11, rating: 79 },
  { pos: 'MOC', x: 50, y: 65.5, num: 10, rating: 81 },
  { pos: 'MD', x: 80, y: 65.5, num: 7, rating: 79 },
  { pos: 'MDC', x: 35, y: 74.5, num: 6, rating: 78 },
  { pos: 'MDC', x: 65, y: 74.5, num: 8, rating: 79 },
  { pos: 'DG', x: 16, y: 84, num: 3, rating: 77 },
  { pos: 'DC', x: 38.5, y: 84, num: 4, rating: 79 },
  { pos: 'DC', x: 61.5, y: 84, num: 5, rating: 78 },
  { pos: 'DD', x: 84, y: 84, num: 2, rating: 77 },
  { pos: 'GB', x: 50, y: 93, num: 1, rating: 79 },
]

const POOL_NAMES = [
  ['Diallo', 'Bamba', 'Kouadio', 'Koné', 'Traoré', 'Sangaré', 'Fofana', 'Cissé', 'Yao', 'Coulibaly', 'Touré'],
  ['Ouattara', 'Gnahoré', 'Kambou', 'Méité', 'Konaté', 'Sylla', 'Diabaté', 'Bakayoko', 'Dembélé', 'Zadi', 'Kouyaté'],
]

export function getMatchLineup(match: FixtureItem): MatchLineupData {
  if (match.id === 'asec-afad-j12') {
    return ASEC_AFAD_LINEUP
  }

  const homeClub = getClubBySlug(match.homeSlug)
  const awayClub = getClubBySlug(match.awaySlug)
  const homePool = PLAYERS.filter((p) => p.clubSlug === match.homeSlug)
  const awayPool = PLAYERS.filter((p) => p.clubSlug === match.awaySlug)

  const homeLead = homePool[0] ?? PLAYERS[0]
  const awayLead = awayPool[0] ?? PLAYERS[3]

  const homeStarters: MatchStarter[] = GENERIC_HOME_COORDS_433.map((slot, idx) => {
    const matched = idx === 5 && homePool[0] ? homePool[0] : homePool[idx]
    const fallbackName = POOL_NAMES[0][(idx + match.matchday) % POOL_NAMES[0].length]
    return {
      id: `${match.id}-h-${idx}`,
      number: matched?.shirtNumber ?? slot.num,
      shortName: matched ? matched.name : fallbackName,
      fullName: matched ? matched.name : `${String.fromCharCode(65 + (idx % 6))}. ${fallbackName}`,
      position: matched?.positionCode ?? slot.pos,
      rating: matched?.rating ?? slot.rating,
      x: slot.x,
      y: slot.y,
      portraitUrl: matched?.portraitUrl ?? null,
      playerSlug: matched?.slug,
    }
  })

  const awayStarters: MatchStarter[] = GENERIC_AWAY_COORDS_4231.map((slot, idx) => {
    const matched = idx === 0 && awayPool[0] ? awayPool[0] : awayPool[idx]
    const fallbackName = POOL_NAMES[1][(idx + match.matchday) % POOL_NAMES[1].length]
    return {
      id: `${match.id}-a-${idx}`,
      number: matched?.shirtNumber ?? slot.num,
      shortName: matched ? matched.name : fallbackName,
      fullName: matched ? matched.name : `${String.fromCharCode(66 + (idx % 6))}. ${fallbackName}`,
      position: matched?.positionCode ?? slot.pos,
      rating: matched?.rating ?? slot.rating,
      x: slot.x,
      y: slot.y,
      portraitUrl: matched?.portraitUrl ?? null,
      playerSlug: matched?.slug,
    }
  })

  const hasPlayedSubs = match.status === 'finished' || match.status === 'live'

  return {
    homeFormation: '4-3-3',
    awayFormation: '4-2-3-1',
    homeCoach: homeClub.coach,
    awayCoach: awayClub.coach,
    homeStarters,
    awayStarters,
    substitutions: hasPlayedSubs
      ? [
          {
            id: `${match.id}-sub-1`,
            minute: "59'",
            team: 'home',
            teamName: match.homeName,
            reason: 'Changement tactique',
            playerIn: { number: 18, name: 'L. Traoré', position: 'MC', rating: 78 },
            playerOut: { number: 6, name: homeStarters[6]?.fullName ?? 'D. Yao', position: 'MDC', rating: 77 },
          },
          {
            id: `${match.id}-sub-2`,
            minute: "72'",
            team: 'away',
            teamName: match.awayName,
            reason: 'Fraîcheur offensive',
            playerIn: { number: 27, name: 'O. Dosso', position: 'BU', rating: 78 },
            playerOut: { number: 11, name: awayStarters[1]?.fullName ?? 'M. Koné', position: 'MG', rating: 76 },
          },
        ]
      : [],
    homeBench: [
      { number: 16, name: 'B. Sangaré', position: 'GB', rating: 76 },
      { number: 13, name: 'I. Kouyaté', position: 'DC', rating: 77 },
      { number: 14, name: 'M. Bamba', position: 'MC', rating: 78 },
      { number: 21, name: 'M. Cissé', position: 'AD', rating: 76 },
      { number: 24, name: 'A. Bamba', position: 'BU', rating: 77 },
    ],
    awayBench: [
      { number: 30, name: 'K. Diarra', position: 'GB', rating: 75 },
      { number: 14, name: 'S. Kouakou', position: 'DC', rating: 77 },
      { number: 19, name: 'Y. Konaté', position: 'MC', rating: 78 },
      { number: 22, name: 'F. Diomandé', position: 'AG', rating: 76 },
      { number: 25, name: 'H. Touré', position: 'MDC', rating: 76 },
    ],
    keyDuel: {
      home: {
        id: `duel-${match.id}-h`,
        playerSlug: homeLead.slug,
        name: homeLead.name.toUpperCase(),
        shirtNumber: homeLead.shirtNumber,
        rating: homeLead.rating,
        position: homeLead.positionCode,
        clubName: homeClub.name,
        clubShort: homeClub.shortName,
        imageUrl: homeLead.portraitUrl,
        stats: homeLead.radar,
      },
      away: {
        id: `duel-${match.id}-a`,
        playerSlug: awayLead.slug,
        name: awayLead.name.toUpperCase(),
        shirtNumber: awayLead.shirtNumber,
        rating: awayLead.rating,
        position: awayLead.positionCode,
        clubName: awayClub.name,
        clubShort: awayClub.shortName,
        imageUrl: awayLead.portraitUrl,
        stats: awayLead.radar,
      },
    },
  }
}

export interface MatchStatComparison {
  id: string
  label: string
  homeValue: string
  awayValue: string
  homeRatio: number
  isBalancedZero?: boolean
}

export interface MatchTimelineEvent {
  minute: string
  team: 'home' | 'away'
  kind: 'goal' | 'yellow' | 'red' | 'sub'
  title: string
  detail: string
}

export interface MatchFullStatsData {
  timeline: MatchTimelineEvent[]
  overviewBars: MatchStatComparison[]
  fullBars: MatchStatComparison[]
  referee: string
  refereeRole: string
  attendance: string
  pitchQuality: string
}

export function getMatchStatsData(match: FixtureItem): MatchFullStatsData {
  if (match.id === 'asec-afad-j12') {
    return {
      timeline: (match.events ?? FIXTURES[0].events!).map((e) => ({
        minute: e.minute,
        team: e.team,
        kind: e.kind ?? 'goal',
        title: e.title,
        detail: e.detail,
      })),
      overviewBars: [
        { id: 'ov-poss', label: 'POSSESSION', homeValue: '54%', awayValue: '46%', homeRatio: 54 },
        { id: 'ov-shots', label: 'TIRS (CADRÉS)', homeValue: '12 (7)', awayValue: '9 (4)', homeRatio: 57 },
        { id: 'ov-corners', label: 'CORNERS', homeValue: '6', awayValue: '3', homeRatio: 67 },
        { id: 'ov-fouls', label: 'FAUTES COMMISES', homeValue: '11', awayValue: '14', homeRatio: 44 },
        { id: 'ov-yellows', label: 'CARTONS JAUNES', homeValue: '2', awayValue: '1', homeRatio: 67 },
      ],
      fullBars: [
        { id: 'st-poss', label: 'Possession de balle', homeValue: '54%', awayValue: '46%', homeRatio: 54 },
        { id: 'st-shots', label: 'Tirs total (Cadrés)', homeValue: '14 (7)', awayValue: '9 (4)', homeRatio: 61 },
        { id: 'st-off', label: 'Tirs non cadrés / Contres', homeValue: '5 (2)', awayValue: '3 (2)', homeRatio: 63 },
        { id: 'st-corners', label: 'Corners', homeValue: '6', awayValue: '3', homeRatio: 67 },
        { id: 'st-att', label: 'Attaques / Dangereuses', homeValue: '84 (52)', awayValue: '71 (42)', homeRatio: 54 },
        { id: 'st-pass', label: 'Précision des passes', homeValue: '81% (382/471)', awayValue: '74% (298/402)', homeRatio: 52 },
        { id: 'st-fouls', label: 'Fautes commises', homeValue: '11', awayValue: '14', homeRatio: 44 },
        { id: 'st-yel', label: 'Cartons jaunes', homeValue: '2', awayValue: '1', homeRatio: 67 },
        { id: 'st-red', label: 'Cartons rouges', homeValue: '0', awayValue: '0', homeRatio: 50, isBalancedZero: true },
        { id: 'st-offside', label: 'Hors-jeu', homeValue: '3', awayValue: '2', homeRatio: 60 },
        { id: 'st-saves', label: 'Arrêts du gardien', homeValue: '3', awayValue: '5', homeRatio: 38 },
        { id: 'st-duels', label: 'Duels gagnés', homeValue: '53%', awayValue: '47%', homeRatio: 53 },
        { id: 'st-tackles', label: 'Tacles réussis', homeValue: '12 (75%)', awayValue: '10 (68%)', homeRatio: 55 },
      ],
      referee: 'K. Bamba',
      refereeRole: 'Officiel de rencontre',
      attendance: '22 450 spectateurs',
      pitchQuality: 'Excellente',
    }
  }

  const basePoss = match.stats?.possessionHome ?? 52
  const awayPoss = 100 - basePoss
  const onHome = match.stats?.shotsOnTargetHome ?? 5
  const onAway = match.stats?.shotsOnTargetAway ?? 3
  const cHome = match.stats?.cornersHome ?? 5
  const cAway = match.stats?.cornersAway ?? 4
  const isScheduled = match.status === 'scheduled'

  const fallbackEvents: MatchTimelineEvent[] = isScheduled
    ? [
        {
          minute: match.minuteOrTime,
          team: 'home',
          kind: 'sub',
          title: `COUP D'ENVOI • ${match.homeName.toUpperCase()} vs ${match.awayName.toUpperCase()}`,
          detail: `${match.dateLabel} • ${match.venue}`,
        },
      ]
    : (match.events ?? [
        {
          minute: "28'",
          team: 'home',
          kind: 'goal',
          title: `BUT • ${match.homeName.toUpperCase()} (1 - 0)`,
          detail: 'Ouverture du score sur attaque placée',
        },
        {
          minute: "61'",
          team: 'away',
          kind: 'yellow',
          title: `Carton Jaune • ${match.awayName.toUpperCase()}`,
          detail: 'Intervention en retard au milieu de terrain',
        },
      ]).map((e) => ({
        minute: e.minute,
        team: e.team,
        kind: e.kind ?? 'goal',
        title: e.title,
        detail: e.detail,
      }))

  return {
    timeline: fallbackEvents,
    overviewBars: [
      { id: 'ov-poss', label: 'POSSESSION', homeValue: `${basePoss}%`, awayValue: `${awayPoss}%`, homeRatio: basePoss },
      {
        id: 'ov-shots',
        label: 'TIRS (CADRÉS)',
        homeValue: `${onHome + 4} (${onHome})`,
        awayValue: `${onAway + 3} (${onAway})`,
        homeRatio: Math.round(((onHome + 4) / (onHome + onAway + 7)) * 100),
      },
      {
        id: 'ov-corners',
        label: 'CORNERS',
        homeValue: String(cHome),
        awayValue: String(cAway),
        homeRatio: Math.round((cHome / Math.max(1, cHome + cAway)) * 100),
      },
      { id: 'ov-fouls', label: 'FAUTES COMMISES', homeValue: '10', awayValue: '12', homeRatio: 45 },
      { id: 'ov-yellows', label: 'CARTONS JAUNES', homeValue: '1', awayValue: '2', homeRatio: 33 },
    ],
    fullBars: [
      { id: 'st-poss', label: 'Possession de balle', homeValue: `${basePoss}%`, awayValue: `${awayPoss}%`, homeRatio: basePoss },
      {
        id: 'st-shots',
        label: 'Tirs total (Cadrés)',
        homeValue: `${onHome + 5} (${onHome})`,
        awayValue: `${onAway + 4} (${onAway})`,
        homeRatio: Math.round(((onHome + 5) / (onHome + onAway + 9)) * 100),
      },
      { id: 'st-off', label: 'Tirs non cadrés / Contres', homeValue: '4 (1)', awayValue: '3 (1)', homeRatio: 57 },
      {
        id: 'st-corners',
        label: 'Corners',
        homeValue: String(cHome),
        awayValue: String(cAway),
        homeRatio: Math.round((cHome / Math.max(1, cHome + cAway)) * 100),
      },
      { id: 'st-att', label: 'Attaques / Dangereuses', homeValue: '76 (44)', awayValue: '68 (39)', homeRatio: 53 },
      { id: 'st-pass', label: 'Précision des passes', homeValue: '79% (354/448)', awayValue: '75% (312/416)', homeRatio: 51 },
      { id: 'st-fouls', label: 'Fautes commises', homeValue: '10', awayValue: '12', homeRatio: 45 },
      { id: 'st-yel', label: 'Cartons jaunes', homeValue: '1', awayValue: '2', homeRatio: 33 },
      { id: 'st-red', label: 'Cartons rouges', homeValue: '0', awayValue: '0', homeRatio: 50, isBalancedZero: true },
      { id: 'st-offside', label: 'Hors-jeu', homeValue: '2', awayValue: '2', homeRatio: 50 },
      { id: 'st-saves', label: 'Arrêts du gardien', homeValue: '3', awayValue: '4', homeRatio: 43 },
      { id: 'st-duels', label: 'Duels gagnés', homeValue: '51%', awayValue: '49%', homeRatio: 51 },
      { id: 'st-tackles', label: 'Tacles réussis', homeValue: '11 (72%)', awayValue: '10 (67%)', homeRatio: 52 },
    ],
    referee: match.stats?.referee ?? 'K. Bamba',
    refereeRole: 'Officiel de rencontre',
    attendance: '14 800 spectateurs',
    pitchQuality: 'Bonne',
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    import.meta.env.NEXT_PUBLIC_SUPABASE_URL &&
      import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  )
}


