import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  FileCode2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import {
  ANOMALY_CATEGORIES,
  type AdminAuditEntry,
  type AdminGovernanceState,
  type AdminPlayerGovernanceItem,
  type AdminSourceHealthItem,
  type AnomalyCategory,
  type AnomalyProposalItem,
  type GovernanceStorageInfo,
} from '@/lib/admin-types'
import {
  GOALKEEPER_ATTRIBUTE_DEFINITIONS,
  OUTFIELD_ATTRIBUTE_DEFINITIONS,
  normalizePositionToGroup,
} from '@/lib/player-rating'

const ANOMALY_LABELS: Record<AnomalyCategory, string> = {
  unknown_club: 'Club inconnu',
  unknown_player: 'Joueur inconnu',
  probable_alias: 'Alias probable',
  potential_duplicate: 'Doublon potentiel',
  divergent_score: 'Score divergent',
  inconsistent_standing: 'Classement incohérent',
  unreliable_match_status: 'Rencontre sans statut fiable',
  stale_season_data: 'Donnée ancienne saison',
  source_inaccessible: 'Source inaccessible',
}

interface OverviewPanelProps {
  state: AdminGovernanceState
  onNavigate: (tab: 'clubs' | 'players' | 'matches' | 'arbitration' | 'sources' | 'audit') => void
  onOpenMatchArbitration: (matchId: string) => void
}

