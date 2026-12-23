#!/usr/bin/env node
/**
 * ONZE CI — Bootstrap sécurisé à usage unique du premier administrateur Supabase STAGING.
 * - Lit EXCLUSIVEMENT STAGING_SUPABASE_URL, STAGING_SUPABASE_SERVICE_ROLE_KEY,
 *   STAGING_ADMIN_EMAIL et STAGING_ADMIN_PASSWORD.
 * - Refuse absolument toute cible Production (nbstkcvovldxjqddvrvn) ou hors STAGING (rolpapzbszmfdhrfqkfy).
 * - Limité strictement au PREMIER administrateur : se ferme automatiquement dès qu'un admin existe.
 * - Utilise l'API Admin officielle Supabase Auth (jamais de SQL direct sur auth.users).
 * - Affecte role='admin' et roles=['admin'] dans app_metadata (jamais user_metadata).
 * - Ne journalise JAMAIS le mot de passe ni la clé secrète.
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export const EXPECTED_STAGING_REF = 'rolpapzbszmfdhrfqkfy'
export const FORBIDDEN_PROD_REF = 'nbstkcvovldxjqddvrvn'

export function isAdminUserRecord(user) {
  const appMeta = user?.app_metadata
  if (!appMeta || typeof appMeta !== 'object') return false
  return appMeta.role === 'admin' || (Array.isArray(appMeta.roles) && appMeta.roles.includes('admin'))
}

export async function bootstrapFirstStagingAdmin(
  sourceEnv = process.env,
  options = {},
) {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init))
  const allowLocalMockOrigin = options.allowLocalMockOrigin === true

  const supabaseUrl = (sourceEnv.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const serviceRoleKey = (sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const adminEmail = (sourceEnv.STAGING_ADMIN_EMAIL ?? '').trim().toLowerCase()
  const adminPassword = sourceEnv.STAGING_ADMIN_PASSWORD ?? ''

  const missing = []
  if (!supabaseUrl) missing.push('STAGING_SUPABASE_URL')
  if (!serviceRoleKey) missing.push('STAGING_SUPABASE_SERVICE_ROLE_KEY')
  if (!adminEmail) missing.push('STAGING_ADMIN_EMAIL')
  if (!adminPassword) missing.push('STAGING_ADMIN_PASSWORD')

  if (missing.length > 0) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_VARIABLES',
      error: `Variables manquantes : ${missing.join(', ')}. Aucun compte créé.`,
    }
  }

  let parsedUrl
  try {
    parsedUrl = new URL(supabaseUrl)
  } catch {
    return { ok: false, status: 400, code: 'INVALID_URL', error: 'STAGING_SUPABASE_URL invalide.' }
  }

  const isLoopback = parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost'
  if (parsedUrl.protocol !== 'https:' && !(allowLocalMockOrigin && isLoopback)) {
    return { ok: false, status: 400, code: 'HTTPS_REQUIRED', error: 'STAGING_SUPABASE_URL doit utiliser HTTPS.' }
  }

  const hostRef = parsedUrl.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)?.[1] ?? null
  if (hostRef === FORBIDDEN_PROD_REF || supabaseUrl.includes(FORBIDDEN_PROD_REF)) {
    return { ok: false, status: 403, code: 'PRODUCTION_REFUSED', error: 'Refus absolu : cible Production interdite.' }
  }
  if (!allowLocalMockOrigin && hostRef !== EXPECTED_STAGING_REF) {
    return {
      ok: false,
      status: 403,
      code: 'UNEXPECTED_PROJECT_REF',
      error: `Projet STAGING inattendu (${hostRef ?? 'inconnu'}) : seul ${EXPECTED_STAGING_REF} est autorisé.`,
    }
  }

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adminEmail)) {
    return { ok: false, status: 400, code: 'INVALID_EMAIL', error: 'STAGING_ADMIN_EMAIL invalide.' }
  }
  const emailLocal = adminEmail.split('@', 1)[0] ?? ''
  if (adminPassword.length < 12) {
    return {
      ok: false,
      status: 400,
      code: 'WEAK_PASSWORD',
      error: 'STAGING_ADMIN_PASSWORD doit contenir au moins 12 caractères.',
    }
  }
  if (emailLocal.length >= 4 && adminPassword.toLowerCase() === emailLocal) {
    return {
      ok: false,
      status: 400,
      code: 'WEAK_PASSWORD',
      error: 'STAGING_ADMIN_PASSWORD ne doit pas être identique à l’identifiant e-mail.',
    }
  }

  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  }

  // Paginated scan of ALL Auth users on STAGING so bootstrap auto-closes reliably once 1 admin exists.
  const allUsers = []
  for (let page = 1; page <= 20; page += 1) {
    const res = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users?page=${page}&per_page=100`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: 'AUTH_ADMIN_LIST_FAILED',
        error: `Échec lecture /auth/v1/admin/users (HTTP ${res.status}).`,
      }
    }
    const body = await res.json()
    const users = Array.isArray(body?.users) ? body.users : []
    allUsers.push(...users)
    if (users.length < 100) break
  }

  const existingAdmins = allUsers.filter(isAdminUserRecord)
  const matchingUser = allUsers.find((u) => String(u.email ?? '').toLowerCase() === adminEmail)

  // Auto-closure lock: never allow creating/promoting a 2nd admin through bootstrap.
  if (existingAdmins.length > 0) {
    if (matchingUser && isAdminUserRecord(matchingUser) && existingAdmins.length === 1) {
      return {
        ok: true,
        status: 200,
        code: 'already_initialized_bootstrap_closed',
        bootstrapClosed: true,
        projectRef: EXPECTED_STAGING_REF,
        appRole: 'admin',
        adminCount: existingAdmins.length,
      }
    }
    return {
      ok: false,
      status: 409,
      code: 'BOOTSTRAP_CLOSED_ADMIN_EXISTS',
      bootstrapClosed: true,
      adminCount: existingAdmins.length,
      error:
        'Bootstrap fermé automatiquement : un premier administrateur existe déjà sur STAGING. Aucune création ou élévation supplémentaire autorisée par ce script.',
    }
  }

  if (matchingUser) {
    const appMeta = matchingUser.app_metadata ?? {}
    const updRes = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(matchingUser.id)}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        app_metadata: { ...appMeta, role: 'admin', roles: ['admin'] },
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!updRes.ok) {
      return {
        ok: false,
        status: updRes.status,
        code: 'PROMOTE_FAILED',
        error: `Échec mise à jour app_metadata.role (HTTP ${updRes.status}).`,
      }
    }
    const updated = await updRes.json()
    if (!isAdminUserRecord(updated)) {
      return {
        ok: false,
        status: 500,
        code: 'VERIFY_ROLE_FAILED',
        error: 'Vérification post-mise à jour échouée : app_metadata.role != admin.',
      }
    }
    return {
      ok: true,
      status: 200,
      code: 'promoted_first_admin_and_closed',
      bootstrapClosed: true,
      projectRef: EXPECTED_STAGING_REF,
      appRole: 'admin',
    }
  }

  const createRes = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: adminEmail,
      password: adminPassword,
      email_confirm: true,
      app_metadata: { role: 'admin', roles: ['admin'] },
    }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!createRes.ok) {
    return {
      ok: false,
      status: createRes.status,
      code: 'CREATE_ADMIN_FAILED',
      error: `Échec création du premier compte admin STAGING (HTTP ${createRes.status}).`,
    }
  }
  const created = await createRes.json()
  if (!created?.id || !isAdminUserRecord(created)) {
    return {
      ok: false,
      status: 500,
      code: 'CREATE_ROLE_UNVERIFIED',
      error: 'Création retournée sans confirmation app_metadata.role = "admin".',
    }
  }

  // Independent read-back check via GET /auth/v1/admin/users/{id}
  const verifyRes = await fetchImpl(`${supabaseUrl}/auth/v1/admin/users/${encodeURIComponent(created.id)}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(10_000),
  })
  if (!verifyRes.ok) {
    return {
      ok: false,
      status: verifyRes.status,
      code: 'VERIFY_GET_FAILED',
      error: `Échec vérification du compte créé (HTTP ${verifyRes.status}).`,
    }
  }
  const verifiedUser = await verifyRes.json()
  if (!isAdminUserRecord(verifiedUser)) {
    return {
      ok: false,
      status: 500,
      code: 'VERIFY_FINAL_ROLE_MISSING',
      error: 'Vérification finale échouée : app_metadata.role absent.',
    }
  }

  return {
    ok: true,
    status: 201,
    code: 'created_first_admin_and_closed',
    bootstrapClosed: true,
    projectRef: EXPECTED_STAGING_REF,
    appRole: 'admin',
    emailConfirmed: Boolean(verifiedUser.email_confirmed_at),
  }
}

const isCliEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (isCliEntry) {
  bootstrapFirstStagingAdmin(process.env)
    .then((result) => {
      if (!result.ok) {
        console.error(`[bootstrap-staging-admin] ERROR (${result.code}): ${result.error}`)
        process.exit(1)
      }
      console.log(JSON.stringify(result))
    })
    .catch((err) => {
      console.error(`[bootstrap-staging-admin] ERROR: ${err instanceof Error ? err.message : 'Erreur inattendue.'}`)
      process.exit(1)
    })
}
