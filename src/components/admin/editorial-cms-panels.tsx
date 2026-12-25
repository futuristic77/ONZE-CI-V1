import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Globe,
  ListOrdered,
  Lock,
  Plus,
  Rocket,
  RotateCcw,
  Settings2,
  ShieldCheck,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type {
  AdminGovernanceState,
  AdminPlayerGovernanceItem,
  AdminSettingsConfig,
  AdminStandingItem,
  AdminStatEntryItem,
  CanonicalClubItem,
  PublicationBatchItem,
  PublicationWorkflowStatus,
  SourceRegistryItem,
} from '@/lib/admin-types'

const PUB_STATUS_LABELS: Record<PublicationWorkflowStatus, { label: string; color: string }> = {
  to_verify: { label: 'À vérifier', color: 'text-[#5C645E]' },
  pending: { label: 'En attente', color: 'text-[#F27D16]' },
  validated: { label: 'Validé', color: 'text-[#0EA652]' },
  ready_to_publish: { label: 'Prêt à publier', color: 'text-[#0EA652]' },
  published: { label: 'Publié', color: 'text-[#003A1F]' },
  rejected: { label: 'Refusé', color: 'text-[#E53935]' },
  needs_correction: { label: 'À corriger', color: 'text-[#E53935]' },
}

