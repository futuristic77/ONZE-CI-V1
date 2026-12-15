export interface SupabaseAuthUserResponse {
  id?: string
  app_metadata?: {
    role?: unknown
    roles?: unknown
  }
  user_metadata?: Record<string, unknown>
}

/**
 * Verifies a Supabase Auth Bearer access token against `${SUPABASE_URL}/auth/v1/user`
 * and checks admin authorization strictly from server-controlled `app_metadata`
 * (never client-editable `user_metadata`). Fail-closed on any missing config, network error,
 * expired/invalid token, or non-admin role.
 */
export async function verifySupabaseAdminRequest(
  request: Request,
  sourceEnv: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const supabaseUrl = (sourceEnv.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const serviceRoleKey = (sourceEnv.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()
  if (!supabaseUrl || !serviceRoleKey) {
    return false
  }

  const authHeader = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim())
  if (!match) {
    return false
  }
  const accessToken = match[1]

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) {
      return false
    }
    const user = (await res.json()) as SupabaseAuthUserResponse
    if (!user?.id) {
      return false
    }
    // Strictly inspect server-controlled `app_metadata`; NEVER trust `user_metadata`.
    const appRole = user.app_metadata?.role
    const appRoles = Array.isArray(user.app_metadata?.roles) ? user.app_metadata.roles : []
    return appRole === 'admin' || appRoles.includes('admin')
  } catch {
    return false
  }
}
