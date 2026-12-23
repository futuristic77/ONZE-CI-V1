import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  EXPECTED_STAGING_PROJECT_REF,
  FORBIDDEN_PRODUCTION_PROJECT_REF,
  authenticateSupabaseAdminRequest,
  precheckBearerJwtForStaging,
} from '../../src/lib/server/admin-auth.ts'
import {
  GovernanceError,
  executeAdminGovernanceActionWithRepo,
  getAdminGovernanceStateWithRepo,
} from '../../src/lib/server/governance/governance-service.ts'
import { SandboxGovernanceRepository } from '../../src/lib/server/governance/sandbox-repository.ts'
import { StagingSupabaseGovernanceRepository } from '../../src/lib/server/governance/staging-repository.ts'

function encodeJwt(payload) {
  const b64 = (obj) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.signature`
}

const TEST_ENV = {
  STAGING_PG_DSN: `postgresql://postgres.${EXPECTED_STAGING_PROJECT_REF}:secret@aws-0-eu.pooler.supabase.com:6543/postgres?sslmode=require`,
  STAGING_SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
  STAGING_SUPABASE_SERVICE_ROLE_KEY: 'staging_service_key_test_123456',
  STAGING_SUPABASE_PUBLISHABLE_KEY: 'staging_pub_key_test_123456',
  ONZE_ADMIN_USE_ATOMIC_RPCS: '1',
}

const ADMIN_ACTOR = {
  id: '00000000-0000-0000-0000-000000000327',
  email: 'admin-audit@onze-ci.ci',
  role: 'admin',
}

