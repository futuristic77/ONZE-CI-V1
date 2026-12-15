import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import tls, { type ConnectionOptions } from 'node:tls'
import { Client } from 'pg'

/**
 * Verified SHA-256 of the public `Supabase Root 2021 CA` PEM certificate
 * (`CN=Supabase Root 2021 CA`, valid 2021-04-28 .. 2031-04-26).
 */
export const SUPABASE_ROOT_2021_CA_SHA256 =
  '700723581420dd1ac98fd7e9ac529f0ef210eadcaf87fc868a3ad7d114c2f3b7'

export const DEFAULT_SUPABASE_CA_REL_PATH = path.join('supabase', 'certs', 'prod-ca-2021.crt')

export interface ParsedPgDsn {
  scheme: string
  user: string
  host: string
  port: number | null
  db: string
  sslMode: string | null
  userinfoBrackets: boolean
}

export interface StagingPgIsolationInfo {
  stagingRef: string | null
  pgHost: string
  pgPort: number
  pgDb: string
  sslModeParam: string | null
  stagingDistinctFromProduction: true
}

export interface StagingPgTlsDiagnostic {
  connected: true
  tlsAuthorized: boolean
  tlsAuthorizationError: string | null
  tlsProtocol: string | null
  tlsCipher: string | null
  peerCommonName: string | null
  peerFingerprint256: string | null
  caSha256Verified: true
  dbOk: boolean
  pgHost: string
  pgPort: number
  pgDb: string
  stagingRef: string | null
}

const INSECURE_SSL_MODES = new Set(['disable', 'allow', 'prefer', 'no-verify'])

