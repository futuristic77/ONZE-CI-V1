import { CompetitionView } from '@/components/views/competition-view'
import { ClubProfileView } from '@/components/views/club-profile-view'
import {
  AdminSafeView,
  CardsShowcaseView,
  ClubsDirectoryView,
  SearchResultsView,
} from '@/components/views/directory-views'
import { MatchDetailView, MatchesView } from '@/components/views/matches-view'
import { PlayerProfileView } from '@/components/views/player-profile-view'
import { PlayersHubView, type PlayersHubTab } from '@/components/views/players-hub-view'

export type SectionVariant =
  | 'competition'
  | 'matches'
  | 'players'
  | 'clubs'
  | 'cards'
  | 'club'
  | 'player'
  | 'match'
  | 'search'

export interface SectionPageProps {
  eyebrow: string
  title: string
  description: string
  nextSteps: string[]
  adminOnly?: boolean
  variant?: SectionVariant
  query?: string
  clubSlug?: string
  playerSlug?: string
  matchId?: string
  initialTab?: PlayersHubTab
}

export function SectionPage({
  adminOnly = false,
  variant,
  query = '',
  clubSlug = 'demo-abidjan',
  playerSlug = 'koffi-yao',
  matchId = 'asec-afad-j12',
  initialTab = 'overview',
}: SectionPageProps) {
  if (adminOnly) return <AdminSafeView />
  if (variant === 'competition') return <CompetitionView />
  if (variant === 'matches') return <MatchesView />
  if (variant === 'match') return <MatchDetailView matchId={matchId} />
  if (variant === 'clubs') return <ClubsDirectoryView />
  if (variant === 'club') return <ClubProfileView clubSlug={clubSlug} />
  if (variant === 'players') return <PlayersHubView initialTab={initialTab} />
  if (variant === 'player') return <PlayerProfileView playerSlug={playerSlug} />
  if (variant === 'cards') return <CardsShowcaseView />
  if (variant === 'search') return <SearchResultsView query={query} />
  return <ClubsDirectoryView />
}