test('Phase 3.27 auth invariants: expired JWT, Production JWT, service_role JWT, and missing bearer fail closed', async () => {
  const stUrl = `https://${EXPECTED_STAGING_PROJECT_REF}.supabase.co`
  const nowSec = 1_800_000_000

  const expiredErr = precheckBearerJwtForStaging(
    encodeJwt({
      iss: `${stUrl}/auth/v1`,
      ref: EXPECTED_STAGING_PROJECT_REF,
      exp: nowSec - 60,
      role: 'authenticated',
    }),
    stUrl,
    { nowEpochSeconds: nowSec },
  )
  assert.equal(expiredErr?.status, 401)
  assert.equal(expiredErr?.code, 'JWT_EXPIRED')

  const prodErr = precheckBearerJwtForStaging(
    encodeJwt({
      iss: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co/auth/v1`,
      ref: FORBIDDEN_PRODUCTION_PROJECT_REF,
      exp: nowSec + 3600,
      role: 'authenticated',
    }),
    stUrl,
    { nowEpochSeconds: nowSec },
  )
  assert.equal(prodErr?.status, 403)
  assert.equal(prodErr?.code, 'PRODUCTION_JWT_REFUSED')

  const svcErr = precheckBearerJwtForStaging(
    encodeJwt({
      iss: `${stUrl}/auth/v1`,
      ref: EXPECTED_STAGING_PROJECT_REF,
      exp: nowSec + 3600,
      role: 'service_role',
    }),
    stUrl,
    { nowEpochSeconds: nowSec },
  )
  assert.equal(svcErr?.status, 403)
  assert.equal(svcErr?.code, 'SERVICE_ROLE_TOKEN_FORBIDDEN')

  const noHeader = await authenticateSupabaseAdminRequest(new Request('http://localhost/api/admin/governance'), TEST_ENV)
  assert.equal(noHeader.ok, false)
  assert.equal(noHeader.status, 401)
})

test('Phase 3.27 club metadata editing preserves immutable canonicalSlug, blocks collisions, and writes audit entry', async () => {
  const tmpPath = path.join(os.tmpdir(), `onze-327-club-${Date.now()}.json`)
  try {
    const repo = new SandboxGovernanceRepository({ ONZE_ADMIN_GOVERNANCE_PATH: tmpPath })
    const initial = await getAdminGovernanceStateWithRepo(repo)
    const sol = initial.clubs.find((c) => c.canonicalSlug === 'sol-fc')
    assert.ok(sol)

    // Attempt invalid short justification -> 400
    await assert.rejects(
      () =>
        executeAdminGovernanceActionWithRepo(
          repo,
          {
            action: 'update_club_identity',
            canonicalSlug: 'sol-fc',
            officialName: 'SOL FC Abobo',
            shortName: 'SOL',
            city: 'Abobo',
            stadium: 'Stade Robert-Champroux',
            justification: 'ok',
          },
          ADMIN_ACTOR,
        ),
      (err) => err instanceof GovernanceError && err.statusCode === 400,
    )

    // Attempt duplicate officialName colliding with ASEC Mimosas -> 409
    await assert.rejects(
      () =>
        executeAdminGovernanceActionWithRepo(
          repo,
          {
            action: 'update_club_identity',
            canonicalSlug: 'sol-fc',
            officialName: 'ASEC Mimosas',
            shortName: 'SOL',
            city: 'Abidjan',
            stadium: 'Stade Félix Houphouët-Boigny',
            justification: 'Test collision nom officiel club existant',
          },
          ADMIN_ACTOR,
        ),
      (err) => err instanceof GovernanceError && err.statusCode === 409,
    )

    // Valid authorized metadata update
    const updated = await executeAdminGovernanceActionWithRepo(
      repo,
      {
        action: 'update_club_identity',
        canonicalSlug: 'sol-fc',
        officialName: 'SOL FC d’Abobo',
        shortName: 'SOL',
        city: 'Abobo, Abidjan',
        stadium: 'Stade Robert-Champroux',
        justification: 'Mise à jour éditoriale autorisée du libellé stade et ville',
      },
      ADMIN_ACTOR,
    )
    const solAfter = updated.state.clubs.find((c) => c.canonicalSlug === 'sol-fc')
    assert.equal(solAfter?.canonicalSlug, 'sol-fc')
    assert.equal(solAfter?.officialName, 'SOL FC d’Abobo')
    assert.equal(solAfter?.city, 'Abobo, Abidjan')

    const auditEntry = updated.state.auditLogs.find((a) => a.action === 'update_club_identity')
    assert.ok(auditEntry)
    assert.equal(auditEntry.targetType, 'club')
    assert.equal(auditEntry.targetId, 'sol-fc')
    assert.equal(auditEntry.beforeState?.officialName, sol.officialName)
    assert.equal(auditEntry.afterState?.officialName, 'SOL FC d’Abobo')
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
  }
})

test('Phase 3.27 STAGING repository deactivates superseded decisions and supports updateClubIdentity', async () => {
  const calls = []
  let activeDecisionIds = new Set()

  const fetchMock = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase()
    calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : null })

    if (url.includes('admin_club_identities') && method === 'PATCH') {
      const b = JSON.parse(String(init.body))
      return new Response(
        JSON.stringify([
          {
            canonical_slug: 'sol-fc',
            official_name: b.official_name,
            short_name: b.short_name,
            city: b.city,
            stadium: b.stadium,
            is_active: true,
          },
        ]),
        { status: 200 },
      )
    }

    if (url.includes('rpc/admin_rpc_record_match_arbitration')) {
      const b = JSON.parse(String(init.body)).p_payload
      activeDecisionIds.add(b.decision_id)
      return new Response(JSON.stringify({ ok: true, audit_id: 'aud-1' }), { status: 200 })
    }

    if (url.includes('admin_editorial_decisions?') && method === 'PATCH') {
      const m = /decision_id=neq\.([^&]+)/.exec(url)
      const keepId = m ? decodeURIComponent(m[1]) : ''
      activeDecisionIds = new Set([...activeDecisionIds].filter((id) => id === keepId))
      return new Response(null, { status: 204 })
    }

    if (url.includes('admin_audit_logs') && method === 'POST') {
      return new Response(null, { status: 204 })
    }

    return new Response(JSON.stringify([]), { status: 200 })
  }

  const stagingRepo = new StagingSupabaseGovernanceRepository(TEST_ENV, { fetchImpl: fetchMock })

  // 1. updateClubIdentity executes PATCH + audit insert
  const clubRes = await stagingRepo.updateClubIdentity(
    {
      canonicalSlug: 'sol-fc',
      officialName: 'SOL FC',
      shortName: 'SOL',
      city: 'Abobo',
      stadium: 'Stade Robert-Champroux',
      isActive: true,
    },
    ADMIN_ACTOR,
    {
      action: 'update_club_identity',
      targetType: 'club',
      targetId: 'sol-fc',
      beforeState: { officialName: 'SOL FC' },
      afterState: { officialName: 'SOL FC', stadium: 'Stade Robert-Champroux' },
      justification: 'Test STAGING mock club identity patch',
    },
  )
  assert.equal(clubRes.canonicalSlug, 'sol-fc')
  assert.ok(calls.some((c) => c.url.includes('admin_club_identities?canonical_slug=eq.sol-fc') && c.method === 'PATCH'))
  assert.ok(calls.some((c) => c.url.includes('admin_audit_logs') && c.method === 'POST'))

  // 2. Two sequential arbitrations on same match -> only latest stays active
  const baseDecision = {
    season: '2026-2027',
    entityType: 'match',
    dedupeKey: 'match:2026-2027:j8:co-korhogo-vs-rca',
    targetSources: ['10namic', 'afad'],
    actionType: 'correct_score',
    expectedRawValues: { homeScore: 2, awayScore: 1 },
    retainedValues: { status: 'finished', home_score: 2, away_score: 1 },
    setValidated: true,
    justification: 'Première décision éditoriale avec preuve officielle FTF',
    evidenceUrls: ['https://10namic.ci/competitions/ligue-1'],
    provenanceNotes: { derived_from_standings_only: false },
    decidedBy: ADMIN_ACTOR.email,
    decidedAt: '2026-12-21T12:00:00Z',
  }

  await stagingRepo.recordMatchArbitration(
    {},
    { ...baseDecision, decisionId: 'DEC-ADMIN-FIRST' },
    ADMIN_ACTOR,
    {
      action: 'arbitrate_match:correct_score',
      targetType: 'match',
      targetId: baseDecision.dedupeKey,
      beforeState: null,
      afterState: null,
      justification: baseDecision.justification,
    },
  )
  assert.deepEqual([...activeDecisionIds], ['DEC-ADMIN-FIRST'])

  await stagingRepo.recordMatchArbitration(
    {},
    {
      ...baseDecision,
      decisionId: 'DEC-ADMIN-SECOND',
      supersedesDecisionId: 'DEC-ADMIN-FIRST',
      justification: 'Révision éditoriale avec nouvelle preuve officielle confirmée',
    },
    ADMIN_ACTOR,
    {
      action: 'arbitrate_match:correct_score',
      targetType: 'match',
      targetId: baseDecision.dedupeKey,
      beforeState: null,
      afterState: null,
      justification: 'Révision éditoriale avec nouvelle preuve officielle confirmée',
    },
  )
  assert.deepEqual([...activeDecisionIds], ['DEC-ADMIN-SECOND'])

  // 3. J2 and J5 refused unconditionally before any RPC/POST call
  const callCountBeforeProtected = calls.length
  for (const protectedKey of [
    'match:2026-2027:j2:asec-mimosas-vs-stella-club',
    'match:2026-2027:j5:sol-fc-vs-es-agboville',
  ]) {
    await assert.rejects(
      () =>
        stagingRepo.recordMatchArbitration(
          {},
          { ...baseDecision, decisionId: 'DEC-BLOCKED', dedupeKey: protectedKey },
          ADMIN_ACTOR,
          {
            action: 'arbitrate_match:correct_score',
            targetType: 'match',
            targetId: protectedKey,
            beforeState: null,
            afterState: null,
            justification: 'Tentative de modification sur match verrouillé',
          },
        ),
      (err) => err instanceof GovernanceError && err.statusCode === 403,
    )
  }
  assert.equal(calls.length, callCountBeforeProtected)
})

test('Phase 3.27 anomaly review supports dismiss and Python detector covers all 9 categories without auto-validation', async () => {
  const pyCode = `
import json
from onze_scraper.anomalies import ANOMALY_TYPES, detect_anomalies
from onze_scraper.canonical import DynamicAliasRegistry
from onze_scraper.contracts import CollectionBundle, ClubRecord, ErrorLogRecord, MatchRecord, PlayerRecord, StandingRecord
from onze_scraper.reconciliation import reconcile_bundles

reg = DynamicAliasRegistry(pending_keys=["stars olympic football club dabobo"])
b1 = CollectionBundle(source="10namic", season="2026-2027")
b1.clubs.append(ClubRecord(source="10namic", url="https://10namic.ci/c1", season="2026-2027", canonical_slug="club-x", name="Olympique Alpha FC", dedupe_key="club:2026-2027:club-x", payload_hash="c1"))
b1.clubs.append(ClubRecord(source="10namic", url="https://10namic.ci/c2", season="2026-2027", canonical_slug="club-y", name="Olympique Alpha", dedupe_key="club:2026-2027:club-y", payload_hash="c2"))
b1.standings.append(StandingRecord(source="10namic", url="https://10namic.ci/s", season="2026-2027", club_slug="sol-fc", club_name="Stars Olympic Football Club d'Abobo", dedupe_key="standing:2026-2027:sol-fc", payload_hash="s1", rank=6, played=9, won=3, drawn=3, lost=3, goals_for=10, goals_against=10, goal_diff=0, points=12, season_verified=True))
b1.matches.append(MatchRecord(source="10namic", url="https://10namic.ci/m", season="2026-2027", matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo", away_club_slug="rca", away_club_name="RCA", status="finished", home_score=2, away_score=1, dedupe_key="match:2026-2027:j8:co-korhogo-vs-rca", payload_hash="m1", season_verified=True))
b1.matches.append(MatchRecord(source="10namic", url="https://10namic.ci/m2", season="2026-2027", matchday=9, home_club_slug="isca", home_club_name="ISCA", away_club_slug="fc-mouna", away_club_name="FC Mouna", status="unknown", home_score=1, away_score=0, dedupe_key="match:2026-2027:j9:isca-vs-fc-mouna", payload_hash="m2", season_verified=True))
b1.matches.append(MatchRecord(source="10namic", url="https://10namic.ci/m3", season="2025-2026", matchday=1, home_club_slug="asec-mimosas", home_club_name="ASEC Mimosas", away_club_slug="afad-plateau", away_club_name="AFAD Plateau", status="finished", home_score=1, away_score=0, dedupe_key="match:2025-2026:j1:asec-vs-afad", payload_hash="m3", season_verified=True))

b2 = CollectionBundle(source="afad", season="2026-2027")
b2.matches.append(MatchRecord(source="afad", url="https://afad.ci/m", season="2026-2027", matchday=8, home_club_slug="co-korhogo", home_club_name="CO Korhogo", away_club_slug="rca", away_club_name="RCA", status="finished", home_score=1, away_score=1, dedupe_key="match:2026-2027:j8:co-korhogo-vs-rca", payload_hash="m4", season_verified=True))
b2.players.append(PlayerRecord(source="asec", url="https://www.asec.ci/season/team", season="2026-2027", club_slug="asec-mimosas", club_name="ASEC Mimosas", full_name="Ayayi Charles Folly", dedupe_key="player:2026-2027:asec-mimosas:ayayi", payload_hash="p1", club_ownership_verified=False, ownership_note="", season_verified=False))
b2.errors.append(ErrorLogRecord(source="fifciv", url="https://www.fifciv.com/", stage="fetch", error_type="HTTP403", error_message="HTTP 403"))
b2.errors.append(ErrorLogRecord(source="10namic", url="https://10namic.ci/s", stage="validate", error_type="StandingPointsMismatch", error_message="Points incohérents"))

rep = reconcile_bundles([b1, b2], auto_validate_uncontested=False)
props = [p.to_dict() for p in detect_anomalies([b1, b2], rep, requested_season="2026-2027", registry=reg)]
print(json.dumps({"types": sorted({p["anomaly_type"] for p in props}), "expected": sorted(ANOMALY_TYPES), "any_auto_validated": any(p["editorial_validated"] for p in props)}))
`
  const pyRes = spawnSync('python3', ['-c', pyCode], {
    cwd: process.cwd(),
    env: { ...process.env, PYTHONPATH: path.resolve(process.cwd(), 'scraper') },
    encoding: 'utf-8',
  })
  assert.equal(pyRes.status, 0, pyRes.stderr)
  const parsed = JSON.parse(pyRes.stdout)
  assert.deepEqual(parsed.types, parsed.expected)
  assert.equal(parsed.any_auto_validated, false)

  // Verify dismiss decision in governance service
  const tmpPath = path.join(os.tmpdir(), `onze-327-anom-${Date.now()}.json`)
  try {
    const repo = new SandboxGovernanceRepository({ ONZE_ADMIN_GOVERNANCE_PATH: tmpPath })
    const res = await executeAdminGovernanceActionWithRepo(
      repo,
      {
        action: 'review_anomaly',
        proposalId: 'ANOM-SOURCE-FIFCIV-ROBOTS',
        decision: 'dismiss',
        justification: 'Blocage fédéral connu et surveillé hors collecte automatique.',
      },
      ADMIN_ACTOR,
    )
    const updated = res.state.anomalies.find((a) => a.proposalId === 'ANOM-SOURCE-FIFCIV-ROBOTS')
    assert.equal(updated?.proposalStatus, 'dismissed')
    assert.equal(updated?.editorialValidated, false)
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath)
  }
})

test('Phase 3.27 back-office UI security, confirmations, search/filters, severity, and anti-slop checks', () => {
  const adminDir = path.resolve(process.cwd(), 'src/components/admin')
  const files = [
    'admin-workspace.tsx',
    'clubs-aliases-panel.tsx',
    'arbitration-matches-panel.tsx',
    'anomalies-players-sources-audit.tsx',
  ]
  const combined = files.map((f) => fs.readFileSync(path.join(adminDir, f), 'utf-8')).join('\n')

  // No unsafe blocking dialogs or signup in back-office UI
  assert.equal(/\bwindow\.(alert|confirm|prompt|open)\b/.test(combined), false)
  assert.equal(/\bsignUp\s*\(/.test(combined), false)

  // Anti-AI slop rule: no border-l-4 accents
  assert.equal(/border-l-4/.test(combined), false)

  // Auth polish: awaits governance load before clearing authChecking, has single-flight ref, and refreshSession
  const workspaceSrc = fs.readFileSync(path.join(adminDir, 'admin-workspace.tsx'), 'utf-8')
  assert.ok(workspaceSrc.includes('await loadGovernanceState(token)'))
  assert.ok(workspaceSrc.includes('actionFlightRef'))
  assert.ok(workspaceSrc.includes('signInFlightRef'))
  assert.ok(workspaceSrc.includes('refreshSession()'))

  // Feature completeness across clubs, arbitration, anomalies, audit
  const clubsSrc = fs.readFileSync(path.join(adminDir, 'clubs-aliases-panel.tsx'), 'utf-8')
  assert.ok(clubsSrc.includes('update_club_identity'))
  assert.ok(clubsSrc.includes('Confirmer le rejet'))

  const arbSrc = fs.readFileSync(path.join(adminDir, 'arbitration-matches-panel.tsx'), 'utf-8')
  assert.ok(arbSrc.includes("Confirmer l'arbitrage") || arbSrc.includes('Confirmer l&apos;arbitrage'))
  assert.ok(arbSrc.includes("setJustification('')"))

  const anomAuditSrc = fs.readFileSync(path.join(adminDir, 'anomalies-players-sources-audit.tsx'), 'utf-8')
  assert.ok(anomAuditSrc.includes('Gravité'))
  assert.ok(anomAuditSrc.includes('Écarter'))
  assert.ok(anomAuditSrc.includes('Journal immuable'))
})
