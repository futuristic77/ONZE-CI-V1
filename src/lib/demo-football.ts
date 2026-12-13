export type DemoMatchStatus = 'scheduled' | 'live' | 'finished'

export interface DemoClub {
  id: string
  slug: string
  name: string
  shortName: string
  city: string
  colors: string[]
  accent: string
  founded: string | null
  competition: string
  status: string
  description: string
  crestLabel: string
  memberIds: string[]
}

export interface DemoPlayer {
  id: string
  slug: string
  name: string
  number: number
  position: string
  nationality: string
  status: string
  clubId: string
  standout?: boolean
}

export interface DemoMatch {
  id: string
  homeClubId: string
  awayClubId: string
  kickoff: string
  competition: string
  status: DemoMatchStatus
  homeScore?: number
  awayScore?: number
}

export interface DemoStanding {
  position: number
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
}

export interface ClubDemoRecord {
  club: DemoClub
  players: DemoPlayer[]
  matches: DemoMatch[]
  standing: DemoStanding | null
  news: string[]
}

const demoClubs: DemoClub[] = [
  {
    id: 'club-plateau',
    slug: 'etoile-du-plateau',
    name: 'Étoile du Plateau — Démo',
    shortName: 'Étoile Plateau',
    city: 'Abidjan · Plateau',
    colors: ['Vert', 'Or'],
    accent: '#087b48',
    founded: null,
    competition: 'Ligue 1 · exemple de compétition',
    status: 'Club fictif de démonstration',
    description: 'Une fiche de démonstration pour illustrer la présentation d’un club ivoirien, ses repères et les liens de son écosystème sportif.',
    crestLabel: 'EP',
    memberIds: ['player-demo-01', 'player-demo-02', 'player-demo-03', 'player-demo-04', 'player-demo-05'],
  },
  {
    id: 'club-lagune',
    slug: 'lagune-fc',
    name: 'Lagune FC — Démo',
    shortName: 'Lagune FC',
    city: 'Abidjan · Cocody',
    colors: ['Bleu', 'Blanc'],
    accent: '#315bc4',
    founded: null,
    competition: 'Ligue 1 · exemple de compétition',
    status: 'Club fictif de démonstration',
    description: 'Un second profil fictif conçu pour montrer le maillage entre clubs, effectifs, rencontres et compétition.',
    crestLabel: 'LF',
    memberIds: ['player-demo-06', 'player-demo-07', 'player-demo-08', 'player-demo-09', 'player-demo-10'],
  },
  {
    id: 'club-baoule',
    slug: 'baoule-sporting',
    name: 'Baoulé Sporting — Démo',
    shortName: 'Baoulé Sporting',
    city: 'Yamoussoukro',
    colors: ['Orange', 'Noir'],
    accent: '#bd5d17',
    founded: null,
    competition: 'Ligue 1 · exemple de compétition',
    status: 'Club fictif de démonstration',
    description: 'Exemple éditorial sans affiliation réelle, noms d’athlètes réels ni statistiques officielles.',
    crestLabel: 'BS',
    memberIds: ['player-demo-11', 'player-demo-12', 'player-demo-13', 'player-demo-14', 'player-demo-15'],
  },
  {
    id: 'club-montagnes',
    slug: 'montagnes-fc',
    name: 'Montagnes FC — Démo',
    shortName: 'Montagnes FC',
    city: 'Man',
    colors: ['Vert', 'Blanc'],
    accent: '#496c49',
    founded: null,
    competition: 'Ligue 1 · exemple de compétition',
    status: 'Club fictif de démonstration',
    description: 'Fiche synthétique de démonstration, prévue pour accueillir ultérieurement des données sourcées.',
    crestLabel: 'MF',
    memberIds: ['player-demo-16', 'player-demo-17', 'player-demo-18', 'player-demo-19', 'player-demo-20'],
  },
]

const demoPlayers: DemoPlayer[] = Array.from({ length: 20 }, (_, index) => {
  const number = index + 1
  const club = demoClubs[Math.floor(index / 5)]
  const positions = ['Gardien', 'Défenseur', 'Milieu', 'Attaquant', 'Milieu']
  return {
    id: `player-demo-${String(number).padStart(2, '0')}`,
    slug: `joueur-demo-${String(number).padStart(2, '0')}`,
    name: `Joueur Démo ${String(number).padStart(2, '0')}`,
    number: ((number * 7) % 30) + 1,
    position: positions[index % positions.length],
    nationality: 'Non renseignée · exemple',
    status: 'Effectif de démonstration',
    clubId: club.id,
    standout: number % 5 === 1,
  }
})

const demoMatches: DemoMatch[] = [
  { id: 'demo-match-01', homeClubId: 'club-plateau', awayClubId: 'club-lagune', kickoff: '2027-01-18T16:00:00', competition: 'Ligue 1 · Démo', status: 'scheduled' },
  { id: 'demo-match-02', homeClubId: 'club-baoule', awayClubId: 'club-montagnes', kickoff: '2026-12-02T16:00:00', competition: 'Ligue 1 · Démo', status: 'finished', homeScore: 2, awayScore: 1 },
  { id: 'demo-match-03', homeClubId: 'club-lagune', awayClubId: 'club-baoule', kickoff: '2027-01-22T18:00:00', competition: 'Ligue 1 · Démo', status: 'scheduled' },
  { id: 'demo-match-04', homeClubId: 'club-montagnes', awayClubId: 'club-plateau', kickoff: '2026-11-29T15:00:00', competition: 'Ligue 1 · Démo', status: 'finished', homeScore: 0, awayScore: 0 },
]

const demoStandings: Record<string, DemoStanding> = {
  'club-plateau': { position: 1, played: 8, won: 5, drawn: 2, lost: 1, goalsFor: 14, goalsAgainst: 6 },
  'club-lagune': { position: 2, played: 8, won: 4, drawn: 3, lost: 1, goalsFor: 11, goalsAgainst: 6 },
  'club-baoule': { position: 3, played: 8, won: 4, drawn: 1, lost: 3, goalsFor: 10, goalsAgainst: 8 },
  'club-montagnes': { position: 4, played: 8, won: 3, drawn: 2, lost: 3, goalsFor: 9, goalsAgainst: 10 },
}

export const demoClubRecords: ClubDemoRecord[] = demoClubs.map((club) => ({
  club,
  players: demoPlayers.filter((player) => club.memberIds.includes(player.id)),
  matches: demoMatches.filter((match) => match.homeClubId === club.id || match.awayClubId === club.id),
  standing: demoStandings[club.id] ?? null,
  news: [],
}))

export const demoClubsBySlug = Object.fromEntries(demoClubRecords.map((record) => [record.club.slug, record])) as Record<string, ClubDemoRecord>
export const demoPlayersBySlug = Object.fromEntries(demoPlayers.map((player) => [player.slug, player])) as Record<string, DemoPlayer>
export const demoClubsById = Object.fromEntries(demoClubs.map((club) => [club.id, club])) as Record<string, DemoClub>
export const demoMatchesById = Object.fromEntries(demoMatches.map((match) => [match.id, match])) as Record<string, DemoMatch>
export const allDemoPlayers = demoPlayers

export function getClubForPlayer(player: DemoPlayer) {
  return demoClubs.find((club) => club.id === player.clubId)
}

export function getMatchClubs(match: DemoMatch) {
  return { home: demoClubsById[match.homeClubId], away: demoClubsById[match.awayClubId] }
}