export function SourceRegistrySection({ sources }: { sources: SourceRegistryItem[] }) {
  return (
    <section className="section-card flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="section-kicker">REGISTRE MULTI-SOURCES · BUDGET 0 FCFA</span>
          <h2 className="section-title text-base mt-0.5 tabular-nums">
            Sources intégrées ({sources.length})
          </h2>
        </div>
        <span className="text-[11px] font-semibold text-[#5C645E]">
          API-Football exclu · SofaScore référence manuelle uniquement
        </span>
      </div>

      <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
              <th className="py-2.5 px-3">Source</th>
              <th className="py-2.5 px-3">Type / Autorisation</th>
              <th className="py-2.5 px-3">Catégories accessibles</th>
              <th className="py-2.5 px-3">Poids</th>
              <th className="py-2.5 px-3">Fraîcheur / Relevés</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white">
            {sources.map((src) => (
              <tr key={src.id} className="align-top">
                <td className="py-3 px-3 min-w-[200px]">
                  <div className="font-bold text-[#141715] flex items-center gap-1.5">
                    <span>{src.name}</span>
                    <a
                      href={src.referenceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#0EA652]"
                      title="Ouvrir l'URL de référence"
                    >
                      <ExternalLink size={12} />
                    </a>
                  </div>
                  <p className="text-[11px] text-[#5C645E] mt-0.5">{src.note}</p>
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <div className="font-semibold text-[#141715]">{src.collectionType}</div>
                  <div
                    className={`text-[11px] font-semibold mt-0.5 ${
                      src.authorizationStatus === 'authorized_robots'
                        ? 'text-[#0EA652]'
                        : src.authorizationStatus === 'pending_authorization'
                          ? 'text-[#F27D16]'
                          : 'text-[#E53935]'
                    }`}
                  >
                    {src.authorizationStatus}
                  </div>
                  <div className="text-[11px] text-[#5C645E]">
                    Auto : {src.autoCollectEnabled ? 'Activé' : 'Désactivé'} · robots :{' '}
                    {src.robotsAllowed ? 'OK' : 'Refusé'}
                  </div>
                </td>
                <td className="py-3 px-3 text-[11px] text-[#5C645E] min-w-[180px]">
                  {src.accessibleCategories.length > 0 ? src.accessibleCategories.join(', ') : 'Aucune (référence / bloqué)'}
                </td>
                <td className="py-3 px-3 font-bold tabular-nums">{src.authorityWeight.toFixed(2)}</td>
                <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                  <div className="font-semibold text-[#141715]">{src.freshnessStatus}</div>
                  <div className="text-[11px] text-[#5C645E]">
                    {src.recordsCount} relevés · {src.errorsCount} err. · HTTP {src.lastHttpStatus ?? '—'}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function StandingsManagerPanel({
  standings,
  clubs,
  busy,
  onAction,
}: {
  standings: AdminStandingItem[]
  clubs: CanonicalClubItem[]
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [clubSlug, setClubSlug] = useState(clubs[0]?.canonicalSlug ?? 'asec-mimosas')
  const [rank, setRank] = useState('1')
  const [played, setPlayed] = useState('10')
  const [won, setWon] = useState('5')
  const [drawn, setDrawn] = useState('2')
  const [lost, setLost] = useState('3')
  const [goalsFor, setGoalsFor] = useState('11')
  const [goalsAgainst, setGoalsAgainst] = useState('8')
  const [source, setSource] = useState('manual_admin')
  const [pubStatus, setPubStatus] = useState<PublicationWorkflowStatus>('ready_to_publish')

  const computedPts = Number(won || 0) * 3 + Number(drawn || 0)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await onAction({
      action: 'upsert_standing',
      clubSlug,
      rank: Number(rank),
      played: Number(played),
      won: Number(won),
      drawn: Number(drawn),
      lost: Number(lost),
      goalsFor: Number(goalsFor),
      goalsAgainst: Number(goalsAgainst),
      points: computedPts,
      source,
      publicationStatus: pubStatus,
      justification: `Mise à jour classement ${clubSlug} (${computedPts} pts)`,
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="section-card flex flex-col gap-3">
        <div>
          <span className="section-kicker">CLASSEMENTS · CONTRÔLE ARITHMÉTIQUE STRICT</span>
          <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
            <ListOrdered size={18} className="text-[#0EA652]" /> Ajouter ou corriger une ligne de classement
          </h2>
        </div>
        <form onSubmit={handleSubmit} className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <label className="col-span-2 flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">Club</span>
            <select
              value={clubSlug}
              onChange={(e) => setClubSlug(e.target.value)}
              className="min-h-[38px] px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.16)] bg-white"
            >
              {clubs.map((c) => (
                <option key={c.canonicalSlug} value={c.canonicalSlug}>
                  {c.officialName}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">Rang</span>
            <input type="number" min={1} max={30} value={rank} onChange={(e) => setRank(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">Joués (J)</span>
            <input type="number" min={0} value={played} onChange={(e) => setPlayed(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">V</span>
            <input type="number" min={0} value={won} onChange={(e) => setWon(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">N</span>
            <input type="number" min={0} value={drawn} onChange={(e) => setDrawn(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">D</span>
            <input type="number" min={0} value={lost} onChange={(e) => setLost(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">BP / BC</span>
            <div className="flex gap-1">
              <input type="number" min={0} value={goalsFor} onChange={(e) => setGoalsFor(e.target.value)} className="w-1/2 min-h-[38px] px-2 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
              <input type="number" min={0} value={goalsAgainst} onChange={(e) => setGoalsAgainst(e.target.value)} className="w-1/2 min-h-[38px] px-2 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
            </div>
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">Source &amp; statut éditorial</span>
            <div className="flex gap-2">
              <select value={source} onChange={(e) => setSource(e.target.value)} className="w-1/2 min-h-[38px] px-2 rounded border border-[rgba(20,23,21,0.16)] bg-white">
                <option value="manual_admin">Saisie admin</option>
                <option value="10namic">10NAMIC</option>
                <option value="gsa">Global Sports Archive</option>
                <option value="afad">AFAD</option>
                <option value="asec">ASEC</option>
              </select>
              <select value={pubStatus} onChange={(e) => setPubStatus(e.target.value as PublicationWorkflowStatus)} className="w-1/2 min-h-[38px] px-2 rounded border border-[rgba(20,23,21,0.16)] bg-white">
                <option value="pending">Brouillon (en attente)</option>
                <option value="ready_to_publish">Prêt à publier</option>
              </select>
            </div>
          </label>
          <div className="col-span-2 flex items-end justify-between gap-2">
            <span className="text-xs font-bold text-[#0EA652] tabular-nums">Points calculés : {computedPts}</span>
            <button type="submit" disabled={busy} className="btn-green min-h-[38px] text-xs py-1.5 px-4">
              <Plus size={14} /> Enregistrer brouillon
            </button>
          </div>
        </form>
      </section>

      <section className="section-card">
        <h3 className="section-title text-base mb-3 tabular-nums">
          Lignes enregistrées ({standings.length})
        </h3>
        {standings.length === 0 ? (
          <p className="text-xs text-[#5C645E] py-4 text-center">Aucune ligne éditoriale de classement ajoutée.</p>
        ) : (
          <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs tabular-nums">
              <thead>
                <tr className="bg-[#F8FAF9] text-[#5C645E] border-b border-[rgba(20,23,21,0.09)]">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Club</th>
                  <th className="py-2 px-3">J</th>
                  <th className="py-2 px-3">V/N/D</th>
                  <th className="py-2 px-3">Diff</th>
                  <th className="py-2 px-3">Pts</th>
                  <th className="py-2 px-3">Source</th>
                  <th className="py-2 px-3">Statut</th>
                  <th className="py-2 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white">
                {standings.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 px-3 font-bold">{s.rank}</td>
                    <td className="py-2 px-3 font-semibold">{s.clubName}</td>
                    <td className="py-2 px-3">{s.played}</td>
                    <td className="py-2 px-3">{s.won}/{s.drawn}/{s.lost}</td>
                    <td className="py-2 px-3">{s.goalsFor - s.goalsAgainst}</td>
                    <td className="py-2 px-3 font-bold">{s.points}</td>
                    <td className="py-2 px-3 uppercase text-[11px] text-[#5C645E]">{s.source}</td>
                    <td className={`py-2 px-3 font-semibold ${PUB_STATUS_LABELS[s.publicationStatus].color}`}>
                      {PUB_STATUS_LABELS[s.publicationStatus].label}
                    </td>
                    <td className="py-2 px-3 text-right">
                      {s.validationStatus !== 'validated' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onAction({
                              action: 'arbitrate_standing',
                              standingId: s.id,
                              arbitrationAction: 'accept_source',
                              selectedSource: s.source,
                              rank: s.rank,
                              played: s.played,
                              won: s.won,
                              drawn: s.drawn,
                              lost: s.lost,
                              goalsFor: s.goalsFor,
                              goalsAgainst: s.goalsAgainst,
                              points: s.points,
                              justification: `Validation éditoriale du classement ${s.clubName} (${s.source}) après contrôle arithmétique.`,
                            })
                          }
                          className="min-h-[30px] px-2.5 py-1 rounded border border-[#0EA652]/40 bg-[#0EA652]/8 text-[11px] font-semibold text-[#003A1F] hover:bg-[#0EA652]/15"
                        >
                          Valider
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#0EA652] font-semibold">Vérifié</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export function StatsManagerPanel({
  statsEntries,
  clubs,
  players = [],
  standings = [],
  season = '2026-2027',
  busy,
  onAction,
}: {
  statsEntries: AdminStatEntryItem[]
  clubs: CanonicalClubItem[]
  players?: AdminPlayerGovernanceItem[]
  standings?: AdminStandingItem[]
  season?: string
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [category, setCategory] = useState<AdminStatEntryItem['category']>('scorer')
  const [entityName, setEntityName] = useState('')
  const [clubSlug, setClubSlug] = useState(clubs[0]?.canonicalSlug ?? 'asec-mimosas')
  const [metricLabel, setMetricLabel] = useState('Buts')
  const [metricValue, setMetricValue] = useState('1')
  const [verified, setVerified] = useState(false)
  const [source, setSource] = useState('manual_admin')

  const topScorers = useMemo(() => {
    const clubMap = new Map(clubs.map((c) => [c.canonicalSlug, c.officialName]))
    const byKey = new Map<
      string,
      {
        id: string
        name: string
        clubName: string
        goals: number
        appearances: number | null
        source: string
        verified: boolean
      }
    >()
    for (const p of players) {
      if (p.validationStatus !== 'validated') continue
      const g = p.seasonStats?.goals
      if (typeof g !== 'number' || g <= 0) continue
      const key = `${p.clubSlug}:${p.fullName.toLowerCase()}`
      const existing = byKey.get(key)
      if (!existing || g > existing.goals) {
        byKey.set(key, {
          id: p.id,
          name: p.fullName,
          clubName: p.clubName,
          goals: g,
          appearances: p.seasonStats?.appearances ?? null,
          source: p.statsSource ?? p.source,
          verified: true,
        })
      }
    }
    for (const st of statsEntries) {
      if (st.category !== 'scorer' || !st.verified) continue
      const key = `${st.clubSlug}:${st.entityName.toLowerCase()}`
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: st.id,
          name: st.entityName,
          clubName: clubMap.get(st.clubSlug) ?? st.clubSlug,
          goals: st.metricValue,
          appearances: null,
          source: st.source,
          verified: st.verified,
        })
      }
    }
    return [...byKey.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name, 'fr'))
  }, [players, statsEntries, clubs])

  const coverageSummary = useMemo(() => {
    const validatedPlayers = players.filter((p) => p.validationStatus === 'validated')
    const goalkeepers = validatedPlayers.filter((p) => (p.positionCode ?? '').toUpperCase() === 'GK' || p.positionLabel.toLowerCase().includes('gard'))
    return {
      validatedCount: validatedPlayers.length,
      withAppearances: validatedPlayers.filter((p) => p.seasonStats?.appearances !== null && p.seasonStats?.appearances !== undefined).length,
      withAssists: validatedPlayers.filter((p) => p.seasonStats?.assists !== null && p.seasonStats?.assists !== undefined).length,
      withMinutes: validatedPlayers.filter((p) => p.seasonStats?.minutes !== null && p.seasonStats?.minutes !== undefined).length,
      gkTotal: goalkeepers.length,
      gkWithCleanSheetsOrSaves: goalkeepers.filter(
        (p) =>
          (p.seasonStats?.cleanSheets !== null && p.seasonStats?.cleanSheets !== undefined) ||
          (p.seasonStats?.saves !== null && p.seasonStats?.saves !== undefined),
      ).length,
    }
  }, [players])

  const collectiveStats = useMemo(() => {
    const verifiedStandings = standings.filter((s) => s.validationStatus === 'validated' || s.played > 0)
    const bestAttack = [...verifiedStandings].sort((a, b) => b.goalsFor - a.goalsFor).slice(0, 5)
    const bestDefense = [...verifiedStandings].sort((a, b) => a.goalsAgainst - b.goalsAgainst).slice(0, 5)
    return { total: verifiedStandings.length, bestAttack, bestDefense }
  }, [standings])

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault()
    if (!entityName.trim()) return
    const ok = await onAction({
      action: 'upsert_stat',
      category,
      entityType: category === 'team_stat' ? 'club' : category === 'match_stat' ? 'match' : 'player',
      entityName: entityName.trim(),
      clubSlug,
      metricLabel: metricLabel.trim(),
      metricValue: Number(metricValue),
      verified,
      source,
      publicationStatus: verified ? 'ready_to_publish' : 'pending',
    })
    if (ok) {
      setEntityName('')
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Coverage & Explicit Unavailability Audit */}
      <section className="section-card flex flex-col gap-3">
        <div>
          <span className="section-kicker">COUVERTURE RÉELLE · RÈGLE ZÉRO-FICTION · {season}</span>
          <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
            <BarChart3 size={18} className="text-[#0EA652]" /> État de disponibilité des statistiques individuelles &amp; collectives
          </h2>
          <p className="text-xs text-[#5C645E]">
            Les métriques absentes des sources publiques restent explicitement marquées comme indisponibles (jamais remplacées par 0).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs tabular-nums">
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
            <div className="text-[11px] font-bold uppercase text-[#5C645E]">Buteurs vérifiés</div>
            <div className="text-lg font-extrabold text-[#0EA652] mt-0.5">{topScorers.length}</div>
            <div className="text-[11px] text-[#5C645E]">GSA / fiches joueurs validées</div>
          </div>
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
            <div className="text-[11px] font-bold uppercase text-[#5C645E]">Passes décisives</div>
            <div className={`text-lg font-extrabold mt-0.5 ${coverageSummary.withAssists > 0 ? 'text-[#0EA652]' : 'text-[#F27D16]'}`}>
              {coverageSummary.withAssists > 0 ? `${coverageSummary.withAssists} fiches` : 'Indisponible'}
            </div>
            <div className="text-[11px] text-[#5C645E]">Non publiées par GSA/clubs sans preuve</div>
          </div>
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
            <div className="text-[11px] font-bold uppercase text-[#5C645E]">Minutes jouées</div>
            <div className={`text-lg font-extrabold mt-0.5 ${coverageSummary.withMinutes > 0 ? 'text-[#0EA652]' : 'text-[#F27D16]'}`}>
              {coverageSummary.withMinutes > 0 ? `${coverageSummary.withMinutes} fiches` : 'Indisponible'}
            </div>
            <div className="text-[11px] text-[#5C645E]">Sur {coverageSummary.validatedCount} joueur(s) validés</div>
          </div>
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
            <div className="text-[11px] font-bold uppercase text-[#5C645E]">Gardiens (arrêts / CS)</div>
            <div className={`text-lg font-extrabold mt-0.5 ${coverageSummary.gkWithCleanSheetsOrSaves > 0 ? 'text-[#0EA652]' : 'text-[#F27D16]'}`}>
              {coverageSummary.gkWithCleanSheetsOrSaves > 0
                ? `${coverageSummary.gkWithCleanSheetsOrSaves}/${coverageSummary.gkTotal}`
                : `Indisponible (${coverageSummary.gkTotal} GK)`}
            </div>
            <div className="text-[11px] text-[#5C645E]">Arrêts / clean sheets non fabriqués</div>
          </div>
        </div>
      </section>

      {/* Verified Top Scorers Leaderboard */}
      <section className="section-card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-kicker">CLASSEMENT BUTEURS VÉRIFIÉS · {season}</span>
            <h3 className="section-title text-base mt-0.5 tabular-nums">
              Meilleurs buteurs ({topScorers.length})
            </h3>
          </div>
          <span className="text-[11px] text-[#5C645E]">Source prioritaire : GSA &amp; fiches arbitrées</span>
        </div>

        {topScorers.length === 0 ? (
          <p className="text-xs text-[#5C645E] py-3">Aucun buteur validé enregistré pour le moment.</p>
        ) : (
          <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Buteur</th>
                  <th className="py-2 px-3">Club</th>
                  <th className="py-2 px-3">Buts</th>
                  <th className="py-2 px-3">Matchs</th>
                  <th className="py-2 px-3">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white tabular-nums">
                {topScorers.slice(0, 20).map((sc, idx) => (
                  <tr key={sc.id}>
                    <td className="py-2 px-3 font-bold text-[#5C645E]">{idx + 1}</td>
                    <td className="py-2 px-3 font-semibold text-[#141715]">{sc.name}</td>
                    <td className="py-2 px-3 text-[#141715]">{sc.clubName}</td>
                    <td className="py-2 px-3 font-bold text-[#0EA652]">{sc.goals}</td>
                    <td className="py-2 px-3 text-[#5C645E]">{sc.appearances ?? '—'}</td>
                    <td className="py-2 px-3 uppercase text-[11px] text-[#5C645E]">{sc.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Collective Stats Derived from Verified Standings */}
      {collectiveStats.total > 0 && (
        <section className="section-card grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <span className="section-kicker">STATISTIQUES COLLECTIVES · {season}</span>
            <h3 className="text-sm font-bold text-[#141715] mt-0.5 mb-2">Meilleures attaques (buts pour)</h3>
            <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
              {collectiveStats.bestAttack.map((s) => (
                <div key={`att-${s.id}`} className="py-2 px-3 flex items-center justify-between tabular-nums">
                  <span className="font-semibold text-[#141715]">{s.clubName}</span>
                  <span>
                    <strong className="text-[#0EA652]">{s.goalsFor}</strong> buts ({s.played} J)
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <span className="section-kicker">CLASSEMENT VÉRIFIÉ</span>
            <h3 className="text-sm font-bold text-[#141715] mt-0.5 mb-2">Meilleures défenses (buts contre)</h3>
            <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
              {collectiveStats.bestDefense.map((s) => (
                <div key={`def-${s.id}`} className="py-2 px-3 flex items-center justify-between tabular-nums">
                  <span className="font-semibold text-[#141715]">{s.clubName}</span>
                  <span>
                    <strong className="text-[#141715]">{s.goalsAgainst}</strong> encaissés ({s.played} J)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section-card flex flex-col gap-3">
        <div>
          <span className="section-kicker">STATISTIQUES · VÉRIFICATION EXPLICITE</span>
          <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
            <BarChart3 size={18} className="text-[#0EA652]" /> Ajouter une statistique
          </h2>
          <p className="text-xs text-[#5C645E]">
            Toute statistique non vérifiée reste clairement marquée comme telle et n&apos;est jamais présentée comme officielle.
          </p>
        </div>

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <select value={category} onChange={(e) => setCategory(e.target.value as AdminStatEntryItem['category'])} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
            <option value="scorer">Buteur</option>
            <option value="assist">Passeur décisif</option>
            <option value="decisive">Joueur décisif</option>
            <option value="rating">Note joueur</option>
            <option value="match_stat">Statistique match</option>
            <option value="team_stat">Statistique collective</option>
          </select>
          <input type="text" required value={entityName} onChange={(e) => setEntityName(e.target.value)} placeholder="Nom joueur / match / club" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <select value={clubSlug} onChange={(e) => setClubSlug(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
            {clubs.map((c) => (
              <option key={c.canonicalSlug} value={c.canonicalSlug}>
                {c.officialName}
              </option>
            ))}
          </select>
          <input type="text" required value={metricLabel} onChange={(e) => setMetricLabel(e.target.value)} placeholder="Indicateur (ex. Buts)" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="number" step="0.1" required value={metricValue} onChange={(e) => setMetricValue(e.target.value)} placeholder="Valeur" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <select value={source} onChange={(e) => setSource(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
            <option value="manual_admin">Saisie admin</option>
            <option value="gsa">Global Sports Archive</option>
            <option value="10namic">10NAMIC</option>
            <option value="afad">AFAD</option>
            <option value="asec">ASEC</option>
          </select>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-[#141715]">
            <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
            <span>Donnée vérifiée par une source fiable (sinon marquée non vérifiée)</span>
          </label>
          <button type="submit" disabled={busy || !entityName.trim()} className="btn-green min-h-[38px] text-xs py-1.5 px-4 justify-center">
            <Plus size={14} /> Enregistrer
          </button>
        </form>
      </section>

      <section className="section-card">
        <h3 className="section-title text-base mb-2 tabular-nums">Statistiques saisies ({statsEntries.length})</h3>
        {statsEntries.length === 0 ? (
          <p className="text-xs text-[#5C645E] py-4 text-center">Aucune statistique enregistrée.</p>
        ) : (
          <div className="divide-y divide-[rgba(20,23,21,0.08)]">
            {statsEntries.map((st) => (
              <div key={st.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <strong className="text-[#141715]">{st.entityName}</strong> — {st.metricLabel}:{' '}
                  <strong className="tabular-nums">{st.metricValue}</strong>{' '}
                  <span className={st.verified ? 'text-[#0EA652] font-semibold' : 'text-[#F27D16] font-semibold'}>
                    ({st.verified ? 'Vérifiée' : 'Non vérifiée'})
                  </span>
                </div>
                <span className={`font-semibold ${PUB_STATUS_LABELS[st.publicationStatus].color}`}>
                  {PUB_STATUS_LABELS[st.publicationStatus].label}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export function PublicationCenterPanel({
  state,
  lastSimulation,
  busy,
  onAction,
}: {
  state: AdminGovernanceState
  lastSimulation: Record<string, unknown> | null
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [justification, setJustification] = useState('Publication globale validée depuis /administration')
  const publications: PublicationBatchItem[] = state.publications ?? []
  const checklist = Array.isArray(lastSimulation?.checklist)
    ? (lastSimulation?.checklist as Array<{ step: number; label: string; passed: boolean; detail: string }>)
    : []

  return (
    <div className="flex flex-col gap-4">
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="section-kicker">PUBLICATION GLOBALE &amp; INVALIDATION CIBLÉE</span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <Rocket size={18} className="text-[#0EA652]" /> Centre de publication ONZE CI
            </h2>
            <p className="text-xs text-[#5C645E] mt-0.5">
              Cache global actif : <strong className="tabular-nums">v{state.cacheVersion ?? 1}</strong> · Les brouillons restent invisibles du public jusqu&apos;à confirmation explicite.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#6B3300] bg-[#F27D16]/12 border border-[#F27D16]/35 px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
            <Lock size={12} /> Production isolée (nbstkcvovldxjqddvrvn)
          </span>
        </div>

        <div className="p-3 rounded-lg border border-[#F27D16]/35 bg-[#F27D16]/8 text-xs text-[#6B3300] flex items-start gap-2">
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-[#F27D16]" />
          <span>
            Cette action publie immédiatement les éléments prêts dans la couche publique ONZE CI (invalidation ciblée des vues Accueil, Matchs, Clubs, Joueurs, Classement, Statistiques et Médias). Aucune écriture directe sur la base Production Supabase n&apos;est exécutée sans autorisation explicite.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction({ action: 'promote_validated_staging', season: state.season })}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#0EA652]/40 bg-[#0EA652]/8 text-xs font-semibold text-[#003A1F]"
          >
            <Plus size={14} className="text-[#0EA652]" /> Importer les données STAGING validées
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction({ action: 'simulate_publication' })}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[rgba(20,23,21,0.18)] bg-white text-xs font-semibold text-[#141715]"
          >
            <ShieldCheck size={14} className="text-[#0EA652]" /> Simuler la prépublication (10 contrôles)
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmOpen(true)}
            className="btn-green min-h-[40px] text-xs py-2 px-5"
          >
            <Globe size={14} /> Publier sur ONZE CI
          </button>
        </div>

        {confirmOpen && (
          <div className="p-3.5 rounded-lg border border-[#0EA652]/40 bg-[#0EA652]/8 flex flex-col gap-2.5">
            <div className="text-xs font-bold text-[#003A1F]">
              Confirmer la publication globale sur ONZE CI
            </div>
            <input
              type="text"
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white text-xs"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const ok = await onAction({
                    action: 'publish_to_onze_ci',
                    confirmed: true,
                    justification,
                  })
                  if (ok) {
                    setConfirmOpen(false)
                    try {
                      new BroadcastChannel('onze-ci-published-updates').postMessage({
                        type: 'published',
                        at: Date.now(),
                      })
                      window.dispatchEvent(new CustomEvent('onze-ci:published'))
                    } catch {
                      // BroadcastChannel optional
                    }
                  }
                }}
                className="btn-green min-h-[38px] text-xs py-1.5 px-4"
              >
                <CheckCircle2 size={14} /> Confirmer la publication
              </button>
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs font-semibold"
              >
                Annuler
              </button>
            </div>
          </div>
        )}

        {checklist.length > 0 && (
          <div className="border-t border-[rgba(20,23,21,0.08)] pt-3 flex flex-col gap-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">
              Résultat de la prévalidation STAGING → ONZE CI
            </div>
            {checklist.map((item) => (
              <div key={item.step} className="text-xs flex items-start gap-2 py-1">
                <span className={item.passed ? 'text-[#0EA652] font-bold' : 'text-[#F27D16] font-bold'}>
                  {item.step}. {item.passed ? 'OK' : 'ATT.'}
                </span>
                <div>
                  <strong className="text-[#141715]">{item.label}</strong> —{' '}
                  <span className="text-[#5C645E]">{item.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section-card flex flex-col gap-2.5">
        <h3 className="section-title text-base tabular-nums">
          Historique des publications ({publications.length})
        </h3>
        {publications.length === 0 ? (
          <p className="text-xs text-[#5C645E] py-3">Aucune publication effectuée depuis ce poste.</p>
        ) : (
          <div className="divide-y divide-[rgba(20,23,21,0.08)]">
            {publications.map((b) => (
              <div key={b.id} className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs">
                <div>
                  <strong className="text-[#141715]">{b.summary}</strong>
                  <div className="text-[11px] text-[#5C645E] mt-0.5 tabular-nums">
                    {new Date(b.publishedAt).toLocaleString('fr-FR')} · {b.actorEmail ?? b.actorId} · Tags invalidés :{' '}
                    {b.cacheTagsInvalidated.join(', ') || 'aucun'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onAction({
                      action: 'rollback_publication',
                      batchId: b.id,
                      justification: `Retour arrière lot ${b.id}`,
                    })
                  }
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[rgba(20,23,21,0.16)] bg-white text-[11px] font-semibold"
                >
                  <RotateCcw size={12} /> Retour arrière
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

export function SettingsPanel({
  settings,
  busy,
  onAction,
}: {
  settings: AdminSettingsConfig | undefined
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [gsaEnabled, setGsaEnabled] = useState(settings?.gsaCollectorEnabled ?? true)
  const [sofaRef, setSofaRef] = useState(settings?.sofascoreAuthorizationRef ?? '')
  const [ttl, setTtl] = useState(String(settings?.defaultCacheTtlSeconds ?? 300))

  return (
    <section className="section-card flex flex-col gap-4">
      <div>
        <span className="section-kicker">PARAMÈTRES OPÉRATIONNELS &amp; SÉCURITÉ</span>
        <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
          <Settings2 size={18} className="text-[#0EA652]" /> Configuration ONZE CI
        </h2>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9]">
          <div className="font-bold text-[#141715]">live_match.enabled</div>
          <div className="text-[#E53935] font-semibold mt-0.5">false (verrouillé)</div>
          <p className="text-[11px] text-[#5C645E] mt-1">Désactivé honnêtement sans flux temps réel fiable.</p>
        </div>
        <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9]">
          <div className="font-bold text-[#141715]">sofascore.auto_collect</div>
          <div className="text-[#E53935] font-semibold mt-0.5">false (référence manuelle)</div>
          <p className="text-[11px] text-[#5C645E] mt-1">robots.txt HTTP 403 constaté ; zéro contournement.</p>
        </div>
        <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9]">
          <div className="font-bold text-[#141715]">auto_publish.enabled</div>
          <div className="text-[#E53935] font-semibold mt-0.5">false (verrouillé)</div>
          <p className="text-[11px] text-[#5C645E] mt-1">Aucune donnée collectée n&apos;est publiée automatiquement.</p>
        </div>
        <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9]">
          <div className="font-bold text-[#141715]">svg_sanitization</div>
          <div className="text-[#0EA652] font-semibold mt-0.5">Strict (actif)</div>
          <p className="text-[11px] text-[#5C645E] mt-1">Assainissement XML + contrôle magic-bytes systématique.</p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          void onAction({
            action: 'update_settings',
            gsaCollectorEnabled: gsaEnabled,
            sofascoreAuthorizationRef: sofaRef,
            defaultCacheTtlSeconds: Number(ttl),
          })
        }}
        className="flex flex-col gap-3 text-xs border-t border-[rgba(20,23,21,0.08)] pt-3"
      >
        <label className="flex items-center gap-2 font-medium text-[#141715]">
          <input type="checkbox" checked={gsaEnabled} onChange={(e) => setGsaEnabled(e.target.checked)} />
          <span>Activer Global Sports Archive dans le registre (HTML public, robots.txt autorisé)</span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">Référence d&apos;autorisation future SofaScore (optionnel)</span>
            <input type="text" value={sofaRef} onChange={(e) => setSofaRef(e.target.value)} placeholder="Non autorisé actuellement" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold text-[#5C645E]">TTL cache par défaut (secondes)</span>
            <input type="number" min={30} max={3600} value={ttl} onChange={(e) => setTtl(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          </label>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={busy} className="btn-green min-h-[38px] text-xs py-1.5 px-4">
            Enregistrer les paramètres
          </button>
        </div>
      </form>
    </section>
  )
}

export function QuickEditorialForms({
  kind,
  clubs,
  busy,
  onAction,
}: {
  kind: 'club' | 'player' | 'match'
  clubs: CanonicalClubItem[]
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [name, setName] = useState('')
  const [shortName, setShortName] = useState('')
  const [city, setCity] = useState('')
  const [stadium, setStadium] = useState('')
  const [primaryColor, setPrimaryColor] = useState('#0EA652')
  const [secondaryColor, setSecondaryColor] = useState('#141715')
  const [clubSlug, setClubSlug] = useState(clubs[0]?.canonicalSlug ?? 'asec-mimosas')
  const [awaySlug, setAwaySlug] = useState(clubs[1]?.canonicalSlug ?? 'afad-plateau')
  const [positionGroup, setPositionGroup] = useState<'Gardiens' | 'Défenseurs' | 'Milieux' | 'Attaquants'>('Attaquants')
  const [shirtNumber, setShirtNumber] = useState('9')
  const [nationality, setNationality] = useState("Côte d'Ivoire")
  const [matchday, setMatchday] = useState('11')
  const [homeScore, setHomeScore] = useState('')
  const [awayScore, setAwayScore] = useState('')
  const [status, setStatus] = useState('scheduled')
  const [kickoffLabel, setKickoffLabel] = useState('')

  if (kind === 'club') {
    return (
      <section className="section-card mb-4">
        <span className="section-kicker">CRÉATION / ÉDITION RAPIDE</span>
        <h3 className="section-title text-base mt-0.5 mb-3">Nouveau club ou mise à jour couleurs</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const ok = await onAction({
              action: 'upsert_club',
              officialName: name,
              shortName,
              city,
              stadium,
              primaryColor,
              secondaryColor,
              publicationStatus: 'ready_to_publish',
            })
            if (ok) {
              setName('')
              setShortName('')
            }
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
        >
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom officiel du club" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="text" required value={shortName} onChange={(e) => setShortName(e.target.value)} placeholder="Nom court (ex. ASEC)" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="text" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ville" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="text" value={stadium} onChange={(e) => setStadium(e.target.value)} placeholder="Stade" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1"><span>P1</span><input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} /></label>
            <label className="flex items-center gap-1"><span>P2</span><input type="color" value={secondaryColor} onChange={(e) => setSecondaryColor(e.target.value)} /></label>
          </div>
          <button type="submit" disabled={busy} className="btn-green min-h-[38px] text-xs py-1.5 px-4 justify-center">
            <Plus size={14} /> Enregistrer brouillon club
          </button>
        </form>
      </section>
    )
  }

  if (kind === 'player') {
    return (
      <section className="section-card mb-4">
        <span className="section-kicker">GESTION ÉDITORIALE JOUEURS</span>
        <h3 className="section-title text-base mt-0.5 mb-3">Ajouter un joueur (brouillon prêt à publier)</h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const ok = await onAction({
              action: 'upsert_player',
              fullName: name,
              clubSlug,
              positionGroup,
              shirtNumber: shirtNumber ? Number(shirtNumber) : null,
              nationality,
              publicationStatus: 'ready_to_publish',
            })
            if (ok) setName('')
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
        >
          <input type="text" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom complet du joueur" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <select value={clubSlug} onChange={(e) => setClubSlug(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
            {clubs.map((c) => <option key={c.canonicalSlug} value={c.canonicalSlug}>{c.officialName}</option>)}
          </select>
          <select value={positionGroup} onChange={(e) => setPositionGroup(e.target.value as typeof positionGroup)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
            <option value="Gardiens">Gardiens</option>
            <option value="Défenseurs">Défenseurs</option>
            <option value="Milieux">Milieux</option>
            <option value="Attaquants">Attaquants</option>
          </select>
          <input type="number" min={1} max={99} value={shirtNumber} onChange={(e) => setShirtNumber(e.target.value)} placeholder="Numéro" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="text" value={nationality} onChange={(e) => setNationality(e.target.value)} placeholder="Nationalité (si vérifiée)" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <button type="submit" disabled={busy} className="btn-green min-h-[38px] text-xs py-1.5 px-4 justify-center">
            <Plus size={14} /> Enregistrer brouillon joueur
          </button>
        </form>
      </section>
    )
  }

  return (
    <section className="section-card mb-4">
      <span className="section-kicker">GESTION ÉDITORIALE MATCHS</span>
      <h3 className="section-title text-base mt-0.5 mb-3">Ajouter un match ou corriger un score (brouillon)</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          await onAction({
            action: 'upsert_match',
            matchday: Number(matchday),
            homeSlug: clubSlug,
            awaySlug,
            status,
            homeScore: homeScore === '' ? null : Number(homeScore),
            awayScore: awayScore === '' ? null : Number(awayScore),
            kickoffLabel,
            venue: stadium,
            publicationStatus: 'ready_to_publish',
          })
        }}
        className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs"
      >
        <input type="number" min={1} max={50} value={matchday} onChange={(e) => setMatchday(e.target.value)} placeholder="Journée" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
        <select value={clubSlug} onChange={(e) => setClubSlug(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
          {clubs.map((c) => <option key={c.canonicalSlug} value={c.canonicalSlug}>Dom. : {c.officialName}</option>)}
        </select>
        <select value={awaySlug} onChange={(e) => setAwaySlug(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
          {clubs.map((c) => <option key={c.canonicalSlug} value={c.canonicalSlug}>Ext. : {c.officialName}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white">
          <option value="scheduled">Programmé</option>
          <option value="finished">Terminé</option>
          <option value="postponed">Reporté</option>
          <option value="cancelled">Annulé</option>
        </select>
        <div className="flex gap-2">
          <input type="number" min={0} max={30} value={homeScore} onChange={(e) => setHomeScore(e.target.value)} placeholder="Dom." className="w-1/2 min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
          <input type="number" min={0} max={30} value={awayScore} onChange={(e) => setAwayScore(e.target.value)} placeholder="Ext." className="w-1/2 min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
        </div>
        <input type="text" value={kickoffLabel} onChange={(e) => setKickoffLabel(e.target.value)} placeholder="Date / heure (ex. 2026-12-27 16:00)" className="min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
        <input type="text" value={stadium} onChange={(e) => setStadium(e.target.value)} placeholder="Stade (optionnel)" className="sm:col-span-2 min-h-[38px] px-2.5 rounded border border-[rgba(20,23,21,0.16)] bg-white" />
        <button type="submit" disabled={busy || clubSlug === awaySlug} className="btn-green min-h-[38px] text-xs py-1.5 px-4 justify-center">
          <Plus size={14} /> Enregistrer brouillon match
        </button>
      </form>
    </section>
  )
}
