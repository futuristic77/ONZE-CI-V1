import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const violations = []

function walkFiles(dirPath) {
  const out = []
  if (!fs.existsSync(dirPath)) return out
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.output' || entry.name === 'dist') continue
    const full = path.join(dirPath, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkFiles(full))
    } else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function rel(fullPath) {
  return path.relative(ROOT, fullPath).replace(/\\/g, '/')
}

function report(rule, filePath, detail) {
  violations.push(`[${rule}] ${rel(filePath)}: ${detail}`)
}

// 1. Browser components & browser Supabase clients must never read server secrets or process.env.
const browserDirs = [
  path.join(ROOT, 'src/components'),
  path.join(ROOT, 'src/lib/supabase'),
]
const forbiddenServerEnvTokens = [
  'STAGING_PG_DSN',
  'STAGING_SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'ONZE_INTERNAL_COLLECTOR_TOKEN',
  'process.env.',
  'process.env[',
]

for (const dir of browserDirs) {
  for (const file of walkFiles(dir)) {
    const content = fs.readFileSync(file, 'utf-8')
    for (const token of forbiddenServerEnvTokens) {
      if (content.includes(token)) {
        report('NO_SERVER_ENV_IN_BROWSER', file, `forbidden token "${token}" detected`)
      }
    }
    // Check for accidental exposure of service_role outside explicit rejection guards and benign server-only notice copy.
    const r = rel(file)
    if (r === 'src/lib/supabase/staging-admin-client.ts') {
      if (!content.includes("payload.role === 'service_role'")) {
        report('STAGING_CLIENT_GUARD_MISSING', file, 'missing service_role rejection check')
      }
    } else if (content.includes('service_role')) {
      const lines = content.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (!line.includes('service_role')) continue
        const isBenignUiNotice =
          r === 'src/components/admin/anomalies-players-sources-audit.tsx' &&
          line.includes('jamais exposée dans le navigateur')
        if (!isBenignUiNotice) {
          report('NO_SERVICE_ROLE_IN_BROWSER', file, `line ${i + 1}: unexpected reference to "service_role" in browser module`)
        }
      }
    }
  }
}

// 2. No hardcoded sb_secret_ keys anywhere inside src/.
for (const file of walkFiles(path.join(ROOT, 'src'))) {
  const content = fs.readFileSync(file, 'utf-8')
  const match = /sb_secret_[A-Za-z0-9_-]{8,}/.exec(content)
  if (match) {
    report('NO_HARDCODED_SECRET_KEY', file, 'hardcoded sb_secret_* pattern detected')
  }
}

// 3. Server admin-auth must check app_metadata only (never authorize via user_metadata).
const adminAuthPath = path.join(ROOT, 'src/lib/server/admin-auth.ts')
if (fs.existsSync(adminAuthPath)) {
  const content = fs.readFileSync(adminAuthPath, 'utf-8')
  const lines = content.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue
    if (/user_metadata\s*(\?\.|\.)/.test(line) || /user_metadata\s*\[/.test(line)) {
      report('NO_USER_METADATA_AUTH', adminAuthPath, `line ${i + 1} reads user_metadata for authorization`)
    }
  }
  if (!content.includes('app_metadata?.role') || !content.includes('precheckBearerJwtForStaging')) {
    report('ADMIN_AUTH_INVARIANTS', adminAuthPath, 'missing strict app_metadata or JWT precheck guard')
  }
} else {
  report('ADMIN_AUTH_MISSING', adminAuthPath, 'src/lib/server/admin-auth.ts not found')
}

// 4. Isolated STAGING admin browser client invariants (no fallback to NEXT_PUBLIC_SUPABASE_URL).
const stagingClientPath = path.join(ROOT, 'src/lib/supabase/staging-admin-client.ts')
if (fs.existsSync(stagingClientPath)) {
  const content = fs.readFileSync(stagingClientPath, 'utf-8')
  if (!content.includes("STAGING_ADMIN_STORAGE_KEY = 'onze-ci-admin-staging-auth'")) {
    report('STAGING_STORAGE_KEY', stagingClientPath, 'missing isolated storageKey onze-ci-admin-staging-auth')
  }
  if (!content.includes('detectSessionInUrl: false')) {
    report('STAGING_DETECT_SESSION', stagingClientPath, 'detectSessionInUrl must be false')
  }
  if (/NEXT_PUBLIC_STAGING_SUPABASE_URL\s*(\|\||\?\?)\s*.*NEXT_PUBLIC_SUPABASE_URL/.test(content)) {
    report('NO_STAGING_TO_PUBLIC_FALLBACK', stagingClientPath, 'STAGING URL must never fall back to public URL')
  }
  if (/NEXT_PUBLIC_STAGING_SUPABASE_PUBLISHABLE_KEY\s*(\|\||\?\?)\s*.*NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/.test(content)) {
    report('NO_STAGING_KEY_FALLBACK', stagingClientPath, 'STAGING key must never fall back to public key')
  }
} else {
  report('STAGING_CLIENT_MISSING', stagingClientPath, 'src/lib/supabase/staging-admin-client.ts not found')
}

// 5. Admin workspace must import staging-admin-client, never public supabase client.
const adminWorkspacePath = path.join(ROOT, 'src/components/admin/admin-workspace.tsx')
if (fs.existsSync(adminWorkspacePath)) {
  const content = fs.readFileSync(adminWorkspacePath, 'utf-8')
  if (content.includes("supabase/client'")) {
    report('ADMIN_NO_PUBLIC_CLIENT', adminWorkspacePath, 'AdminWorkspace must not import public supabase/client')
  }
  if (!content.includes('staging-admin-client')) {
    report('ADMIN_REQUIRES_STAGING_CLIENT', adminWorkspacePath, 'AdminWorkspace must use staging-admin-client')
  }
}

if (violations.length > 0) {
  console.error('Security boundary lint FAILED:')
  for (const v of violations) {
    console.error(`  - ${v}`)
  }
  process.exit(1)
}

console.log('Security boundary lint OK (0 violations).')
