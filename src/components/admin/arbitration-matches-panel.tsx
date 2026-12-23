import {
  Check,
  ExternalLink,
  History,
  Lock,
  PauseCircle,
  Scale,
  Search,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { AdminMatchItem, MatchArbitrationAction, MatchValidationState } from '@/lib/admin-types'

interface ArbitrationMatchesPanelProps {
  matches: AdminMatchItem[]
  mode: 'matches' | 'arbitration'
  selectedMatchId: string
  onSelectMatch: (id: string) => void
  onOpenArbitration: (id: string) => void
  busy: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

function formatFrenchDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso
  return dt.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

function formatMatchStatus(status: string): string {
  switch (status) {
    case 'finished':
      return 'Terminé'
    case 'scheduled':
      return 'Programmé'
    case 'postponed':
      return 'Reporté'
    case 'suspended':
      return 'Suspendu'
    case 'cancelled':
      return 'Annulé'
    case 'unknown':
      return 'Statut incertain'
    default:
      return status
  }
}

function formatValidationStatus(state: MatchValidationState): { label: string; color: string } {
  switch (state) {
    case 'validated':
      return { label: '· Validé', color: 'text-[#0EA652]' }
    case 'divergent':
      return { label: '· Divergent', color: 'text-[#E53935]' }
    case 'rejected':
      return { label: '· Rejeté', color: 'text-[#E53935]' }
    case 'pending':
      return { label: '· En attente', color: 'text-[#F27D16]' }
  }
}

const ARBITRATION_ACTION_LABELS: Record<MatchArbitrationAction, string> = {
  accept_source: 'Accepter la source retenue',
  correct_score: 'Corriger et valider manuellement',
  keep_pending: 'Maintenir en attente',
  reject_proposal: 'Rejeter la proposition',
}

export function ArbitrationMatchesPanel({
  matches,
  mode,
  selectedMatchId,
  onSelectMatch,
  onOpenArbitration,
  busy,
  onAction,
}: ArbitrationMatchesPanelProps) {
  const [filter, setFilter] = useState<'all' | 'attention' | 'validated' | 'protected'>('all')
  const [search, setSearch] = useState('')
  const [selectedSource, setSelectedSource] = useState<string>('10namic')
  const [homeScore, setHomeScore] = useState<string>('0')
  const [awayScore, setAwayScore] = useState<string>('0')
  const [matchStatus, setMatchStatus] = useState<string>('finished')
  const [justification, setJustification] = useState<string>('')
  const [pendingArbitration, setPendingArbitration] = useState<MatchArbitrationAction | null>(null)

  const visibleMatches = useMemo(() => {
    const q = search.trim().toLowerCase()
    return matches.filter((m) => {
      if (filter === 'attention' && m.validationStatus === 'validated' && !m.hasDiscrepancy) return false
      if (filter === 'validated' && m.validationStatus !== 'validated') return false
      if (filter === 'protected' && !m.phase317Protected) return false
      if (!q) return true
      return (
        m.homeName.toLowerCase().includes(q) ||
        m.awayName.toLowerCase().includes(q) ||
        m.dedupeKey.toLowerCase().includes(q) ||
        m.venue.toLowerCase().includes(q) ||
        `j${m.matchday}`.includes(q)
      )
    })
  }, [matches, filter, search])

  const activeMatch =
    matches.find((m) => m.id === selectedMatchId || m.dedupeKey === selectedMatchId) ??
    visibleMatches.find((m) => m.hasDiscrepancy || m.validationStatus !== 'validated') ??
    visibleMatches[0] ??
    matches[0]

  useEffect(() => {
    if (!activeMatch) return
    setSelectedSource(activeMatch.sources[0]?.source ?? '10namic')
    setHomeScore(String(activeMatch.homeScore ?? 0))
    setAwayScore(String(activeMatch.awayScore ?? 0))
    setMatchStatus(activeMatch.status === 'unknown' ? 'finished' : activeMatch.status)
    setJustification('')
    setPendingArbitration(null)
  }, [activeMatch?.id, activeMatch?.homeScore, activeMatch?.awayScore, activeMatch?.status])

  async function confirmAndSubmitArbitration() {
    if (!activeMatch || !pendingArbitration) return
    const ok = await onAction({
      action: 'arbitrate_match',
      matchId: activeMatch.id,
      arbitrationAction: pendingArbitration,
      selectedSource,
      homeScore: Number(homeScore),
      awayScore: Number(awayScore),
      matchStatus,
      justification: justification.trim(),
    })
    if (ok) {
      setJustification('')
      setPendingArbitration(null)
    }
  }

  if (mode === 'matches') {
    return (
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">COMPÉTITION · SAISON 2026-2027</span>
            <h2 className="section-title text-lg mt-0.5 tabular-nums">
              Matchs et résultats supervisés ({visibleMatches.length})
            </h2>
          </div>
          <div className="segmented-tabs flex-wrap" role="group" aria-label="Filtrer les matchs">
            {(
              [
                ['all', 'Tous'],
                ['attention', 'À arbitrer'],
                ['validated', 'Validés'],
                ['protected', 'Protégés'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={`segmented-tab${filter === k ? ' is-active' : ''}`}
                onClick={() => setFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <label className="relative block">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5C645E]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une affiche, journée (ex. J8), stade ou clé de rencontre…"
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9] text-[#141715]"
          />
        </label>

        <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
                <th className="py-2.5 px-3">Journée</th>
                <th className="py-2.5 px-3">Affiche</th>
                <th className="py-2.5 px-3">Score retenu</th>
                <th className="py-2.5 px-3">Statut</th>
                <th className="py-2.5 px-3">Sources observées</th>
                <th className="py-2.5 px-3">Gouvernance</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white">
              {visibleMatches.map((m) => {
                const valBadge = formatValidationStatus(m.validationStatus)
                return (
                  <tr key={m.id} className="hover:bg-[#F8FAF9]/80">
                    <td className="py-3 px-3 font-bold tabular-nums">J{m.matchday}</td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#141715]">
                        {m.homeName} – {m.awayName}
                      </div>
                      <div className="text-[11px] text-[#5C645E] tabular-nums">{m.kickoffLabel}</div>
                    </td>
                    <td className="py-3 px-3 font-bold text-sm tabular-nums">
                      {m.homeScore !== null && m.awayScore !== null ? `${m.homeScore}–${m.awayScore}` : '—'}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#141715]">{formatMatchStatus(m.status)}</div>
                      <div className={`text-[11px] font-bold ${valBadge.color}`}>{valBadge.label}</div>
                    </td>
                    <td className="py-3 px-3 tabular-nums">
                      {m.sources.map((s) => (
                        <div key={s.source} className="text-[11px] text-[#5C645E]">
                          <strong className="text-[#141715]">{s.source}</strong> :{' '}
                          {s.homeScore !== null && s.awayScore !== null ? `${s.homeScore}–${s.awayScore}` : '—'} (
                          {formatMatchStatus(s.status)})
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-3">
                      {m.phase317Protected ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#003A1F]">
                          <Lock size={12} /> Invariant Phase 3.17
                        </span>
                      ) : m.hasDiscrepancy ? (
                        <span className="text-[11px] font-semibold text-[#F27D16]">Arbitrage requis</span>
                      ) : m.priorDecisions.length > 0 ? (
                        <span className="text-[11px] font-semibold text-[#0EA652]">Arbitré ({m.priorDecisions.length})</span>
                      ) : (
                        <span className="text-[11px] text-[#5C645E]">En attente</span>
                      )}
                      {typeof m.publishEligible === 'boolean' && (
                        <div className="text-[11px] mt-0.5">
                          {m.publishEligible ? (
                            <span className="text-[#0EA652] font-semibold">Éligible (simulation)</span>
                          ) : (
                            <span className="text-[#E53935]">
                              Bloqué{m.blockingReasons?.length ? ` · ${m.blockingReasons[0]}` : ''}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenArbitration(m.id)}
                        className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.14)] text-xs font-semibold text-[#141715] hover:bg-[#F5F7F6]"
                      >
                        <Scale size={12} />
                        <span>Inspecter</span>
                      </button>
                    </td>
                  </tr>
                )
              })}
              {visibleMatches.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-[#5C645E]">
                    Aucune rencontre ne correspond au filtre ou à la recherche « {search} ».
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    )
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Match Selector List with Search & Filter */}
      <section className="section-card lg:col-span-4 flex flex-col gap-3">
        <div>
          <span className="section-kicker">CENTRE D&apos;ARBITRAGE</span>
          <h2 className="section-title text-base mt-0.5 tabular-nums">
            Rencontres & conflits ({visibleMatches.length})
          </h2>
        </div>

        <label className="relative block">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5C645E]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrer (club, J8, stade)…"
            className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
          />
        </label>

        <div className="grid grid-cols-2 gap-1.5 text-[11px]" role="group" aria-label="Filtrer la liste d'arbitrage">
          {(
            [
              ['all', 'Tous'],
              ['attention', 'À arbitrer'],
              ['validated', 'Validés'],
              ['protected', 'Protégés'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`min-h-[34px] px-2 py-1 rounded-lg border font-semibold transition-colors ${
                filter === k
                  ? 'bg-[#0EA652] text-white border-[#0EA652]'
                  : 'bg-white text-[#141715] border-[rgba(20,23,21,0.12)] hover:bg-[#F5F7F6]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="max-h-[540px] overflow-y-auto flex flex-col divide-y divide-[rgba(20,23,21,0.08)] pr-1">
          {visibleMatches.map((m) => {
            const selected = activeMatch?.id === m.id
            const valBadge = formatValidationStatus(m.validationStatus)
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`min-h-[56px] text-left py-2.5 px-2.5 rounded-lg transition-colors ${
                  selected ? 'bg-[#0EA652]/10' : 'hover:bg-[#F5F7F6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-[#5C645E] tabular-nums">J{m.matchday}</span>
                  <span className={`text-[11px] font-bold ${valBadge.color}`}>{valBadge.label}</span>
                </div>
                <div className="font-semibold text-sm text-[#141715] mt-0.5 break-words">
                  {m.homeName} – {m.awayName}
                </div>
                <div className="flex items-center justify-between text-xs text-[#5C645E] mt-1 tabular-nums">
                  <span>
                    Score :{' '}
                    <strong className="text-[#141715]">
                      {m.homeScore !== null && m.awayScore !== null ? `${m.homeScore}–${m.awayScore}` : '—'}
                    </strong>
                  </span>
                  {m.phase317Protected && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#003A1F]">
                      <Lock size={11} /> Protégé
                    </span>
                  )}
                </div>
              </button>
            )
          })}
          {visibleMatches.length === 0 && (
            <p className="py-6 text-center text-xs text-[#5C645E]">
              Aucun match ne correspond à ce filtre.
            </p>
          )}
        </div>
      </section>

      {/* Active Match Arbitration Workspace */}
      {activeMatch && (
        <section className="section-card lg:col-span-8 flex flex-col gap-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[rgba(20,23,21,0.08)]">
            <div className="min-w-0">
              <span className="section-kicker tabular-nums break-all block">
                JOURNÉE {activeMatch.matchday} · {activeMatch.season} · {activeMatch.dedupeKey}
              </span>
              <h2 className="section-title text-xl mt-0.5 break-words">
                {activeMatch.homeName} – {activeMatch.awayName}
              </h2>
              <p className="text-xs text-[#5C645E] mt-1 tabular-nums break-words">
                {activeMatch.kickoffLabel} · {activeMatch.venue}
              </p>
            </div>
            <div className="text-left sm:text-right tabular-nums shrink-0">
              <div className="text-2xl font-extrabold font-display text-[#141715]">
                {activeMatch.homeScore !== null && activeMatch.awayScore !== null
                  ? `${activeMatch.homeScore} – ${activeMatch.awayScore}`
                  : '—'}
              </div>
              <div className="text-xs font-bold text-[#5C645E]">
                {formatMatchStatus(activeMatch.status)} {formatValidationStatus(activeMatch.validationStatus).label}
              </div>
            </div>
          </div>

          {activeMatch.phase317Protected && (
            <div className="p-3.5 rounded-lg border border-[#0EA652]/35 bg-[#0EA652]/8 flex items-start gap-2.5 text-xs text-[#003A1F]">
              <Lock size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>Décision protégée (Phase 3.17) :</strong> {activeMatch.protectionNotice}
              </div>
            </div>
          )}

          {activeMatch.discrepancySummary && (
            <div className="p-3.5 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 flex items-start gap-2.5 text-xs text-[#6B3300]">
              <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#F27D16]" />
              <div className="flex flex-col gap-1">
                <div>
                  <strong>Divergence constatée :</strong> {activeMatch.discrepancySummary}
                </div>
                {activeMatch.authorityRecommendation && (
                  <div className="text-[11px] text-[#141715]">
                    <strong>Politique d&apos;autorité :</strong> {activeMatch.authorityRecommendation.noteFr}
                  </div>
                )}
              </div>
            </div>
          )}

          {typeof activeMatch.publishEligible === 'boolean' && (
            <div
              className={`p-3 rounded-lg border text-xs flex flex-col gap-1 ${
                activeMatch.publishEligible
                  ? 'border-[#0EA652]/30 bg-[#0EA652]/6 text-[#003A1F]'
                  : 'border-[rgba(20,23,21,0.12)] bg-[#F8FAF9] text-[#141715]'
              }`}
            >
              <div className="font-bold">
                Prévalidation publication (Simulation) :{' '}
                <span className={activeMatch.publishEligible ? 'text-[#0EA652]' : 'text-[#E53935]'}>
                  {activeMatch.publishEligible ? 'Éligible' : 'Bloquée'}
                </span>
              </div>
              {!activeMatch.publishEligible && activeMatch.blockingReasons && activeMatch.blockingReasons.length > 0 && (
                <div className="text-[11px] text-[#5C645E]">
                  Motifs de blocage : {activeMatch.blockingReasons.join(' · ')}
                </div>
              )}
            </div>
          )}

          {/* Sources & Snapshots Comparison */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">
                Scores par source, snapshots &amp; preuves
              </h3>
              <span className="text-[11px] text-[#5C645E]">
                Hiérarchie : Arbitrage humain (1.00) &gt; Site club (0.95) &gt; 10NAMIC (0.90) &gt; AFAD/ASEC (0.80)
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeMatch.sources.map((src) => (
                <div
                  key={`${src.source}-${src.snapshotHash}`}
                  className="p-3 rounded-lg border border-[rgba(20,23,21,0.1)] bg-[#F8FAF9] flex flex-col gap-1.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm uppercase text-[#141715]">{src.source}</strong>
                    <span className="text-base font-bold tabular-nums text-[#141715]">
                      {src.homeScore !== null && src.awayScore !== null ? `${src.homeScore} – ${src.awayScore}` : '—'}
                    </span>
                  </div>
                  <div className="text-xs text-[#5C645E] tabular-nums break-all">
                    Statut : <strong className="text-[#141715]">{formatMatchStatus(src.status)}</strong> · Snapshot :{' '}
                    <code>{src.snapshotHash}</code>
                  </div>
                  <div className="text-xs text-[#5C645E] break-words">
                    Libellés bruts : {src.rawLabels.home} vs {src.rawLabels.away}
                  </div>
                  {src.venue && <div className="text-xs text-[#5C645E]">Stade source : {src.venue}</div>}
                  {(() => {
                    try {
                      const parsed = new URL(src.url)
                      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
                      return (
                        <a
                          href={parsed.toString()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0EA652] hover:underline mt-0.5"
                        >
                          <span>Preuve source</span>
                          <ExternalLink size={11} />
                        </a>
                      )
                    } catch {
                      return null
                    }
                  })()}
                </div>
              ))}
            </div>
          </div>

          {/* Human Arbitration Form */}
          <div className="p-4 rounded-lg border border-[rgba(20,23,21,0.12)] bg-[#F8FAF9] flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#141715]">
                Décision d&apos;arbitrage humain
              </h3>
              <span className="text-[11px] text-[#5C645E]">
                Validation automatique depuis le classement interdite
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Source à retenir</span>
                <select
                  disabled={activeMatch.phase317Protected}
                  value={selectedSource}
                  onChange={(e) => setSelectedSource(e.target.value)}
                  className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
                >
                  {activeMatch.sources.map((s) => (
                    <option key={`${s.source}-${s.snapshotHash}`} value={s.source}>
                      {s.source} ({s.homeScore ?? '?'}–{s.awayScore ?? '?'})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Score domicile</span>
                <input
                  type="number"
                  min={0}
                  disabled={activeMatch.phase317Protected}
                  value={homeScore}
                  onChange={(e) => setHomeScore(e.target.value)}
                  className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Score extérieur</span>
                <input
                  type="number"
                  min={0}
                  disabled={activeMatch.phase317Protected}
                  value={awayScore}
                  onChange={(e) => setAwayScore(e.target.value)}
                  className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Statut officiel</span>
                <select
                  disabled={activeMatch.phase317Protected}
                  value={matchStatus}
                  onChange={(e) => setMatchStatus(e.target.value)}
                  className="min-h-[40px] px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
                >
                  <option value="finished">Terminé (finished)</option>
                  <option value="scheduled">Programmé (scheduled)</option>
                  <option value="postponed">Reporté (postponed)</option>
                  <option value="suspended">Suspendu (suspended)</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs">
              <span className="font-semibold text-[#5C645E]">Justification éditoriale obligatoire (≥ 8 caractères)</span>
              <textarea
                rows={2}
                disabled={activeMatch.phase317Protected}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Ex. Feuille de match officielle ou recoupement de deux sources fiables…"
                className="w-full px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || activeMatch.phase317Protected || justification.trim().length < 8}
                onClick={() => setPendingArbitration('accept_source')}
                className="btn-green min-h-[40px] text-xs py-2 px-3.5 disabled:opacity-45"
              >
                <Check size={14} />
                <span>Accepter la source ({selectedSource})</span>
              </button>
              <button
                type="button"
                disabled={busy || activeMatch.phase317Protected || justification.trim().length < 8}
                onClick={() => setPendingArbitration('correct_score')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0EA652] text-xs font-semibold text-[#003A1F] bg-white hover:bg-[#0EA652]/10 disabled:opacity-45"
              >
                <Scale size={14} />
                <span>Corriger ({homeScore}–{awayScore})</span>
              </button>
              <button
                type="button"
                disabled={busy || activeMatch.phase317Protected || justification.trim().length < 8}
                onClick={() => setPendingArbitration('keep_pending')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F27D16]/45 text-xs font-semibold text-[#9A4A00] bg-white hover:bg-orange-50 disabled:opacity-45"
              >
                <PauseCircle size={14} />
                <span>Maintenir en attente</span>
              </button>
              <button
                type="button"
                disabled={busy || activeMatch.phase317Protected || justification.trim().length < 8}
                onClick={() => setPendingArbitration('reject_proposal')}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(229,57,53,0.35)] text-xs font-semibold text-[#E53935] bg-white hover:bg-red-50 disabled:opacity-45"
              >
                <XCircle size={14} />
                <span>Refuser</span>
              </button>
            </div>

            {pendingArbitration && !activeMatch.phase317Protected && (
              <div className="p-3 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/[0.07] flex flex-col gap-2 text-xs">
                <div className="font-bold text-[#6B3300]">
                  Confirmer l&apos;arbitrage : {ARBITRATION_ACTION_LABELS[pendingArbitration]}
                </div>
                <div className="text-[#141715]">
                  Rencontre : <strong>{activeMatch.homeName} – {activeMatch.awayName}</strong> ·{' '}
                  {pendingArbitration === 'correct_score'
                    ? `Score retenu : ${homeScore}–${awayScore} (${formatMatchStatus(matchStatus)})`
                    : pendingArbitration === 'accept_source'
                      ? `Source retenue : ${selectedSource}`
                      : 'Aucune validation automatique du score'}
                </div>
                <div className="text-[#5C645E] break-words">Justification : « {justification.trim()} »</div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={confirmAndSubmitArbitration}
                    className="btn-green min-h-[38px] text-xs py-1.5 px-3.5"
                  >
                    Confirmer l&apos;arbitrage
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingArbitration(null)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs font-semibold"
                  >
                    Annuler
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Version History & Prior Decisions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2 flex items-center gap-1.5">
                <History size={13} /> Historique des versions ({activeMatch.versionHistory.length})
              </h3>
              <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
                {activeMatch.versionHistory.map((v) => (
                  <div key={v.version} className="p-2.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-[#141715] tabular-nums">
                      <span>
                        v{v.version} · {v.homeScore ?? '—'}–{v.awayScore ?? '—'} ({formatMatchStatus(v.status)})
                      </span>
                      <span className={`text-[11px] font-bold ${formatValidationStatus(v.validationStatus).color}`}>
                        {formatValidationStatus(v.validationStatus).label}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5C645E] mt-0.5 tabular-nums break-words">
                      {v.actor} · {formatFrenchDate(v.updatedAt)}
                    </div>
                    <div className="text-xs text-[#141715] mt-1 break-words">{v.note}</div>
                  </div>
                ))}
                {activeMatch.versionHistory.length === 0 && (
                  <div className="p-3 text-xs text-[#5C645E]">
                    Aucune révision éditoriale enregistrée pour le moment.
                  </div>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2 flex items-center gap-1.5">
                <Scale size={13} /> Décisions antérieures ({activeMatch.priorDecisions.length})
              </h3>
              <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
                {activeMatch.priorDecisions.map((d) => (
                  <div key={d.decisionId} className="p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold text-[#141715] tabular-nums">
                      <code className="break-all">{d.decisionId}</code>
                      <span className="shrink-0">
                        {d.retainedScore} ({formatMatchStatus(d.retainedStatus)})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5C645E] mt-0.5 tabular-nums break-words">
                      {d.decidedBy} · {formatFrenchDate(d.decidedAt)}
                    </div>
                    <p className="text-xs text-[#141715] mt-1 break-words">{d.justification}</p>
                  </div>
                ))}
                {activeMatch.priorDecisions.length === 0 && (
                  <div className="p-3 text-xs text-[#5C645E]">
                    Aucune décision humaine antérieure enregistrée sur ce match.
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
