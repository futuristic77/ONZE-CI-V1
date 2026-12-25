import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Database,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  Lock,
  LogOut,
  Rocket,
  Scale,
  Settings2,
  ShieldCheck,
  Tag,
  Trophy,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { AdminGovernanceState } from '@/lib/admin-types'
import {
  EXPECTED_STAGING_PROJECT_REF,
  getStagingAdminBrowserClient,
  getStagingAdminBrowserEnv,
  resolveStagingAdminBrowserConfig,
} from '@/lib/supabase/staging-admin-client'
import {
  AuditHistoryPanel,
  OverviewPanel,
  PlayersGovernancePanel,
  SourcesAndAnomaliesPanel,
} from './anomalies-players-sources-audit'
import { ArbitrationMatchesPanel } from './arbitration-matches-panel'
import { ClubsAliasesPanel } from './clubs-aliases-panel'
import {
  PublicationCenterPanel,
  QuickEditorialForms,
  SettingsPanel,
  SourceRegistrySection,
  StandingsManagerPanel,
  StatsManagerPanel,
} from './editorial-cms-panels'
import { MediaManagerPanel } from './media-manager-panel'

type AdminSection =
  | 'overview'
  | 'sources'
  | 'matches'
  | 'clubs'
  | 'players'
  | 'standings'
  | 'stats'
  | 'media'
  | 'arbitration'
  | 'publication'
  | 'audit'
  | 'settings'

const DEFAULT_MATCH_KEY = 'match:2026-2027:j8:co-korhogo-vs-rca'

const NAV_ITEMS: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'sources', label: 'Collecteurs et sources', icon: Activity },
  { id: 'matches', label: 'Matchs', icon: Trophy },
  { id: 'clubs', label: 'Clubs', icon: Tag },
  { id: 'players', label: 'Joueurs', icon: Users },
  { id: 'standings', label: 'Classements', icon: ListOrdered },
  { id: 'stats', label: 'Statistiques', icon: BarChart3 },
  { id: 'media', label: 'Gestion des médias', icon: ImageIcon },
  { id: 'arbitration', label: "Centre d'arbitrage", icon: Scale },
  { id: 'publication', label: 'Publication', icon: Rocket },
  { id: 'audit', label: "Historique et journal d'audit", icon: History },
  { id: 'settings', label: 'Paramètres', icon: Settings2 },
]

const AUTH_FAILURE_CODES = new Set([
  'STAGING_CONFIG_MISSING',
  'STAGING_CONFIG_INVALID',
  'PRODUCTION_TARGET_REFUSED',
  'MISSING_BEARER_TOKEN',
  'MALFORMED_JWT',
  'SERVICE_ROLE_TOKEN_FORBIDDEN',
  'PRODUCTION_JWT_REFUSED',
  'JWT_ISSUER_MISMATCH',
  'JWT_ISSUER_MISSING',
  'JWT_PROJECT_REF_MISMATCH',
  'JWT_EXPIRED',
  'INVALID_SESSION_TOKEN',
  'MISSING_USER_ID',
  'ADMIN_ROLE_REQUIRED',
  'AUTH_VERIFICATION_FAILED',
])

