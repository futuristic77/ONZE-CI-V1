import {
  Ban,
  Check,
  ExternalLink,
  History,
  Lock,
  PauseCircle,
  Scale,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AdminMatchItem, MatchArbitrationAction } from '@/lib/admin-types'

interface ArbitrationMatchesPanelProps {
  matches: AdminMatchItem[]
  mode: 'matches' | 'arbitration'
  selectedMatchId: string
  onSelectMatch: (id: string) => void
  onOpenArbitration: (id: string) => void
  busy: boolean
  isReadOnly?: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

export function ArbitrationMatchesPanel({
  matches,
  mode,
  selectedMatchId,
  onSelectMatch,
  onOpenArbitration,
  busy,
  isReadOnly = false,
  onAction,
}: ArbitrationMatchesPanelProps) {
  const [filter, setFilter] = useState<'all' | 'attention' | 'validated'>('all')
  const [selectedSource, setSelectedSource] = useState<string>('10namic')
  const [homeScore, setHomeScore] = useState<string>('0')
  const [awayScore, setAwayScore] = useState<string>('0')
  const [matchStatus, setMatchStatus] = useState<string>('finished')
  const [justification, setJustification] = useState<string>('')

  const visibleMatches = matches.filter((m) => {
    if (filter === 'attention') return m.validationStatus !== 'validated' || m.hasDiscrepancy
    if (filter === 'validated') return m.validationStatus === 'validated'
    return true
  })

  const activeMatch =
    matches.find((m) => m.id === selectedMatchId) ??
    matches.find((m) => m.hasDiscrepancy || m.validationStatus !== 'validated') ??
    matches[0]

  useEffect(() => {
    if (!activeMatch) return
    setSelectedSource(activeMatch.sources[0]?.source ?? '10namic')
    setHomeScore(activeMatch.homeScore !== null ? String(activeMatch.homeScore) : '')
    setAwayScore(activeMatch.awayScore !== null ? String(activeMatch.awayScore) : '')
    // Never silently convert `unknown` to `finished`
    setMatchStatus(activeMatch.status)
  }, [activeMatch?.id])

  const controlsDisabled = busy || Boolean(activeMatch?.phase317Protected) || isReadOnly

  async function submitArbitration(arbitrationAction: MatchArbitrationAction) {
    if (!activeMatch) return
    const parsedHome = homeScore.trim() === '' ? null : Number(homeScore)
    const parsedAway = awayScore.trim() === '' ? null : Number(awayScore)
    const expectedVersion = activeMatch.versionHistory[activeMatch.versionHistory.length - 1]?.version ?? 0
    const ok = await onAction({
      action: 'arbitrate_match',
      matchId: activeMatch.id,
      arbitrationAction,
      selectedSource,
      homeScore: parsedHome,
      awayScore: parsedAway,
      matchStatus,
      justification: justification.trim(),
      expectedVersion,
    })
    if (ok) {
      setJustification('')
    }
  }

  if (mode === 'matches') {
    return (
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">COMPÉTITION · SAISON 2026-2027</span>
            <h2 className="section-title text-lg mt-0.5">Matchs et résultats supervisés</h2>
          </div>
          <div className="segmented-tabs" role="group" aria-label="Filtrer les matchs">
            {(
              [
                ['all', 'Tous'],
                ['attention', 'Divergents / en attente'],
                ['validated', 'Validés'],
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
              {visibleMatches.map((m) => (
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
                    <div className="font-semibold text-[#141715]">{m.status}</div>
                    <div
                      className={`text-[11px] font-bold uppercase ${
                        m.validationStatus === 'validated'
                          ? 'text-[#0EA652]'
                          : m.validationStatus === 'divergent' || m.validationStatus === 'rejected'
                            ? 'text-[#E53935]'
                            : 'text-[#F27D16]'
                      }`}
                    >
                      {m.validationStatus}
                    </div>
                  </td>
                  <td className="py-3 px-3 tabular-nums">
                    {m.sources.map((s) => (
                      <div key={s.source} className="text-[11px] text-[#5C645E]">
                        <strong className="text-[#141715]">{s.source}</strong> :{' '}
                        {s.homeScore !== null && s.awayScore !== null ? `${s.homeScore}–${s.awayScore}` : '—'} ({s.status})
                        {s.observationStatus === 'rejected' ? ' [rejetée]' : ''}
                      </div>
                    ))}
                  </td>
                  <td className="py-3 px-3">
                    {m.phase317Protected ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#003A1F]">
                        <Lock size={12} /> Invariant Phase 3.17
                      </span>
                    ) : m.verificationRequested ? (
                      <span className="text-[11px] font-semibold text-[#9A4A00]">Vérification demandée</span>
                    ) : m.hasDiscrepancy ? (
                      <span className="text-[11px] font-semibold text-[#F27D16]">Arbitrage requis</span>
                    ) : (
                      <span className="text-[11px] text-[#5C645E]">Conforme</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenArbitration(m.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.14)] text-xs font-semibold text-[#141715] hover:bg-[#F5F7F6]"
                    >
                      <Scale size={12} />
                      <span>Inspecter</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    )
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Match Selector List */}
      <section className="section-card lg:col-span-4">
        <span className="section-kicker">CENTRE D&apos;ARBITRAGE</span>
        <h2 className="section-title text-base mt-0.5 mb-3">Rencontres & conflits</h2>
        <div className="flex flex-col divide-y divide-[rgba(20,23,21,0.08)]">
          {matches.map((m) => {
            const selected = activeMatch?.id === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatch(m.id)}
                className={`text-left py-3 px-2.5 rounded-lg transition-colors ${
                  selected ? 'bg-[#0EA652]/10' : 'hover:bg-[#F5F7F6]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase text-[#5C645E] tabular-nums">J{m.matchday}</span>
                  <span
                    className={`text-[11px] font-bold uppercase ${
                      m.validationStatus === 'validated'
                        ? 'text-[#0EA652]'
                        : m.validationStatus === 'divergent' || m.validationStatus === 'rejected'
                          ? 'text-[#E53935]'
                          : 'text-[#F27D16]'
                    }`}
                  >
                    {m.validationStatus}
                  </span>
                </div>
                <div className="font-semibold text-sm text-[#141715] mt-0.5">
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
        </div>
      </section>

      {/* Active Match Arbitration Workspace */}
      {activeMatch && (
        <section className="section-card lg:col-span-8 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[rgba(20,23,21,0.08)]">
            <div>
              <span className="section-kicker tabular-nums">
                JOURNÉE {activeMatch.matchday} · {activeMatch.season} · {activeMatch.dedupeKey}
              </span>
              <h2 className="section-title text-xl mt-0.5">
                {activeMatch.homeName} – {activeMatch.awayName}
              </h2>
              <p className="text-xs text-[#5C645E] mt-1 tabular-nums">
                {activeMatch.kickoffLabel} · {activeMatch.venue}
              </p>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-2xl font-extrabold font-display text-[#141715]">
                {activeMatch.homeScore !== null && activeMatch.awayScore !== null
                  ? `${activeMatch.homeScore} – ${activeMatch.awayScore}`
                  : '—'}
              </div>
              <div className="text-xs font-bold uppercase text-[#5C645E]">
                {activeMatch.status} · {activeMatch.validationStatus}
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

          {activeMatch.verificationRequested && (
            <div className="p-3.5 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 flex items-start gap-2.5 text-xs text-[#6B3300]">
              <PauseCircle size={16} className="shrink-0 mt-0.5 text-[#F27D16]" />
              <div>
                <strong>Vérification humaine demandée :</strong>{' '}
                {activeMatch.verificationNote ?? 'Recoupement supplémentaire requis avant publication.'}
              </div>
            </div>
          )}

          {activeMatch.discrepancySummary && (
            <div className="p-3.5 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 flex items-start gap-2.5 text-xs text-[#6B3300]">
              <ShieldAlert size={16} className="shrink-0 mt-0.5 text-[#F27D16]" />
              <div>
                <strong>Divergence constatée :</strong> {activeMatch.discrepancySummary}
              </div>
            </div>
          )}

          {/* Sources & Snapshots Comparison */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2">
              Scores par source, snapshots & preuves
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeMatch.sources.map((src) => (
                <div
                  key={src.source}
                  className={`p-3 rounded-lg border flex flex-col gap-1.5 ${
                    src.observationStatus === 'rejected'
                      ? 'border-[#E53935]/35 bg-red-50/50'
                      : src.observationStatus === 'accepted'
                        ? 'border-[#0EA652]/35 bg-[#0EA652]/5'
                        : 'border-[rgba(20,23,21,0.1)] bg-[#F8FAF9]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <strong className="text-sm uppercase text-[#141715]">{src.source}</strong>
                      {src.observationStatus && src.observationStatus !== 'active' && (
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                            src.observationStatus === 'accepted'
                              ? 'bg-[#0EA652]/15 text-[#003A1F]'
                              : 'bg-[#E53935]/15 text-[#E53935]'
                          }`}
                        >
                          {src.observationStatus === 'accepted' ? 'Retenue' : 'Rejetée'}
                        </span>
                      )}
                    </div>
                    <span className="text-base font-bold tabular-nums text-[#141715]">
                      {src.homeScore !== null && src.awayScore !== null ? `${src.homeScore} – ${src.awayScore}` : '—'}
                    </span>
                  </div>
                  <div className="text-xs text-[#5C645E] tabular-nums">
                    Statut : <strong className="text-[#141715]">{src.status}</strong> · Snapshot :{' '}
                    <code>{src.snapshotHash}</code>
                  </div>
                  <div className="text-xs text-[#5C645E]">
                    Libellés bruts : {src.rawLabels.home} vs {src.rawLabels.away}
                  </div>
                  {src.venue && <div className="text-xs text-[#5C645E]">Stade source : {src.venue}</div>}
                  {src.rejectionReason && (
                    <div className="text-xs text-[#E53935]">Motif rejet : {src.rejectionReason}</div>
                  )}
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0EA652] hover:underline mt-0.5"
                  >
                    <span>Preuve source</span>
                    <ExternalLink size={11} />
                  </a>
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
                Validation auto classement et conversion auto « unknown → finished » interdites
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Source ciblée</span>
                <select
                  disabled={controlsDisabled}
                  value={selectedSource}
                  onChange={(e) => setSelectedSource(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
                >
                  {activeMatch.sources.map((s) => (
                    <option key={s.source} value={s.source}>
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
                  max={99}
                  step={1}
                  disabled={controlsDisabled}
                  value={homeScore}
                  onChange={(e) => setHomeScore(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Score extérieur</span>
                <input
                  type="number"
                  min={0}
                  max={99}
                  step={1}
                  disabled={controlsDisabled}
                  value={awayScore}
                  onChange={(e) => setAwayScore(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs tabular-nums"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#5C645E]">Statut officiel</span>
                <select
                  disabled={controlsDisabled}
                  value={matchStatus}
                  onChange={(e) => setMatchStatus(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
                >
                  <option value="unknown" disabled>
                    unknown (non confirmé — choisir un statut officiel)
                  </option>
                  <option value="finished">finished (terminé)</option>
                  <option value="scheduled">scheduled (programmé)</option>
                  <option value="postponed">postponed (reporté)</option>
                  <option value="suspended">suspended (suspendu)</option>
                  <option value="cancelled">cancelled (annulé)</option>
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs">
              <span className="font-semibold text-[#5C645E]">
                Justification éditoriale obligatoire (≥ 8 caractères)
              </span>
              <textarea
                rows={2}
                disabled={controlsDisabled}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Ex. Feuille de match officielle ou recoupement de deux sources fiables…"
                className="w-full px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs"
              />
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={controlsDisabled || justification.trim().length < 8}
                onClick={() => submitArbitration('accept_source')}
                className="btn-green text-xs py-2 px-3.5 disabled:opacity-45"
              >
                <Check size={14} />
                <span>Accepter la source ({selectedSource})</span>
              </button>
              <button
                type="button"
                disabled={controlsDisabled || justification.trim().length < 8}
                onClick={() => submitArbitration('reject_source')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(229,57,53,0.35)] text-xs font-semibold text-[#E53935] bg-white hover:bg-red-50 disabled:opacity-45"
              >
                <Ban size={14} />
                <span>Rejeter la source ({selectedSource})</span>
              </button>
              <button
                type="button"
                disabled={controlsDisabled || justification.trim().length < 8}
                onClick={() => submitArbitration('correct_score')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#0EA652] text-xs font-semibold text-[#003A1F] bg-white hover:bg-[#0EA652]/10 disabled:opacity-45"
              >
                <Scale size={14} />
                <span>Corriger ({homeScore || '—'}–{awayScore || '—'})</span>
              </button>
              <button
                type="button"
                disabled={controlsDisabled || justification.trim().length < 8}
                onClick={() => submitArbitration('keep_pending')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#F27D16]/45 text-xs font-semibold text-[#9A4A00] bg-white hover:bg-orange-50 disabled:opacity-45"
              >
                <PauseCircle size={14} />
                <span>Demander vérification</span>
              </button>
              <button
                type="button"
                disabled={controlsDisabled || justification.trim().length < 8}
                onClick={() => submitArbitration('reject_proposal')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(229,57,53,0.35)] text-xs font-semibold text-[#E53935] bg-white hover:bg-red-50 disabled:opacity-45"
              >
                <XCircle size={14} />
                <span>Rejeter le match</span>
              </button>
            </div>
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
                        v{v.version} · {v.homeScore ?? '—'}–{v.awayScore ?? '—'} ({v.status})
                      </span>
                      <span className="uppercase text-[11px] text-[#5C645E]">{v.validationStatus}</span>
                    </div>
                    <div className="text-[11px] text-[#5C645E] mt-0.5 tabular-nums">
                      {v.actor} · {v.updatedAt}
                    </div>
                    <div className="text-xs text-[#141715] mt-1">{v.note}</div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C645E] mb-2 flex items-center gap-1.5">
                <Scale size={13} /> Décisions antérieures ({activeMatch.priorDecisions.length})
              </h3>
              <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
                {activeMatch.priorDecisions.map((d) => (
                  <div key={d.decisionId} className="p-2.5 text-xs">
                    <div className="flex items-center justify-between font-semibold text-[#141715] tabular-nums">
                      <code>{d.decisionId}</code>
                      <span>
                        {d.retainedScore} ({d.retainedStatus})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#5C645E] mt-0.5 tabular-nums">
                      {d.decidedBy} · {d.decidedAt}
                    </div>
                    <p className="text-xs text-[#141715] mt-1">{d.justification}</p>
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
