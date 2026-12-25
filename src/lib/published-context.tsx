import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AdminStandingItem, AdminStatEntryItem, PublishedFreshnessMeta } from '@/lib/admin-types'

export interface PublishedClubEntry {
  slug: string
  name: string
  shortName: string
  city: string
  stadium: string
  primaryColor: string
  secondaryColor: string
  logoUrl: string | null
  logoVersion: number
  coverUrl: string | null
  description: string
}

export interface PublishedPlayerEntry {
  id: string
  slug: string
  season: string
  fullName: string
  clubSlug: string
  clubName: string
  positionGroup: 'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'
  positionCode: string
  shirtNumber: number | null
  nationality: string | null
  dateOfBirth?: string | null
  age?: number | null
  height?: string | null
  weight?: string | null
  biography: string | null
  portraitUrl: string | null
  photoVersion: number
  photoCrop: { x: number; y: number; zoom: number } | null
  source?: string | null
  clubTransferHistory?: Array<{
    fromClubSlug: string
    fromClubName: string
    toClubSlug: string
    toClubName: string
    season: string
    recordedAt: string
    note: string
  }>
  seasonStats: {
    appearances?: number | null
    starts?: number | null
    goals?: number | null
    assists?: number | null
    minutes?: number | null
    yellowCards?: number | null
    redCards?: number | null
    saves?: number | null
    goalsConceded?: number | null
    cleanSheets?: number | null
    shotsOnTargetFaced?: number | null
    rating?: number | null
  } | null
  verifiedStats: boolean
}

export interface PublishedMatchEntry {
  id: string
  season: string
  matchday: number
  dedupeKey: string
  homeSlug: string
  homeName: string
  awaySlug: string
  awayName: string
  kickoffLabel: string
  venue: string
  status: string
  homeScore: number | null
  awayScore: number | null
  statsJson: Record<string, unknown> | null
  source: string
}

export interface PublishedPublicSnapshotClient {
  ok: boolean
  cacheVersion: number
  cacheTags: Record<string, number>
  updatedAt: string
  freshness?: PublishedFreshnessMeta
  clubs: PublishedClubEntry[]
  players: PublishedPlayerEntry[]
  matches: PublishedMatchEntry[]
  standings: AdminStandingItem[]
  statsEntries: AdminStatEntryItem[]
  mediaByEntity: Record<
    string,
    { url: string; version: number; cropHint: { x: number; y: number; zoom: number } | null; altText: string }
  >
}

interface PublishedContextValue {
  snapshot: PublishedPublicSnapshotClient | null
  cacheVersion: number
  refresh: () => Promise<void>
  getClubLogoUrl: (clubSlug: string | undefined) => string | null
  getClubOverlay: (clubSlug: string | undefined) => PublishedClubEntry | null
  getPlayerPhoto: (
    playerIdOrSlug: string | undefined,
  ) => { url: string; cropHint: { x: number; y: number; zoom: number } | null } | null
  getMatchOverlay: (matchIdOrKey: string | undefined) => PublishedMatchEntry | null
}

const PublishedOverlayContext = createContext<PublishedContextValue | null>(null)

export function PublishedOverlayProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<PublishedPublicSnapshotClient | null>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/published-content', {
        method: 'GET',
        cache: 'no-store',
        headers: { accept: 'application/json' },
      })
      if (!res.ok) return
      const json = (await res.json()) as PublishedPublicSnapshotClient
      if (json && json.ok) {
        setSnapshot(json)
      }
    } catch {
      // Offline / network fallback keeps existing public view functional
    }
  }, [])

  useEffect(() => {
    void refresh()

    const handleCustomEvent = () => {
      void refresh()
    }
    window.addEventListener('onze-ci:published', handleCustomEvent)

    let channel: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('onze-ci-published-updates')
        channel.onmessage = () => {
          void refresh()
        }
      }
    } catch {
      channel = null
    }

    return () => {
      window.removeEventListener('onze-ci:published', handleCustomEvent)
      try {
        channel?.close()
      } catch {
        // Ignore close error
      }
    }
  }, [refresh])

  const value = useMemo<PublishedContextValue>(() => {
    const clubsBySlug = new Map<string, PublishedClubEntry>()
    const playersByKey = new Map<string, PublishedPlayerEntry>()
    const matchesByKey = new Map<string, PublishedMatchEntry>()

    if (snapshot) {
      for (const c of snapshot.clubs) {
        clubsBySlug.set(c.slug, c)
      }
      for (const p of snapshot.players) {
        playersByKey.set(p.id, p)
        playersByKey.set(p.slug, p)
      }
      for (const m of snapshot.matches) {
        matchesByKey.set(m.id, m)
        matchesByKey.set(m.dedupeKey, m)
      }
    }

    return {
      snapshot,
      cacheVersion: snapshot?.cacheVersion ?? 0,
      refresh,
      getClubOverlay: (slug) => (slug ? clubsBySlug.get(slug) ?? null : null),
      getClubLogoUrl: (slug) => {
        if (!slug || !snapshot) return null
        return (
          snapshot.mediaByEntity[`club_logo:${slug}`]?.url ??
          clubsBySlug.get(slug)?.logoUrl ??
          null
        )
      },
      getPlayerPhoto: (idOrSlug) => {
        if (!idOrSlug || !snapshot) return null
        const direct = snapshot.mediaByEntity[`player_photo:${idOrSlug}`]
        if (direct) {
          return { url: direct.url, cropHint: direct.cropHint }
        }
        const player = playersByKey.get(idOrSlug)
        if (player?.portraitUrl) {
          return { url: player.portraitUrl, cropHint: player.photoCrop }
        }
        return null
      },
      getMatchOverlay: (idOrKey) => (idOrKey ? matchesByKey.get(idOrKey) ?? null : null),
    }
  }, [snapshot, refresh])

  return (
    <PublishedOverlayContext.Provider value={value}>
      {children}
    </PublishedOverlayContext.Provider>
  )
}

export function usePublishedOverlay(): PublishedContextValue {
  const ctx = useContext(PublishedOverlayContext)
  if (ctx) return ctx
  return {
    snapshot: null,
    cacheVersion: 0,
    refresh: async () => undefined,
    getClubLogoUrl: () => null,
    getClubOverlay: () => null,
    getPlayerPhoto: () => null,
    getMatchOverlay: () => null,
  }
}
