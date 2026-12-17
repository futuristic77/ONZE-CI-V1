import type { GovernanceRepository } from './governance-repository.ts'
import { LocalGovernanceRepository } from './local-governance-repository.ts'
import { SupabaseGovernanceRepository } from './supabase-governance-repository.ts'

export * from './governance-repository.ts'
export * from './local-governance-repository.ts'
export * from './supabase-governance-repository.ts'

export function createGovernanceRepository(
  sourceEnv: NodeJS.ProcessEnv = process.env,
): GovernanceRepository {
  const requested = (sourceEnv.ONZE_GOVERNANCE_BACKEND ?? 'local').trim().toLowerCase()
  if (requested === 'supabase') {
    return new SupabaseGovernanceRepository(sourceEnv)
  }
  return new LocalGovernanceRepository(sourceEnv)
}
