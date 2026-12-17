import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  LayoutDashboard,
  Lock,
  LogOut,
  Scale,
  ShieldCheck,
  Tag,
  Trophy,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { AdminGovernanceState } from '@/lib/admin-types'
import { isSupabaseConfigured } from '@/lib/onze-data'
import { getSupabaseBrowserClient } from '@/lib/supabase/client'
import {
  AuditHistoryPanel,
  OverviewPanel,
  PlayersGovernancePanel,
  SourcesAndAnomaliesPanel,
} from './anomalies-players-sources-audit'
import { ArbitrationMatchesPanel } from './arbitration-matches-panel'
import { ClubsAliasesPanel } from './clubs-aliases-panel'

type AdminSection =
  | 'overview'
  | 'clubs'
  | 'players'
  | 'matches'
  | 'arbitration'
  | 'sources'
  | 'audit'

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Vue générale', icon: LayoutDashboard },
  { id: 'clubs', label: 'Clubs et identités', icon: Tag },
  { id: 'players', label: 'Joueurs', icon: Users },
  { id: 'matches', label: 'Matchs et résultats', icon: Trophy },
  { id: 'arbitration', label: 'Arbitrages', icon: Scale },
  { id: 'sources', label: 'Sources et collectes', icon: Activity },
  { id: 'audit', label: 'Historique et audit', icon: History },
]

