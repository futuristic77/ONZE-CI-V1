export type UUID = string
export type ISODate = string

export interface Season {
  id: UUID
  name: string
  startsOn: ISODate
  endsOn: ISODate
  isCurrent: boolean
}

export interface Club {
  id: UUID
  name: string
  slug: string
  crestUrl: string | null
  city: string | null
}

export interface Player {
  id: UUID
  firstName: string
  lastName: string
  slug: string
  dateOfBirth: ISODate | null
  nationality: string | null
  position: 'goalkeeper' | 'defender' | 'midfielder' | 'forward' | null
  portraitUrl: string | null
}

export interface ClubMembership {
  id: UUID
  playerId: UUID
  clubId: UUID
  seasonId: UUID
  shirtNumber: number | null
  startsOn: ISODate | null
  endsOn: ISODate | null
}

export interface Matchday {
  id: UUID
  seasonId: UUID
  number: number
  name: string | null
}

export interface Match {
  id: UUID
  seasonId: UUID
  matchdayId: UUID | null
  homeClubId: UUID
  awayClubId: UUID
  kickoffAt: string | null
  status: 'scheduled' | 'live' | 'finished' | 'postponed' | 'cancelled'
  homeScore: number | null
  awayScore: number | null
}

export interface Standing {
  id: UUID
  seasonId: UUID
  clubId: UUID
  rank: number
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  points: number
}

export interface PlayerStatistics {
  id: UUID
  playerId: UUID
  seasonId: UUID
  appearances: number
  starts: number
  goals: number
  assists: number
  minutesPlayed: number
  yellowCards: number
}

export interface EditorialNote {
  id: UUID
  subjectType: 'club' | 'player' | 'match' | 'competition'
  subjectId: UUID
  body: string
  createdAt: string
  createdBy: UUID
}

export interface PlayerCard {
  id: UUID
  playerId: UUID
  seasonId: UUID
  designVersion: string
  attributes: Record<string, number>
  publishedAt: string | null
}

export interface MediaAsset {
  id: UUID
  storagePath: string
  mimeType: string
  altText: string | null
  credit: string | null
  sourceId: UUID | null
}

export interface DataSource {
  id: UUID
  name: string
  url: string | null
  attribution: string | null
  checkedAt: string | null
}

export interface ChangeRecord {
  id: UUID
  tableName: string
  recordId: UUID
  action: 'insert' | 'update' | 'delete'
  actorId: UUID | null
  changedAt: string
  changeSummary: string | null
}