export function extractSupabaseProjectRef(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null
  try {
    const parsed = new URL(supabaseUrl.trim())
    const match = parsed.hostname.toLowerCase().match(/^([a-z0-9]{10,})\.supabase\.co$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export function safeParsePgDsn(dsn: string): ParsedPgDsn {
  const raw = dsn.trim()
  const schemeIdx = raw.indexOf('://')
  if (schemeIdx === -1) {
    return {
      scheme: '',
      user: '',
      host: '',
      port: null,
      db: '',
      sslMode: null,
      userinfoBrackets: false,
    }
  }
  const scheme = raw.slice(0, schemeIdx).toLowerCase()
  const rest = raw.slice(schemeIdx + 3)
  const slashIdx = rest.indexOf('/')
  const authority = slashIdx === -1 ? rest : rest.slice(0, slashIdx)
  const pathAndQuery = slashIdx === -1 ? '' : rest.slice(slashIdx + 1)
  const qIdx = pathAndQuery.indexOf('?')
  const pathOnly = qIdx === -1 ? pathAndQuery : pathAndQuery.slice(0, qIdx)
  const queryStr = qIdx === -1 ? '' : pathAndQuery.slice(qIdx + 1)

  let user = ''
  let hostport = authority
  let userinfoBrackets = false
  const atIdx = authority.lastIndexOf('@')
  if (atIdx !== -1) {
    const userinfo = authority.slice(0, atIdx)
    hostport = authority.slice(atIdx + 1)
    const colonIdx = userinfo.indexOf(':')
    user = (colonIdx === -1 ? userinfo : userinfo.slice(0, colonIdx)).toLowerCase()
    userinfoBrackets = userinfo.includes('[') || userinfo.includes(']')
  }

  let host = hostport
  let port: number | null = null
  if (hostport.startsWith('[') && hostport.includes(']')) {
    const closeIdx = hostport.indexOf(']')
    host = hostport.slice(1, closeIdx)
    const tail = hostport.slice(closeIdx + 1)
    if (tail.startsWith(':') && /^\d+$/.test(tail.slice(1))) {
      port = Number(tail.slice(1))
    }
  } else if (hostport.includes(':')) {
    const lastColon = hostport.lastIndexOf(':')
    const maybePort = hostport.slice(lastColon + 1)
    host = hostport.slice(0, lastColon)
    if (/^\d+$/.test(maybePort)) {
      port = Number(maybePort)
    }
  }

  const params = new URLSearchParams(queryStr)
  const sslModeRaw = params.get('sslmode')

  return {
    scheme,
    user,
    host: host.toLowerCase(),
    port,
    db: pathOnly.replace(/^\/+/, ''),
    sslMode: sslModeRaw ? sslModeRaw.toLowerCase() : null,
    userinfoBrackets,
  }
}

/**
 * Remove query parameters such as `sslmode` / `sslrootcert` after verifying they do
 * not request an insecure downgrade so `pg.Client` uses the explicit verified `ssl`
 * object instead of `pg-connection-string` parsing `sslmode=require` loosely.
 */
export function stripSslQueryParams(dsn: string): string {
  const raw = dsn.trim()
  const qIdx = raw.indexOf('?')
  if (qIdx === -1) return raw
  const base = raw.slice(0, qIdx)
  const params = new URLSearchParams(raw.slice(qIdx + 1))
  params.delete('sslmode')
  params.delete('sslrootcert')
  params.delete('sslcert')
  params.delete('sslkey')
  const remaining = params.toString()
  return remaining ? `${base}?${remaining}` : base
}

export function assertStrictStagingPgIsolation(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): StagingPgIsolationInfo {
  const dsn = (sourceEnv.STAGING_PG_DSN ?? '').trim()
  const stagingUrl = (sourceEnv.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const stagingSvcKey = (sourceEnv.STAGING_SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const stagingPubKey = (sourceEnv.STAGING_SUPABASE_PUBLISHABLE_KEY ?? '').trim()

  const prodUrls = new Set(
    [sourceEnv.SUPABASE_URL, sourceEnv.NEXT_PUBLIC_SUPABASE_URL]
      .map((u) => (u ?? '').trim().replace(/\/+$/, ''))
      .filter(Boolean),
  )
  const prodSvcKey = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  const prodPubKey = (sourceEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
  const prodRefs = new Set(
    [...prodUrls]
      .map((u) => extractSupabaseProjectRef(u))
      .filter((ref): ref is string => Boolean(ref)),
  )

  if (!dsn) {
    throw new Error('STAGING_PG_DSN is not configured.')
  }

  const parsed = safeParsePgDsn(dsn)
  if (!['postgres', 'postgresql'].includes(parsed.scheme) || !parsed.host) {
    throw new Error('STAGING_PG_DSN must be a valid postgresql:// or postgres:// URI with hostname.')
  }
  if (parsed.userinfoBrackets) {
    throw new Error(
      "STAGING_PG_DSN contains unencoded '[' or ']' in credentials.",
    )
  }
  if (parsed.sslMode && INSECURE_SSL_MODES.has(parsed.sslMode)) {
    throw new Error(
      `Insecure STAGING_PG_DSN sslmode='${parsed.sslMode}' is refused; strict TLS verification is mandatory.`,
    )
  }

  for (const prodRef of prodRefs) {
    if (parsed.host.includes(prodRef) || parsed.user.includes(prodRef)) {
      throw new Error('STAGING_PG_DSN references the Production Supabase project — refused.')
    }
  }

  if (stagingUrl && prodUrls.has(stagingUrl)) {
    throw new Error('STAGING_SUPABASE_URL matches Production URL — refused.')
  }
  const stagingRef = stagingUrl ? extractSupabaseProjectRef(stagingUrl) : null
  if (stagingRef && prodRefs.has(stagingRef)) {
    throw new Error('STAGING_SUPABASE_URL project ref matches Production — refused.')
  }
  if (stagingSvcKey && prodSvcKey && stagingSvcKey === prodSvcKey) {
    throw new Error('STAGING_SUPABASE_SERVICE_ROLE_KEY matches Production service key — refused.')
  }
  if (stagingPubKey && prodPubKey && stagingPubKey === prodPubKey) {
    throw new Error('STAGING_SUPABASE_PUBLISHABLE_KEY matches Production publishable key — refused.')
  }

  if (stagingRef) {
    if (parsed.host.endsWith('.pooler.supabase.com')) {
      if (!parsed.user.endsWith(`.${stagingRef}`)) {
        throw new Error(
          `STAGING_PG_DSN pooler user does not match STAGING project ref '${stagingRef}' — refused.`,
        )
      }
    } else if (parsed.host.endsWith('.supabase.co')) {
      if (!parsed.host.includes(`.${stagingRef}.`)) {
        throw new Error(
          `STAGING_PG_DSN direct host does not match STAGING project ref '${stagingRef}' — refused.`,
        )
      }
    }
  }

  return {
    stagingRef,
    pgHost: parsed.host,
    pgPort: parsed.port ?? 5432,
    pgDb: parsed.db || 'postgres',
    sslModeParam: parsed.sslMode,
    stagingDistinctFromProduction: true,
  }
}

export function resolveSupabaseRootCaPath(customPath?: string): string {
  if (customPath) return customPath
  return path.resolve(process.cwd(), DEFAULT_SUPABASE_CA_REL_PATH)
}

export function loadVerifiedSupabaseRootCa(
  customPath?: string,
  expectedSha256: string = SUPABASE_ROOT_2021_CA_SHA256,
): string {
  const caPath = resolveSupabaseRootCaPath(customPath)
  if (!fs.existsSync(caPath)) {
    throw new Error(`Supabase Root CA file not found at ${caPath}; refusing insecure fallback.`)
  }
  const pemBytes = fs.readFileSync(caPath)
  const actualSha256 = crypto.createHash('sha256').update(pemBytes).digest('hex')
  if (actualSha256 !== expectedSha256) {
    throw new Error(
      `Supabase Root CA SHA-256 mismatch at ${caPath} (expected ${expectedSha256}, got ${actualSha256}).`,
    )
  }
  const pem = pemBytes.toString('utf-8')
  if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
    throw new Error(`Supabase Root CA at ${caPath} does not contain a valid PEM certificate.`)
  }
  return pem
}

export function buildStrictStagingPgSslConfig(
  pgHost: string,
  customCaPath?: string,
): ConnectionOptions {
  const rootCaPem = loadVerifiedSupabaseRootCa(customCaPath)
  return {
    rejectUnauthorized: true,
    ca: [rootCaPem],
    servername: pgHost,
    minVersion: 'TLSv1.2',
    checkServerIdentity: tls.checkServerIdentity,
  }
}

export function createStagingPgClient(
  applicationName = 'onze-ci-staging-pg',
  sourceEnv: NodeJS.ProcessEnv = process.env,
  customCaPath?: string,
): { client: Client; isolation: StagingPgIsolationInfo } {
  const isolation = assertStrictStagingPgIsolation(sourceEnv)
  const rawDsn = (sourceEnv.STAGING_PG_DSN ?? '').trim()
  const sanitizedDsn = stripSslQueryParams(rawDsn)
  const ssl = buildStrictStagingPgSslConfig(isolation.pgHost, customCaPath)

  const client = new Client({
    connectionString: sanitizedDsn,
    ssl,
    application_name: applicationName,
    connectionTimeoutMillis: 15_000,
    query_timeout: 30_000,
  })
  return { client, isolation }
}

export async function verifyStagingPgTlsConnection(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  customCaPath?: string,
): Promise<StagingPgTlsDiagnostic> {
  const { client, isolation } = createStagingPgClient('onze-ci-tls-verify', sourceEnv, customCaPath)
  await client.connect()
  try {
    const stream = (client as unknown as { connection?: { stream?: tls.TLSSocket } }).connection?.stream
    const tlsAuthorized = Boolean(stream?.authorized)
    const tlsAuthorizationError = stream?.authorizationError ? String(stream.authorizationError) : null
    const tlsProtocol = typeof stream?.getProtocol === 'function' ? stream.getProtocol() : null
    const cipherObj = typeof stream?.getCipher === 'function' ? stream.getCipher() : null
    const peerCert = typeof stream?.getPeerCertificate === 'function' ? stream.getPeerCertificate(false) : null

    if (!tlsAuthorized) {
      throw new Error(
        `Strict TLS verification failed (${tlsAuthorizationError ?? 'socket not authorized'}).`,
      )
    }

    const res = await client.query<{ ok: number }>('SELECT 1 AS ok')
    return {
      connected: true,
      tlsAuthorized,
      tlsAuthorizationError,
      tlsProtocol,
      tlsCipher: cipherObj?.name ?? null,
      peerCommonName: typeof peerCert?.subject?.CN === 'string' ? peerCert.subject.CN : Array.isArray(peerCert?.subject?.CN) ? peerCert.subject.CN[0] ?? null : null,
      peerFingerprint256: peerCert?.fingerprint256 ?? null,
      caSha256Verified: true,
      dbOk: res.rows[0]?.ok === 1,
      pgHost: isolation.pgHost,
      pgPort: isolation.pgPort,
      pgDb: isolation.pgDb,
      stagingRef: isolation.stagingRef,
    }
  } finally {
    await client.end().catch(() => {})
  }
}