export function AdminWorkspace() {
  const supabaseReady = isSupabaseConfigured()
  const [section, setSection] = useState<AdminSection>('overview')
  const [selectedMatchId, setSelectedMatchId] = useState<string>('m-j8-korhogo-rca')

  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [actorEmail, setActorEmail] = useState<string | null>(null)
  const [authChecking, setAuthChecking] = useState<boolean>(supabaseReady)
  const [authError, setAuthError] = useState<string | null>(null)
  const [emailInput, setEmailInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')

  const [governanceState, setGovernanceState] = useState<AdminGovernanceState | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const loadGovernanceState = useCallback(async (token: string) => {
    setBusy(true)
    setAuthError(null)
    try {
      const res = await fetch('/api/admin/governance', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      })
      const json = (await res.json()) as {
        ok?: boolean
        error?: string
        actor?: { email?: string | null; id?: string }
        state?: AdminGovernanceState
      }
      if (!res.ok || !json.ok || !json.state) {
        setGovernanceState(null)
        setAuthError(json.error ?? `Accès refusé (HTTP ${res.status}).`)
        return false
      }
      setGovernanceState(json.state)
      setActorEmail(json.actor?.email ?? json.actor?.id ?? null)
      return true
    } catch {
      setGovernanceState(null)
      setAuthError('Impossible de joindre l’interface serveur `/api/admin/governance`.')
      return false
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => {
    if (!supabaseReady) {
      setAuthChecking(false)
      return
    }
    let mounted = true
    const sb = getSupabaseBrowserClient()
    sb.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return
        const token = data.session?.access_token ?? null
        setAccessToken(token)
        if (token) {
          void loadGovernanceState(token)
        }
      })
      .finally(() => {
        if (mounted) setAuthChecking(false)
      })
    return () => {
      mounted = false
    }
  }, [supabaseReady, loadGovernanceState])

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    if (!supabaseReady) return
    setAuthError(null)
    setBusy(true)
    try {
      const sb = getSupabaseBrowserClient()
      const { data, error } = await sb.auth.signInWithPassword({
        email: emailInput.trim(),
        password: passwordInput,
      })
      if (error || !data.session?.access_token) {
        setAuthError(error?.message ?? 'Identifiants invalides.')
        return
      }
      setAccessToken(data.session.access_token)
      setPasswordInput('')
      await loadGovernanceState(data.session.access_token)
    } catch {
      setAuthError('Erreur lors de la connexion Supabase.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSignOut() {
    if (supabaseReady) {
      await getSupabaseBrowserClient().auth.signOut()
    }
    setAccessToken(null)
    setActorEmail(null)
    setGovernanceState(null)
    setFeedback(null)
  }

  async function handleGovernanceAction(payload: Record<string, unknown>): Promise<boolean> {
    if (!accessToken) {
      setFeedback({ kind: 'error', text: 'Session administrateur requise.' })
      return false
    }
    setBusy(true)
    setFeedback(null)
    try {
      const res = await fetch('/api/admin/governance', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
      })
      const json = (await res.json()) as {
        ok?: boolean
        message?: string
        error?: string
        state?: AdminGovernanceState
      }
      if (!res.ok || !json.ok || !json.state) {
        setFeedback({ kind: 'error', text: json.error ?? `Opération refusée (HTTP ${res.status}).` })
        return false
      }
      setGovernanceState(json.state)
      setFeedback({ kind: 'success', text: json.message ?? 'Modification enregistrée.' })
      return true
    } catch {
      setFeedback({ kind: 'error', text: 'Erreur réseau lors de la requête vers le back-office.' })
      return false
    } finally {
      setBusy(false)
    }
  }

  // Unauthenticated or unconfigured fail-closed gate
  if (!governanceState) {
    return (
      <div className="page-shell py-6">
        <section className="section-card liquid-glass max-w-xl mx-auto p-6 md:p-8 flex flex-col gap-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#0EA652]/12 text-[#0EA652] grid place-items-center shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div>
              <span className="section-kicker">ONZE CI · CENTRE D&apos;ADMINISTRATION AUTONOME</span>
              <h1 className="section-title text-2xl mt-0.5">Accès réservé aux administrateurs</h1>
              <p className="text-xs text-[#5C645E] mt-1 leading-relaxed">
                Gestion des identités de clubs, alias dynamiques, propositions d&apos;anomalies, arbitrages des matchs
                et audit complet. Toute opération est vérifiée côté serveur via Supabase Auth (<code>app_metadata.role = &apos;admin&apos;</code>).
              </p>
            </div>
          </div>

          {!supabaseReady ? (
            <div className="p-4 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 text-xs text-[#6B3300] flex flex-col gap-2">
              <div className="font-bold flex items-center gap-1.5">
                <Database size={15} className="text-[#F27D16]" />
                <span>Configuration Supabase requise pour déverrouiller la console</span>
              </div>
              <p>
                Les variables navigateur (<code>NEXT_PUBLIC_SUPABASE_URL</code>,{' '}
                <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>) et serveur (<code>SUPABASE_URL</code>,{' '}
                <code>SUPABASE_SERVICE_ROLE_KEY</code>) ne sont pas définies dans cet environnement local. Par sécurité,
                aucune mutation ni donnée sensible n&apos;est exposée sans authentification vérifiée.
              </p>
              <div className="text-[11px] font-semibold text-[#003A1F] flex items-center gap-1.5 pt-1">
                <Lock size={12} /> Aucune clé service_role côté navigateur · Zéro écriture STAGING/Production
              </div>
            </div>
          ) : authChecking ? (
            <div className="py-6 text-center text-xs text-[#5C645E]">Vérification de la session administrateur…</div>
          ) : (
            <form onSubmit={handleSignIn} className="flex flex-col gap-3">
              {authError && (
                <div className="p-3 rounded-lg border border-[#E53935]/35 bg-red-50 text-xs text-[#E53935] flex items-start gap-2">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Adresse e-mail administrateur</span>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="admin@onze-ci.ci"
                  className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Mot de passe</span>
                <input
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm"
                />
              </label>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-[#5C645E] flex items-center gap-1">
                  <Lock size={12} /> Contrôle strict app_metadata
                </span>
                <button type="submit" disabled={busy} className="btn-green text-xs py-2.5 px-5 disabled:opacity-50">
                  {busy ? 'Connexion…' : 'Se connecter à /administration'}
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="page-shell flex flex-col gap-4">
      {/* Header Banner */}
      <section className="standings-hero-surface onze-ribbons-bg">
        <div className="standings-hero-top flex-wrap gap-3">
          <div>
            <span className="section-kicker">ONZE CI · GOUVERNANCE SPORTIVE AUTONOME · SAISON {governanceState.season}</span>
            <h1 className="standings-hero-title">Administration des données</h1>
            <p className="standings-hero-sub">
              Identités des clubs, alias dynamiques, détection d&apos;anomalies, arbitrage des matchs et journal d&apos;audit.
            </p>
          </div>
          <div className="flex flex-col items-start sm:items-end gap-1.5">
            <div className="text-xs font-semibold text-[#003A1F] flex items-center gap-1.5">
              <Lock size={13} /> Sandbox local isolé · Aucune écriture STAGING / Prod
            </div>
            <div className="flex items-center gap-2 text-xs text-[#5C645E]">
              <span>Connecté : <strong className="text-[#141715]">{actorEmail ?? 'Admin'}</strong></span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[rgba(20,23,21,0.16)] bg-white text-[#141715] font-semibold hover:bg-[#F5F7F6]"
              >
                <LogOut size={12} />
                <span>Déconnexion</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
            feedback.kind === 'success'
              ? 'border-[#0EA652]/35 bg-[#0EA652]/10 text-[#003A1F]'
              : 'border-[#E53935]/35 bg-red-50 text-[#E53935]'
          }`}
        >
          {feedback.kind === 'success' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span className="font-medium">{feedback.text}</span>
        </div>
      )}

      {/* Mobile horizontal navigation */}
      <nav aria-label="Navigation administration" className="lg:hidden flex gap-1.5 overflow-x-auto pb-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const active = section === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border ${
                active
                  ? 'bg-[#0EA652] text-white border-[#0EA652]'
                  : 'bg-white text-[#141715] border-[rgba(20,23,21,0.12)]'
              }`}
            >
              <Icon size={13} />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      {/* Desktop Split Rail + Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <aside className="hidden lg:flex lg:col-span-3 flex-col gap-1 section-card p-2.5 sticky top-20">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const active = section === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  active ? 'bg-[#0EA652] text-white' : 'text-[#141715] hover:bg-[#F5F7F6]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon size={15} />
                  <span>{item.label}</span>
                </span>
                {item.id === 'clubs' && governanceState.summary.proposedAliasesCount > 0 && (
                  <span className={`tabular-nums text-[11px] font-bold ${active ? 'text-white' : 'text-[#F27D16]'}`}>
                    {governanceState.summary.proposedAliasesCount}
                  </span>
                )}
                {item.id === 'arbitration' && governanceState.summary.pendingOrDivergentMatchesCount > 0 && (
                  <span className={`tabular-nums text-[11px] font-bold ${active ? 'text-white' : 'text-[#F27D16]'}`}>
                    {governanceState.summary.pendingOrDivergentMatchesCount}
                  </span>
                )}
              </button>
            )
          })}
        </aside>

        <main className="lg:col-span-9 min-w-0">
          {section === 'overview' && (
            <OverviewPanel
              state={governanceState}
              onNavigate={setSection}
              onOpenMatchArbitration={(matchId) => {
                setSelectedMatchId(matchId)
                setSection('arbitration')
              }}
            />
          )}
          {section === 'clubs' && (
            <ClubsAliasesPanel
              clubs={governanceState.clubs}
              aliases={governanceState.aliases}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'players' && <PlayersGovernancePanel players={governanceState.players} />}
          {(section === 'matches' || section === 'arbitration') && (
            <ArbitrationMatchesPanel
              matches={governanceState.matches}
              mode={section === 'matches' ? 'matches' : 'arbitration'}
              selectedMatchId={selectedMatchId}
              onSelectMatch={setSelectedMatchId}
              onOpenArbitration={(matchId) => {
                setSelectedMatchId(matchId)
                setSection('arbitration')
              }}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'sources' && (
            <SourcesAndAnomaliesPanel
              sources={governanceState.sources}
              anomalies={governanceState.anomalies}
              lastDryRunSummary={governanceState.lastDryRunSummary}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'audit' && <AuditHistoryPanel auditLogs={governanceState.auditLogs} />}
        </main>
      </div>
    </div>
  )
}