export function OverviewPanel({ state, onNavigate, onOpenMatchArbitration }: OverviewPanelProps) {
  const j2 = state.matches.find((m) => m.dedupeKey.includes(':j2:'))
  const j5 = state.matches.find((m) => m.dedupeKey.includes(':j5:'))
  const urgentAnomalies = state.anomalies.filter((a) => a.proposalStatus === 'pending_review')
  const pendingAliases = state.aliases.filter((a) => a.validationStatus === 'proposed')

  return (
    <div className="flex flex-col gap-5">
      {/* Operational KPIs — flat structured metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('clubs')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Alias à valider</div>
          <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
            {state.summary.proposedAliasesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
            {state.summary.approvedAliasesCount} alias actifs · {state.summary.canonicalClubsCount} clubs
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('arbitration')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Matchs à arbitrer</div>
          <div className="text-2xl font-extrabold font-display text-[#F27D16] mt-1 tabular-nums">
            {state.summary.pendingOrDivergentMatchesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1">Divergences & statuts en attente</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sources')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Anomalies ouvertes</div>
          <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
            {state.summary.openAnomaliesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1">9 catégories · validation humaine</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('players')}
          className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
        >
          <div className="text-xs font-bold uppercase tracking-wider text-[#5C645E]">Joueurs / Sources</div>
          <div className="text-2xl font-extrabold font-display text-[#E53935] mt-1 tabular-nums">
            {state.summary.quarantinedPlayersCount + state.summary.blockedSourcesCount}
          </div>
          <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
            {state.summary.quarantinedPlayersCount} en quarantaine · {state.summary.blockedSourcesCount} source bloquée
          </div>
        </button>
      </div>

      {/* Phase 3.17 Protected Invariants */}
      <section className="section-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="section-kicker">INVARIANTS PHASE 3.17 · LECTURE PROTÉGÉE</span>
            <h2 className="section-title text-base mt-0.5">Décisions éditoriales de référence</h2>
          </div>
          <span className="text-xs font-semibold text-[#003A1F] inline-flex items-center gap-1">
            <Lock size={13} /> Aucune écriture STAGING / Production
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {j2 && (
            <div className="p-3.5 rounded-lg border border-[#0EA652]/30 bg-[#0EA652]/6 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#003A1F]">J2 · ASEC Mimosas – Stella Club</div>
                <div className="text-sm font-bold text-[#141715] mt-0.5 tabular-nums">
                  {j2.homeScore}–{j2.awayScore} · {j2.status} · {j2.validationStatus}
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Décision Phase 3.16B verrouillée</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j2.id)}
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Consulter
              </button>
            </div>
          )}
          {j5 && (
            <div className="p-3.5 rounded-lg border border-[#F27D16]/35 bg-[#F27D16]/8 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#9A4A00]">J5 · SOL FC – ES Agboville</div>
                <div className="text-sm font-bold text-[#141715] mt-0.5 tabular-nums">
                  {j5.homeScore}–{j5.awayScore} · {j5.validationStatus} (10NAMIC 1–1 vs AFAD 1–2)
                </div>
                <div className="text-[11px] text-[#5C645E] mt-0.5">Maintenu en attente (aucune validation auto)</div>
              </div>
              <button
                type="button"
                onClick={() => onOpenMatchArbitration(j5.id)}
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Consulter
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Immediate Interventions Queue */}
      <section className="section-card">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <span className="section-kicker">INTERVENTIONS PRIORITAIRES</span>
            <h2 className="section-title text-base mt-0.5">Ce qui nécessite votre décision</h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('sources')}
            className="text-xs font-semibold text-[#0EA652] hover:underline"
          >
            Ouvrir la file complète des anomalies
          </button>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)]">
          {pendingAliases.map((a) => (
            <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#F27D16]">Alias proposé</div>
                <div className="text-sm font-semibold text-[#141715]">
                  {a.rawAlias} → <code>{a.canonicalSlug}</code>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('clubs')}
                className="btn-green text-xs py-1.5 px-3"
              >
                Traiter dans Clubs
              </button>
            </div>
          ))}
          {urgentAnomalies.slice(0, 4).map((anom) => (
            <div key={anom.proposalId} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase text-[#5C645E] tabular-nums">
                  {ANOMALY_LABELS[anom.anomalyType]} · Confiance {Math.round(anom.confidence * 100)}%
                </div>
                <div className="text-sm font-semibold text-[#141715]">{anom.title}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  anom.entityType === 'match'
                    ? onNavigate('arbitration')
                    : anom.entityType === 'club'
                      ? onNavigate('clubs')
                      : onNavigate('sources')
                }
                className="px-3 py-1.5 rounded border border-[rgba(20,23,21,0.14)] text-xs font-semibold hover:bg-[#F5F7F6]"
              >
                Examiner
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export function PlayersGovernancePanel({
  players,
  busy = false,
  isReadOnly = false,
  onAction,
}: {
  players: AdminPlayerGovernanceItem[]
  busy?: boolean
  isReadOnly?: boolean
  onAction?: (payload: Record<string, unknown>) => Promise<boolean>
}) {
  const [selectedId, setSelectedId] = useState<string>(players[0]?.id ?? '')
  const selected = players.find((p) => p.id === selectedId) ?? players[0] ?? null

  const positionGroup = selected
    ? normalizePositionToGroup(selected.positionCode, selected.positionLabel)
    : 'Milieux'
  const isGk = positionGroup === 'Gardiens'
  const attrDefs = isGk ? GOALKEEPER_ATTRIBUTE_DEFINITIONS : OUTFIELD_ATTRIBUTE_DEFINITIONS

  const [mode, setMode] = useState<'calculated' | 'manual_validated'>('calculated')
  const [overallOverride, setOverallOverride] = useState<string>('')
  const [attrValues, setAttrValues] = useState<Record<string, string>>({})
  const [goalsInput, setGoalsInput] = useState<string>('')
  const [assistsInput, setAssistsInput] = useState<string>('')
  const [appearancesInput, setAppearancesInput] = useState<string>('')
  const [justification, setJustification] = useState<string>('')

  const selectPlayer = (p: AdminPlayerGovernanceItem) => {
    setSelectedId(p.id)
    const pg = normalizePositionToGroup(p.positionCode, p.positionLabel)
    const defs = pg === 'Gardiens' ? GOALKEEPER_ATTRIBUTE_DEFINITIONS : OUTFIELD_ATTRIBUTE_DEFINITIONS
    const nextAttrs: Record<string, string> = {}
    for (const d of defs) {
      const val = p.evaluation?.attributes?.[d.key]
      nextAttrs[d.key] = typeof val === 'number' ? String(val) : ''
    }
    setAttrValues(nextAttrs)
    setMode(p.evaluation?.status === 'manual_validated' ? 'manual_validated' : 'calculated')
    setOverallOverride(
      p.evaluation?.status === 'manual_validated' && typeof p.evaluation.overall === 'number'
        ? String(p.evaluation.overall)
        : '',
    )
    setGoalsInput(typeof p.seasonStats?.goals === 'number' ? String(p.seasonStats.goals) : '')
    setAssistsInput(typeof p.seasonStats?.assists === 'number' ? String(p.seasonStats.assists) : '')
    setAppearancesInput(typeof p.seasonStats?.appearances === 'number' ? String(p.seasonStats.appearances) : '')
    setJustification('')
  }

  const canEvaluate =
    Boolean(selected) &&
    selected?.validationStatus === 'validated' &&
    selected.clubOwnershipVerified &&
    selected.seasonVerified

  const handleSaveEvaluation = async (clearUnavailable = false) => {
    if (!selected || !onAction) return
    if (clearUnavailable) {
      await onAction({
        action: 'update_player_evaluation',
        playerId: selected.id,
        mode: 'clear_unavailable',
        justification,
      })
      return
    }
    const attributes: Record<string, number | null> = {}
    for (const def of attrDefs) {
      const raw = attrValues[def.key] ?? (selected.evaluation?.attributes?.[def.key] !== undefined && selected.evaluation?.attributes?.[def.key] !== null ? String(selected.evaluation.attributes[def.key]) : '')
      const num = Number.parseInt(raw, 10)
      attributes[def.key] = Number.isFinite(num) ? num : null
    }
    const parseOptInt = (v: string) => {
      if (!v.trim()) return null
      const n = Number.parseInt(v.trim(), 10)
      return Number.isFinite(n) ? n : null
    }
    const ok = await onAction({
      action: 'update_player_evaluation',
      playerId: selected.id,
      mode,
      overallOverride:
        mode === 'manual_validated' && overallOverride.trim()
          ? Number.parseInt(overallOverride.trim(), 10)
          : null,
      attributes,
      seasonStats: {
        appearances: parseOptInt(appearancesInput),
        goals: parseOptInt(goalsInput),
        assists: parseOptInt(assistsInput),
      },
      justification,
    })
    if (ok) setJustification('')
  }

  return (
    <div className="flex flex-col gap-5">
      <section className="section-card flex flex-col gap-4">
        <div>
          <span className="section-kicker">EFFECTIFS &amp; GARDE-FOUS D&apos;APPARTENANCE</span>
          <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
            <Users size={18} className="text-[#0EA652]" />
            <span>Supervision des joueurs &amp; notes générales</span>
          </h2>
          <p className="text-xs text-[#5C645E] mt-1">
            Tout joueur dont la saison ou le rattachement club (ex. page non-AFAD) n&apos;est pas prouvé reste bloqué en quarantaine.
          </p>
        </div>

        <div className="overflow-x-auto border border-[rgba(20,23,21,0.09)] rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F8FAF9] text-[#5C645E] uppercase tracking-wider border-b border-[rgba(20,23,21,0.09)]">
                <th className="py-2.5 px-3">Joueur</th>
                <th className="py-2.5 px-3">Club</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Appartenance</th>
                <th className="py-2.5 px-3">Saison 2026-2027</th>
                <th className="py-2.5 px-3">Note ONZE CI</th>
                <th className="py-2.5 px-3">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(20,23,21,0.08)] bg-white">
              {players.map((p) => {
                const isSelected = selected?.id === p.id
                return (
                  <tr
                    key={p.id}
                    onClick={() => selectPlayer(p)}
                    className={isSelected ? 'bg-[#0EA652]/6 cursor-pointer' : 'hover:bg-[#F8FAF9] cursor-pointer'}
                  >
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#141715]">{p.fullName}</div>
                      <div className="text-[11px] text-[#5C645E]">{p.positionLabel}</div>
                    </td>
                    <td className="py-3 px-3 font-medium text-[#141715]">{p.clubName}</td>
                    <td className="py-3 px-3">{p.source}</td>
                    <td className="py-3 px-3">
                      {p.clubOwnershipVerified ? (
                        <span className="text-[#0EA652] font-semibold">Vérifiée</span>
                      ) : (
                        <span className="text-[#E53935] font-semibold">Rejetée</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {p.seasonVerified ? (
                        <span className="text-[#0EA652] font-semibold">Confirmée</span>
                      ) : (
                        <span className="text-[#F27D16] font-semibold">Non vérifiée</span>
                      )}
                    </td>
                    <td className="py-3 px-3 tabular-nums">
                      {p.evaluation?.overall !== null && p.evaluation?.overall !== undefined ? (
                        <span className="font-bold text-[#003A1F]">
                          {p.evaluation.overall}/100{' '}
                          <span className="text-[10px] font-normal text-[#5C645E]">
                            ({p.evaluation.status === 'manual_validated' ? 'Manuelle' : 'Calculée'})
                          </span>
                        </span>
                      ) : (
                        <span className="text-[#5C645E]">Évaluation indisponible</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-bold uppercase text-[11px]">{p.validationStatus}</div>
                      {p.quarantineReason && <div className="text-[11px] text-[#5C645E] mt-0.5">{p.quarantineReason}</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section className="section-card flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="section-kicker">
                ÉVALUATION GÉNÉRALE ONZE CI · {positionGroup.toUpperCase()} ({isGk ? 'ATTRIBUTS GARDIEN' : 'ATTRIBUTS JOUEUR DE CHAMP'})
              </span>
              <h3 className="section-title text-base mt-0.5">{selected.fullName} — {selected.clubName}</h3>
            </div>
            <div className="text-xs font-bold tabular-nums">
              {selected.evaluation?.overall !== null && selected.evaluation?.overall !== undefined
                ? `Note actuelle : ${selected.evaluation.overall}/100`
                : 'Évaluation indisponible'}
            </div>
          </div>

          {!canEvaluate ? (
            <div className="p-3 rounded-lg border border-[#F27D16]/35 bg-[#F27D16]/10 text-xs text-[#6B3300]">
              <strong>Garde-fou quarantaine actif :</strong> ce joueur ne peut pas recevoir d&apos;évaluation publiée tant que son appartenance club, sa saison et son statut <code>validated</code> ne sont pas confirmés.
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {attrDefs.map((def) => {
                  const currentVal =
                    attrValues[def.key] ??
                    (selected.evaluation?.attributes?.[def.key] !== undefined && selected.evaluation?.attributes?.[def.key] !== null
                      ? String(selected.evaluation.attributes[def.key])
                      : '')
                  return (
                    <label key={def.key} className="flex flex-col gap-1 text-xs">
                      <span className="font-semibold text-[#141715]">
                        {def.code} · {def.label}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        disabled={busy || isReadOnly}
                        value={currentVal}
                        onChange={(e) => setAttrValues((prev) => ({ ...prev, [def.key]: e.target.value }))}
                        placeholder="1–99"
                        className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm tabular-nums"
                      />
                    </label>
                  )
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#141715]">Matchs joués (saison)</span>
                  <input
                    type="number"
                    min={0}
                    disabled={busy || isReadOnly}
                    value={appearancesInput}
                    onChange={(e) => setAppearancesInput(e.target.value)}
                    placeholder="Indisponible"
                    className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#141715]">Buts validés</span>
                  <input
                    type="number"
                    min={0}
                    disabled={busy || isReadOnly}
                    value={goalsInput}
                    onChange={(e) => setGoalsInput(e.target.value)}
                    placeholder="Indisponible"
                    className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm tabular-nums"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#141715]">Passes décisives validées</span>
                  <input
                    type="number"
                    min={0}
                    disabled={busy || isReadOnly}
                    value={assistsInput}
                    onChange={(e) => setAssistsInput(e.target.value)}
                    placeholder="Indisponible"
                    className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm tabular-nums"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#141715]">Mode d&apos;évaluation</span>
                  <select
                    disabled={busy || isReadOnly}
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'calculated' | 'manual_validated')}
                    className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs font-semibold"
                  >
                    <option value="calculated">Calcul pondéré par poste</option>
                    <option value="manual_validated">Validation manuelle comité ONZE CI</option>
                  </select>
                </label>

                {mode === 'manual_validated' && (
                  <label className="flex flex-col gap-1 text-xs">
                    <span className="font-semibold text-[#141715]">Note générale forcée (optionnelle)</span>
                    <input
                      type="number"
                      min={40}
                      max={99}
                      disabled={busy || isReadOnly}
                      value={overallOverride}
                      onChange={(e) => setOverallOverride(e.target.value)}
                      placeholder="Auto pondéré si vide"
                      className="px-2.5 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs tabular-nums w-44"
                    />
                  </label>
                )}

                <label className="flex-1 min-w-[220px] flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#141715]">Justification éditoriale (≥ 8 caractères)</span>
                  <input
                    type="text"
                    disabled={busy || isReadOnly}
                    value={justification}
                    onChange={(e) => setJustification(e.target.value)}
                    placeholder="Ex. Observations J1–J12 et validation fiche club…"
                    className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || isReadOnly || !onAction}
                  onClick={() => handleSaveEvaluation(false)}
                  className="btn-green text-xs py-2 px-4 disabled:opacity-50"
                >
                  Enregistrer l&apos;évaluation
                </button>
                <button
                  type="button"
                  disabled={busy || isReadOnly || !onAction}
                  onClick={() => handleSaveEvaluation(true)}
                  className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-xs font-semibold hover:bg-[#F5F7F6] disabled:opacity-50"
                >
                  Marquer « Évaluation indisponible »
                </button>
              </div>
            </div>
          )}

          {selected.evaluation?.history && selected.evaluation.history.length > 0 && (
            <div className="border-t border-[rgba(20,23,21,0.08)] pt-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E] mb-2">
                Historique des évaluations
              </div>
              <div className="divide-y divide-[rgba(20,23,21,0.06)] text-xs">
                {selected.evaluation.history.slice(0, 5).map((h, i) => (
                  <div key={`${h.recordedAt}-${i}`} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold tabular-nums">
                      {h.season} · {h.overall !== null ? `${h.overall}/100` : 'Indisponible'} ({h.method})
                    </span>
                    <span className="text-[#5C645E]">
                      {h.actor} · {h.recordedAt.slice(0, 10)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

interface SourcesAndAnomaliesPanelProps {
  sources: AdminSourceHealthItem[]
  anomalies: AnomalyProposalItem[]
  lastDryRunSummary: Record<string, unknown> | null
  busy: boolean
  isReadOnly?: boolean
  onAction: (payload: Record<string, unknown>) => Promise<boolean>
}

export function SourcesAndAnomaliesPanel({
  sources,
  anomalies,
  lastDryRunSummary,
  busy,
  isReadOnly = false,
  onAction,
}: SourcesAndAnomaliesPanelProps) {
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [probeLabel, setProbeLabel] = useState('')
  const [includeAllFixture, setIncludeAllFixture] = useState(false)
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({})
  const [stagingReport, setStagingReport] = useState<Record<string, unknown> | null>(null)

  const disabled = busy || isReadOnly
  const filteredAnomalies = anomalies.filter((a) => (typeFilter === 'all' ? true : a.anomalyType === typeFilter))

  async function handleStagingCheck() {
    const ok = await onAction({ action: 'check_staging_readonly' })
    if (ok) {
      setStagingReport({ checkedAt: new Date().toISOString(), status: 'Contrôle lecture seule exécuté' })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Controlled collection & read-only diagnostics */}
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">COLLECTES CONTRÔLÉES · ISOLATION STRICTE</span>
            <h2 className="section-title text-lg mt-0.5">Sources & état des collectes</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={handleStagingCheck}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.14)] bg-white text-xs font-semibold hover:bg-[#F5F7F6] disabled:opacity-50"
            >
              <Database size={14} />
              <span>Tester STAGING (lecture seule)</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onAction({ action: 'run_dry_collection', season: '2026-2027' })}
              className="btn-green text-xs py-2 px-3.5 disabled:opacity-50"
            >
              <Play size={14} />
              <span>Relancer collecte --dry-run</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {sources.map((src) => (
            <div key={src.source} className="p-3.5 rounded-lg border border-[rgba(20,23,21,0.09)] bg-[#F8FAF9]">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-[#141715]">{src.label}</strong>
                <span
                  className={`text-[11px] font-bold uppercase ${
                    src.healthStatus === 'healthy'
                      ? 'text-[#0EA652]'
                      : src.healthStatus === 'blocked'
                        ? 'text-[#E53935]'
                        : 'text-[#F27D16]'
                  }`}
                >
                  {src.healthStatus}
                </span>
              </div>
              <div className="text-xs text-[#5C645E] mt-1 tabular-nums">
                HTTP : {src.lastHttpStatus ?? 'N/A'} · Robots : {src.robotsAllowed ? 'Autorisé' : 'Bloqué'}
              </div>
              <p className="text-xs text-[#141715] mt-1.5">{src.note}</p>
            </div>
          ))}
        </div>

        {(lastDryRunSummary || stagingReport) && (
          <div className="p-3 rounded-lg border border-[rgba(20,23,21,0.09)] bg-white text-xs text-[#141715]">
            <div className="font-bold uppercase tracking-wider text-[11px] text-[#5C645E] mb-1">
              Dernier résultat serveur (sans aucune écriture STAGING / Production)
            </div>
            <pre className="overflow-x-auto text-[11px] leading-relaxed text-[#141715]">
              {JSON.stringify(lastDryRunSummary ?? stagingReport, null, 2)}
            </pre>
          </div>
        )}
      </section>

      {/* Automatic Anomaly Scanner & Proposals Queue */}
      <section className="section-card flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-kicker">DÉTECTION AUTOMATIQUE · VALIDATION HUMAINE OBLIGATOIRE</span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <Activity size={18} className="text-[#F27D16]" />
              <span>Centre des anomalies ({filteredAnomalies.length})</span>
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              disabled={disabled}
              value={probeLabel}
              onChange={(e) => setProbeLabel(e.target.value)}
              placeholder="Tester libellé club (optionnel)"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            />
            <label className="inline-flex items-center gap-1.5 text-xs text-[#5C645E]">
              <input
                type="checkbox"
                disabled={disabled}
                checked={includeAllFixture}
                onChange={(e) => setIncludeAllFixture(e.target.checked)}
              />
              <span>Inclure jeu sandbox 9 catégories</span>
            </label>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                onAction({
                  action: 'run_anomaly_scan',
                  probeClubLabel: probeLabel.trim() || undefined,
                  includeAllCategoriesFixture: includeAllFixture,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0EA652] bg-white text-xs font-semibold text-[#003A1F] hover:bg-[#0EA652]/10 disabled:opacity-50"
            >
              <RefreshCw size={13} />
              <span>Lancer le scanner Python</span>
            </button>
          </div>
        </div>

        {/* All 9 categories overview bar */}
        <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-1.5">
          {ANOMALY_CATEGORIES.map((cat) => {
            const count = anomalies.filter((a) => a.anomalyType === cat).length
            const active = typeFilter === cat
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setTypeFilter(active ? 'all' : cat)}
                className={`p-2 rounded border text-left transition-colors ${
                  active
                    ? 'border-[#0EA652] bg-[#0EA652]/10 text-[#003A1F]'
                    : 'border-[rgba(20,23,21,0.09)] bg-[#F8FAF9] text-[#141715] hover:bg-white'
                }`}
              >
                <div className="text-[10px] font-bold truncate" title={ANOMALY_LABELS[cat]}>
                  {ANOMALY_LABELS[cat]}
                </div>
                <div className="text-xs font-extrabold tabular-nums mt-0.5">{count}</div>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
            aria-label="Filtrer par catégorie d'anomalie"
          >
            <option value="all">Toutes les catégories (9 types)</option>
            {ANOMALY_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {ANOMALY_LABELS[cat]} ({cat})
              </option>
            ))}
          </select>
          <span className="text-xs text-[#5C645E]">
            Séparation stricte : une anomalie détectée n&apos;est jamais considérée corrigée sans validation humaine explicite.
          </span>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {filteredAnomalies.map((anom) => {
            const reason = reviewReasons[anom.proposalId] ?? ''
            return (
              <div key={anom.proposalId} className="p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tabular-nums">
                      <span className="text-[#F27D16]">{ANOMALY_LABELS[anom.anomalyType]}</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#141715]">Confiance {Math.round(anom.confidence * 100)}%</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#5C645E]">Source : {anom.source}</span>
                      <span className="text-[#5C645E]">·</span>
                      <span className="text-[#003A1F]">
                        {anom.editorialValidated ? 'Validé' : 'Détection auto (non validée)'}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#141715] mt-0.5">{anom.title}</h3>
                    <p className="text-xs text-[#5C645E] mt-1">{anom.description}</p>
                  </div>
                  <span
                    className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded ${
                      anom.proposalStatus === 'pending_review'
                        ? 'bg-[#F27D16]/15 text-[#9A4A00]'
                        : anom.proposalStatus === 'accepted'
                          ? 'bg-[#0EA652]/12 text-[#003A1F]'
                          : 'bg-neutral-200 text-neutral-700'
                    }`}
                  >
                    {anom.proposalStatus}
                  </span>
                </div>

                {anom.evidence.length > 0 && (
                  <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.06)] overflow-x-auto">
                    Preuves : <code>{JSON.stringify(anom.evidence)}</code>
                  </div>
                )}

                {anom.proposalStatus === 'pending_review' ? (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      disabled={disabled}
                      value={reason}
                      onChange={(e) => setReviewReasons((prev) => ({ ...prev, [anom.proposalId]: e.target.value }))}
                      placeholder="Justification humaine (obligatoire pour statuer)…"
                      className="flex-1 px-2.5 py-1.5 text-xs rounded border border-[rgba(20,23,21,0.14)] bg-[#F8FAF9]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={disabled || reason.trim().length < 4}
                        onClick={() =>
                          onAction({
                            action: 'review_anomaly',
                            proposalId: anom.proposalId,
                            decision: 'accept',
                            justification: reason.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0EA652] text-white text-xs font-semibold disabled:opacity-45"
                      >
                        <CheckCircle2 size={12} />
                        <span>Accepter</span>
                      </button>
                      <button
                        type="button"
                        disabled={disabled || reason.trim().length < 4}
                        onClick={() =>
                          onAction({
                            action: 'review_anomaly',
                            proposalId: anom.proposalId,
                            decision: 'reject',
                            justification: reason.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[rgba(229,57,53,0.35)] text-[#E53935] text-xs font-semibold disabled:opacity-45"
                      >
                        <XCircle size={12} />
                        <span>Rejeter</span>
                      </button>
                      <button
                        type="button"
                        disabled={disabled || reason.trim().length < 4}
                        onClick={() =>
                          onAction({
                            action: 'review_anomaly',
                            proposalId: anom.proposalId,
                            decision: 'dismiss',
                            justification: reason.trim(),
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[rgba(20,23,21,0.18)] text-[#5C645E] text-xs font-semibold disabled:opacity-45"
                      >
                        <Archive size={12} />
                        <span>Classer</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-[#5C645E] tabular-nums">
                    Décision humaine par {anom.reviewedBy} le {anom.reviewedAt} — « {anom.reviewReason} »
                  </div>
                )}
              </div>
            )
          })}
          {filteredAnomalies.length === 0 && (
            <div className="p-4 text-xs text-[#5C645E]">
              Aucune anomalie dans cette catégorie pour l&apos;instant. Cochez « Inclure jeu sandbox 9 catégories » et
              lancez le scanner Python pour vérifier l&apos;ensemble des détecteurs.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

export function AuditHistoryPanel({
  auditLogs,
  storageInfo,
}: {
  auditLogs: AdminAuditEntry[]
  storageInfo: GovernanceStorageInfo
}) {
  return (
    <div className="flex flex-col gap-5">
      <section className="section-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="section-kicker">COUCHES REPOSITORY & STOCKAGE LOCAL AUTONOME</span>
            <h2 className="section-title text-lg mt-0.5 flex items-center gap-2">
              <FileCode2 size={18} className="text-[#0EA652]" />
              <span>Architecture Repository & contrat Supabase STAGING</span>
            </h2>
            <p className="text-xs text-[#5C645E] mt-1">
              Adaptateur actif : <strong>{storageInfo.adapter}</strong> · Mode :{' '}
              <code>{storageInfo.environmentMode}</code> · Chemin : <code>{storageInfo.locationDisplay}</code>
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#003A1F]">
            <ShieldCheck size={14} /> sync-ligue1 V6 intact
          </span>
        </div>

        <div className="mt-3 p-3 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 text-xs text-[#6B3300] flex items-start gap-2">
          <AlertTriangle size={15} className="text-[#F27D16] shrink-0 mt-0.5" />
          <span>
            <strong>Limites du mode local :</strong> {storageInfo.limitationNotice}
          </span>
        </div>

        <ul className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#141715]">
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Migration SQL proposée (non appliquée) :</strong>{' '}
            <code>20261217000000_admin_governance_autonome_proposed.sql</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Adaptateur STAGING prêt :</strong> <code>SupabaseGovernanceRepository</code> (zéro clé utilisée)
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Interface collecteur :</strong> <code>GET /api/internal/approved-aliases</code> + contrat RPC{' '}
            <code>get_approved_club_aliases()</code>
          </li>
          <li className="p-2.5 rounded border border-[rgba(20,23,21,0.08)] bg-[#F8FAF9]">
            <strong>Règle d&apos;immutabilité :</strong> aucune modification ni suppression ordinaire autorisée (HTTP 403)
          </li>
        </ul>
      </section>

      <section className="section-card">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-kicker">TRAÇABILITÉ APPEND-ONLY · NON MODIFIABLE</span>
            <h2 className="section-title text-lg mt-0.5 tabular-nums">
              Journal d&apos;audit des décisions ({auditLogs.length})
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#5C645E]">
            <Lock size={12} /> Modification & suppression interdites
          </span>
        </div>

        <div className="divide-y divide-[rgba(20,23,21,0.08)] border border-[rgba(20,23,21,0.09)] rounded-lg bg-white">
          {auditLogs.map((entry) => (
            <div key={entry.id} className="p-3 text-xs flex flex-col gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <div className="flex items-center gap-2 font-bold text-[#141715]">
                  <span>{entry.action}</span>
                  <code className="font-normal">{entry.targetType}:{entry.targetId}</code>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] uppercase ${
                      entry.outcome === 'blocked'
                        ? 'bg-[#E53935]/15 text-[#E53935]'
                        : 'bg-[#0EA652]/12 text-[#003A1F]'
                    }`}
                  >
                    {entry.outcome}
                  </span>
                </div>
                <span className="text-[11px] text-[#5C645E]">{entry.createdAt}</span>
              </div>
              <div className="text-[11px] text-[#5C645E]">
                Acteur : <strong className="text-[#141715]">{entry.actorEmail ?? entry.actorId}</strong> ({entry.actorRole})
              </div>
              <div className="text-xs text-[#141715]">{entry.justification}</div>
              {(entry.beforeState || entry.afterState) && (
                <div className="text-[11px] text-[#5C645E] bg-[#F8FAF9] px-2 py-1 rounded overflow-x-auto">
                  {entry.beforeState && <span>Avant : {JSON.stringify(entry.beforeState)} · </span>}
                  {entry.afterState && <span>Après : {JSON.stringify(entry.afterState)}</span>}
                </div>
              )}
            </div>
          ))}
          {auditLogs.length === 0 && (
            <div className="p-4 text-xs text-[#5C645E] flex items-center gap-2">
              <AlertCircle size={14} /> Aucune entrée d&apos;audit enregistrée pour le moment.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
