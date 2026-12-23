import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const EXPECTED_STAGING_PROJECT_REF = 'rolpapzbszmfdhrfqkfy'
export const FORBIDDEN_PRODUCTION_PROJECT_REF = 'nbstkcvovldxjqddvrvn'
export const STAGING_ADMIN_STORAGE_KEY = 'onze-ci-admin-staging-auth'

export interface StagingAdminBrowserConfigResult {
  ok: boolean
  url: string | null
  publishableKey: string | null
  projectRef: string | null
  missing: string[]
  errors: string[]
  productionViolation: boolean
}

export interface StagingAdminBrowserEnvInput {
  NEXT_PUBLIC_STAGING_SUPABASE_URL?: string
  NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY?: string
  // Optional public client values passed solely for anti-collision checking (never used as fallback!).
  NEXT_PUBLIC_SUPABASE_URL?: string
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string
}

function decodeJwtPayloadUnsafe(token: string): Record<string, unknown> | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const raw =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf-8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function extractSupabaseProjectRef(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl.trim())
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

/**
 * Pure, testable validator for the `/administration` browser Auth client.
 * - Uses EXCLUSIVELY `NEXT_PUBLIC_STAGING_SUPABASE_URL` and `NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY`.
 * - NEVER falls back to `NEXT_PUBLIC_SUPABASE_*` (public/Production client).
 * - Rejects Production project ref (`nbstkcvovldxjqddvrvn`), unexpected refs, non-HTTPS URLs,
 *   and accidental `service_role` / `sb_secret_*` privileged keys.
 */
export function resolveStagingAdminBrowserConfig(
  env: StagingAdminBrowserEnvInput,
): StagingAdminBrowserConfigResult {
  const missing: string[] = []
  const errors: string[] = []
  let productionViolation = false

  const rawUrl = (env.NEXT_PUBLIC_STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const rawKey = (env.NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()

  if (!rawUrl) missing.push('NEXT_PUBLIC_STAGING_SUPABASE_URL')
  if (!rawKey) missing.push('NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY')

  for (const key of missing) {
    errors.push(`Variable navigateur STAGING manquante : ${key}.`)
  }

  let projectRef: string | null = null
  if (rawUrl) {
    let parsed: URL | null = null
    try {
      parsed = new URL(rawUrl)
    } catch {
      errors.push('NEXT_PUBLIC_STAGING_SUPABASE_URL invalide (URL mal formée).')
    }

    if (parsed) {
      if (parsed.protocol !== 'https:') {
        errors.push('NEXT_PUBLIC_STAGING_SUPABASE_URL doit utiliser HTTPS.')
      }
      const refMatch = parsed.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)
      if (!refMatch) {
        errors.push('NEXT_PUBLIC_STAGING_SUPABASE_URL doit cibler un projet *.supabase.co STAGING autorisé.')
      } else {
        projectRef = refMatch[1]
        if (projectRef === FORBIDDEN_PRODUCTION_PROJECT_REF) {
          productionViolation = true
          errors.push('Refus absolu : la configuration navigateur admin cible le projet Production interdit.')
        } else if (projectRef !== EXPECTED_STAGING_PROJECT_REF) {
          errors.push(
            `Projet STAGING inattendu (${projectRef}) : seul ${EXPECTED_STAGING_PROJECT_REF} est autorisé pour /administration.`,
          )
        }
      }
    }
  }

  // Anti-collision cross-check against public/Production browser vars (never used as fallback).
  const publicUrl = (env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const publicRef = extractSupabaseProjectRef(publicUrl)
  if (rawUrl && publicUrl && rawUrl === publicUrl) {
    productionViolation = true
    errors.push('Refus absolu : NEXT_PUBLIC_STAGING_SUPABASE_URL est identique à NEXT_PUBLIC_SUPABASE_URL.')
  }
  if (projectRef && publicRef && projectRef === publicRef) {
    productionViolation = true
    errors.push('Refus absolu : la référence projet admin STAGING correspond au client public.')
  }

  const publicKey = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  if (rawKey && publicKey && rawKey === publicKey) {
    productionViolation = true
    errors.push('Refus absolu : la clé publishable STAGING est identique à la clé publique.')
  }

  // Defense-in-depth: refuse accidental privileged key exposure in browser config.
  if (rawKey) {
    if (rawKey.startsWith('sb_secret_')) {
      errors.push('Refus absolu : une clé secrète sb_secret_* ne peut jamais être exposée dans le navigateur.')
    }
    const payload = decodeJwtPayloadUnsafe(rawKey)
    if (payload) {
      if (payload.role === 'service_role') {
        errors.push('Refus absolu : une clé service_role ne peut jamais être exposée dans le navigateur.')
      }
      if (typeof payload.ref === 'string') {
        if (payload.ref === FORBIDDEN_PRODUCTION_PROJECT_REF) {
          productionViolation = true
          errors.push('Refus absolu : la clé navigateur admin appartient au projet Production interdit.')
        } else if (payload.ref !== EXPECTED_STAGING_PROJECT_REF) {
          errors.push(`La clé navigateur admin référence un autre projet (${payload.ref}).`)
        }
      }
    }
  }

  const ok = missing.length === 0 && errors.length === 0
  return {
    ok,
    url: ok ? rawUrl : null,
    publishableKey: ok ? rawKey : null,
    projectRef,
    missing,
    errors,
    productionViolation,
  }
}

export function getStagingAdminBrowserEnv(): StagingAdminBrowserEnvInput {
  return {
    NEXT_PUBLIC_STAGING_SUPABASE_URL: import.meta.env.NEXT_PUBLIC_STAGING_SUPABASE_URL,
    NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY: import.meta.env.NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_SUPABASE_URL: import.meta.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  }
}

export function isStagingAdminAuthConfigured(): boolean {
  return resolveStagingAdminBrowserConfig(getStagingAdminBrowserEnv()).ok
}

let stagingAdminBrowserClient: SupabaseClient | undefined

/**
 * Returns the isolated Supabase Auth client dedicated exclusively to `/administration`.
 * Uses a separate `storageKey` (`onze-ci-admin-staging-auth`) and `detectSessionInUrl: false`
 * so admin STAGING sessions never leak into or share state with public site sessions.
 */
export function getStagingAdminBrowserClient(): SupabaseClient {
  if (typeof window === 'undefined') {
    throw new Error('Le client d’authentification STAGING administrateur ne peut être utilisé que dans le navigateur.')
  }

  const config = resolveStagingAdminBrowserConfig(getStagingAdminBrowserEnv())
  if (!config.ok || !config.url || !config.publishableKey) {
    throw new Error(
      config.errors[0] ??
        'Configuration STAGING administrateur absente : NEXT_PUBLIC_STAGING_SUPABASE_URL et NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY sont requises.',
    )
  }

  stagingAdminBrowserClient ??= createClient(config.url, config.publishableKey, {
    auth: {
      storageKey: STAGING_ADMIN_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })

  return stagingAdminBrowserClient
}

export function resetStagingAdminBrowserClientForTests(): void {
  stagingAdminBrowserClient = undefined
}