export function AdminWorkspace() {
  const stagingAuthConfig = resolveStagingAdminBrowserConfig(getStagingAdminBrowserEnv())
  const stagingAuthReady = stagingAuthConfig.ok
  const [section, setSection] = useState<AdminSection>('overview')
  const [selectedMatchId, setSelectedMatchId] = useState<string>(DEFAULT_MATCH_KEY)

  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [actorEmail, setActorEmail] = useState<string | null>(null)
  const [authChecking, setAuthChecking] = useState<boolean>(stagingAuthReady)
  const [authError, setAuthError] = useState<string | null>(null)
  const [emailInput, setEmailInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')

  const [governanceState, setGovernanceState] = useState<AdminGovernanceState | null>(null)
  const [lastStagingReport, setLastStagingReport] = useState<Record<string, unknown> | null>(null)
  const [lastPublicationSim, setLastPublicationSim] = useState<Record<string, unknown> | null>(null)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const signInFlightRef = useRef(false)
  const actionFlightRef = useRef(false)

  const clearLocalSessionState = useCallback((nextAuthError: string | null = null) => {
    setAccessToken(null)
    setActorEmail(null)
    setGovernanceState(null)
    setLastStagingReport(null)
    setLastPublicationSim(null)
    setFeedback(null)
    setSection('overview')
    setSelectedMatchId(DEFAULT_MATCH_KEY)
    setAuthError(nextAuthError)
  }, [])

  const loadGovernanceState = useCallback(
    async (token: string): Promise<boolean> => {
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
          code?: string
          actor?: { email?: string | null; id?: string }
          state?: AdminGovernanceState
        }
        if (!res.ok || !json.ok || !json.state) {
          if (res.status === 401 || res.status === 403) {
            if (stagingAuthReady) {
              await getStagingAdminBrowserClient().auth.signOut({ scope: 'local' }).catch(() => undefined)
            }
            clearLocalSessionState(json.error ?? `Accès refusé (HTTP ${res.status}).`)
          } else {
            setGovernanceState(null)
            setAuthError(json.error ?? `Erreur serveur (HTTP ${res.status}).`)
          }
          return false
        }
        setAccessToken(token)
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
    },
    [clearLocalSessionState, stagingAuthReady],
  )

  useEffect(() => {
    if (!stagingAuthReady) {
      setAuthChecking(false)
      return
    }
    let mounted = true
    const sb = getStagingAdminBrowserClient()

    void (async () => {
      try {
        const { data } = await sb.auth.getSession()
        if (!mounted) return
        let token = data.session?.access_token ?? null
        if (token) {
          const loaded = await loadGovernanceState(token)
          if (!loaded && mounted) {
            // Tentative unique de rafraîchissement si le jeton initial venait d'expirer
            const refreshed = await sb.auth.refreshSession().catch(() => ({ data: { session: null } }))
            token = refreshed.data.session?.access_token ?? null
            if (token && mounted) {
              await loadGovernanceState(token)
            }
          }
        }
      } finally {
        if (mounted) {
          setAuthChecking(false)
        }
      }
    })()

    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      if (event === 'SIGNED_OUT' || !session?.access_token) {
        clearLocalSessionState(null)
      } else if (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') {
        setAccessToken(session.access_token)
      }
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [stagingAuthReady, loadGovernanceState, clearLocalSessionState])

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault()
    if (!stagingAuthReady || signInFlightRef.current) return
    signInFlightRef.current = true
    setAuthError(null)
    setBusy(true)
    try {
      const sb = getStagingAdminBrowserClient()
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
      setAuthError('Erreur lors de la connexion au projet Supabase STAGING.')
    } finally {
      signInFlightRef.current = false
      setBusy(false)
    }
  }

  async function handleSignOut() {
    if (stagingAuthReady) {
      await getStagingAdminBrowserClient().auth.signOut({ scope: 'local' }).catch(() => undefined)
    }
    setEmailInput('')
    setPasswordInput('')
    clearLocalSessionState(null)
  }

  async function executePostWithToken(token: string, payload: Record<string, unknown>) {
    const res = await fetch('/api/admin/governance', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    })
    const json = (await res.json()) as {
      ok?: boolean
      code?: string
      message?: string
      error?: string
      extra?: Record<string, unknown>
      state?: AdminGovernanceState
    }
    return { res, json }
  }

  async function handleGovernanceAction(payload: Record<string, unknown>): Promise<boolean> {
    if (actionFlightRef.current) {
      return false
    }
    if (!accessToken) {
      setFeedback({ kind: 'error', text: 'Session administrateur requise.' })
      return false
    }

    actionFlightRef.current = true
    setBusy(true)
    setFeedback(null)

    try {
      const sb = stagingAuthReady ? getStagingAdminBrowserClient() : null
      let activeToken = accessToken
      if (sb) {
        const sessionRes = await sb.auth.getSession().catch(() => null)
        if (sessionRes?.data.session?.access_token) {
          activeToken = sessionRes.data.session.access_token
          setAccessToken(activeToken)
        }
      }

      let { res, json } = await executePostWithToken(activeToken, payload)

      if (res.status === 401 && sb) {
        const refreshed = await sb.auth.refreshSession().catch(() => null)
        const nextToken = refreshed?.data.session?.access_token
        if (nextToken && nextToken !== activeToken) {
          activeToken = nextToken
          setAccessToken(activeToken)
          ;({ res, json } = await executePostWithToken(activeToken, payload))
        }
      }

      if (!res.ok || !json.ok || !json.state) {
        const errorMsg = json.error ?? `Opération refusée (HTTP ${res.status}).`
        if (res.status === 401 || (res.status === 403 && json.code && AUTH_FAILURE_CODES.has(json.code))) {
          if (sb) {
            await sb.auth.signOut({ scope: 'local' }).catch(() => undefined)
          }
          clearLocalSessionState(
            res.status === 401
              ? 'Session expirée ou révoquée — veuillez vous reconnecter.'
              : errorMsg,
          )
        } else {
          setFeedback({ kind: 'error', text: errorMsg })
        }
        return false
      }

      setGovernanceState(json.state)
      if (json.extra?.stagingStatus && typeof json.extra.stagingStatus === 'object') {
        setLastStagingReport(json.extra.stagingStatus as Record<string, unknown>)
      }
      if (json.extra?.publicationSimulation && typeof json.extra.publicationSimulation === 'object') {
        setLastPublicationSim(json.extra.publicationSimulation as Record<string, unknown>)
      }
      if (payload.action === 'publish_to_onze_ci' || payload.action === 'rollback_publication') {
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
      setFeedback({ kind: 'success', text: json.message ?? 'Modification enregistrée.' })
      return true
    } catch {
      setFeedback({ kind: 'error', text: 'Erreur réseau lors de la requête vers le back-office.' })
      return false
    } finally {
      actionFlightRef.current = false
      setBusy(false)
    }
  }

  // Unauthenticated or unconfigured fail-closed gate
  if (!governanceState) {
    return (
      <div className="page-shell py-6">
        <section className="section-card liquid-glass max-w-xl mx-auto p-5 sm:p-8 flex flex-col gap-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#0EA652]/12 text-[#0EA652] grid place-items-center shrink-0">
              <ShieldCheck size={22} />
            </div>
            <div className="min-w-0">
              <span className="section-kicker">ONZE CI · CENTRE D&apos;ADMINISTRATION AUTONOME</span>
              <h1 className="section-title text-xl sm:text-2xl mt-0.5">Accès réservé aux administrateurs</h1>
              <p className="text-xs text-[#5C645E] mt-1 leading-relaxed">
                Gestion des identités de clubs, alias dynamiques, propositions d&apos;anomalies, arbitrages des matchs
                et audit complet. Toute opération est vérifiée côté serveur via Supabase Auth (<code>app_metadata.role = &apos;admin&apos;</code>).
              </p>
            </div>
          </div>

          {!stagingAuthReady ? (
            <div className="p-4 rounded-lg border border-[#F27D16]/40 bg-[#F27D16]/10 text-xs text-[#6B3300] flex flex-col gap-2">
              <div className="font-bold flex items-center gap-1.5">
                <Database size={15} className="text-[#F27D16]" />
                <span>
                  {stagingAuthConfig.productionViolation
                    ? 'Configuration refusée : isolation Production / STAGING non respectée'
                    : 'Configuration Auth STAGING dédiée requise pour /administration'}
                </span>
              </div>
              <p>
                Le back-office utilise une session strictement isolée du site public et n&apos;emploie jamais les clés
                publiques de Production. Définissez <code>NEXT_PUBLIC_STAGING_SUPABASE_URL</code> et{' '}
                <code>NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY</code> pointant exclusivement vers{' '}
                <code>{EXPECTED_STAGING_PROJECT_REF}</code> (avec les 4 variables serveur STAGING correspondantes).
              </p>
              {stagingAuthConfig.errors.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] text-[#6B3300]">
                  {stagingAuthConfig.errors.map((errText) => (
                    <li key={errText}>{errText}</li>
                  ))}
                </ul>
              )}
              <div className="text-[11px] font-semibold text-[#003A1F] flex items-center gap-1.5 pt-1">
                <Lock size={12} /> Session isolée · Aucune clé privilégiée navigateur · Aucun fallback Production
              </div>
            </div>
          ) : authChecking ? (
            <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-[#5C645E]" role="status">
              <Loader2 size={20} className="animate-spin text-[#0EA652]" />
              <span>Vérification de la session administrateur…</span>
            </div>
          ) : (
            <form onSubmit={handleSignIn} className="flex flex-col gap-3.5">
              {authError && (
                <div className="p-3 rounded-lg border border-[#E53935]/35 bg-red-50 text-xs text-[#E53935] flex items-start gap-2" role="alert">
                  <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Adresse e-mail administrateur</span>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="admin@onze-ci.ci"
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs">
                <span className="font-semibold text-[#141715]">Mot de passe</span>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[42px] px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-sm"
                />
              </label>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-[#5C645E] flex items-center gap-1">
                  <Lock size={12} /> Contrôle strict app_metadata
                </span>
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-green min-h-[42px] text-xs py-2.5 px-5 justify-center disabled:opacity-50"
                >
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
          <div className="min-w-0">
            <span className="section-kicker">ONZE CI · GOUVERNANCE SPORTIVE AUTONOME · SAISON {governanceState.season}</span>
            <h1 className="standings-hero-title">Administration des données</h1>
            <p className="standings-hero-sub">
              Identités des clubs, alias dynamiques, détection d&apos;anomalies, arbitrage des matchs et journal d&apos;audit.
            </p>
          </div>
          <div className="flex flex-col items-start sm:items-end gap-1.5">
            <div className="text-xs font-semibold text-[#003A1F] flex items-center gap-1.5">
              <Lock size={13} className="shrink-0" />
              <span>
                {governanceState.environmentMode === 'staging_supabase'
                  ? `Supabase STAGING · ${EXPECTED_STAGING_PROJECT_REF} · Zéro écriture Prod`
                  : 'Sandbox local isolé · Aucune écriture STAGING / Prod'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C645E]">
              <span>
                Connecté : <strong className="text-[#141715]">{actorEmail ?? 'Admin'}</strong>
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[rgba(20,23,21,0.16)] bg-white text-[#141715] font-semibold hover:bg-[#F5F7F6]"
              >
                <LogOut size={12} />
                <span>Déconnexion</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {busy && (
        <div
          role="status"
          aria-live="polite"
          className="px-3 py-2 rounded-lg border border-[rgba(20,23,21,0.12)] bg-white text-xs text-[#5C645E] flex items-center gap-2"
        >
          <Loader2 size={14} className="animate-spin text-[#0EA652] shrink-0" />
          <span>Synchronisation avec le serveur de gouvernance en cours…</span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
            feedback.kind === 'success'
              ? 'border-[#0EA652]/35 bg-[#0EA652]/10 text-[#003A1F]'
              : 'border-[#E53935]/35 bg-red-50 text-[#E53935]'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
          )}
          <span className="font-medium break-words">{feedback.text}</span>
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
              className={`shrink-0 whitespace-nowrap min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border ${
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
                className={`w-full min-h-[40px] flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                  active ? 'bg-[#0EA652] text-white' : 'text-[#141715] hover:bg-[#F5F7F6]'
                }`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Icon size={15} className="shrink-0" />
                  <span className="truncate">{item.label}</span>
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
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  type="button"
                  onClick={() => setSection('media')}
                  className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">Médias actifs</div>
                  <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
                    {(governanceState.mediaAssets ?? []).filter((m) => !m.archived).length}
                  </div>
                  <div className="text-[11px] text-[#5C645E] mt-1">Logos, portraits &amp; stades</div>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('standings')}
                  className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">Classement éditorial</div>
                  <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
                    {(governanceState.standings ?? []).length}
                  </div>
                  <div className="text-[11px] text-[#5C645E] mt-1">Lignes suivies</div>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('publication')}
                  className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">Publications</div>
                  <div className="text-2xl font-extrabold font-display text-[#0EA652] mt-1 tabular-nums">
                    {(governanceState.publications ?? []).length}
                  </div>
                  <div className="text-[11px] text-[#5C645E] mt-1 tabular-nums">
                    Cache v{governanceState.cacheVersion ?? 1}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('sources')}
                  className="section-card text-left hover:border-[#0EA652]/40 transition-colors"
                >
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C645E]">Sources registre</div>
                  <div className="text-2xl font-extrabold font-display text-[#141715] mt-1 tabular-nums">
                    {(governanceState.sourceRegistry ?? []).length}
                  </div>
                  <div className="text-[11px] text-[#5C645E] mt-1">GSA actif · SofaScore réf.</div>
                </button>
              </div>
              <OverviewPanel
                state={governanceState}
                onNavigate={setSection}
                onOpenMatchArbitration={(matchId) => {
                  setSelectedMatchId(matchId)
                  setSection('arbitration')
                }}
              />
            </div>
          )}
          {section === 'sources' && (
            <div className="flex flex-col gap-4">
              <SourceRegistrySection sources={governanceState.sourceRegistry ?? []} />
              <SourcesAndAnomaliesPanel
                sources={governanceState.sources}
                recentRuns={governanceState.recentRuns ?? []}
                anomalies={governanceState.anomalies}
                summary={governanceState.summary}
                cadencePolicies={governanceState.cadencePolicies ?? []}
                freshnessSummary={governanceState.freshnessSummary}
                sourceAlerts={governanceState.sourceAlerts ?? []}
                lastDryRunSummary={governanceState.lastDryRunSummary}
                lastStagingReport={lastStagingReport}
                busy={busy}
                onAction={handleGovernanceAction}
              />
            </div>
          )}
          {section === 'clubs' && (
            <div className="flex flex-col gap-4">
              <QuickEditorialForms
                kind="club"
                clubs={governanceState.clubs}
                busy={busy}
                onAction={handleGovernanceAction}
              />
              <ClubsAliasesPanel
                clubs={governanceState.clubs}
                aliases={governanceState.aliases}
                players={governanceState.players}
                auditLogs={governanceState.auditLogs}
                busy={busy}
                onAction={handleGovernanceAction}
              />
            </div>
          )}
          {section === 'players' && (
            <div className="flex flex-col gap-4">
              <QuickEditorialForms
                kind="player"
                clubs={governanceState.clubs}
                busy={busy}
                onAction={handleGovernanceAction}
              />
              <PlayersGovernancePanel
                players={governanceState.players}
                clubs={governanceState.clubs}
                busy={busy}
                onAction={handleGovernanceAction}
              />
            </div>
          )}
          {(section === 'matches' || section === 'arbitration') && (
            <div className="flex flex-col gap-4">
              {section === 'matches' && (
                <QuickEditorialForms
                  kind="match"
                  clubs={governanceState.clubs}
                  busy={busy}
                  onAction={handleGovernanceAction}
                />
              )}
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
            </div>
          )}
          {section === 'standings' && (
            <StandingsManagerPanel
              standings={governanceState.standings ?? []}
              clubs={governanceState.clubs}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'stats' && (
            <StatsManagerPanel
              statsEntries={governanceState.statsEntries ?? []}
              clubs={governanceState.clubs}
              players={governanceState.players}
              standings={governanceState.standings ?? []}
              season={governanceState.season}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'media' && (
            <MediaManagerPanel
              mediaAssets={governanceState.mediaAssets ?? []}
              clubs={governanceState.clubs}
              players={governanceState.players}
              accessToken={accessToken}
              busy={busy}
              onAction={handleGovernanceAction}
              onRefreshState={async () => {
                if (accessToken) {
                  await loadGovernanceState(accessToken)
                }
              }}
            />
          )}
          {section === 'publication' && (
            <PublicationCenterPanel
              state={governanceState}
              lastSimulation={lastPublicationSim}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
          {section === 'audit' && (
            <AuditHistoryPanel
              auditLogs={governanceState.auditLogs}
              environmentMode={governanceState.environmentMode}
            />
          )}
          {section === 'settings' && (
            <SettingsPanel
              settings={governanceState.settings}
              busy={busy}
              onAction={handleGovernanceAction}
            />
          )}
        </main>
      </div>
    </div>
  )
}
