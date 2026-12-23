-- ONZE CI — MIGRATION STAGING VERSIONNÉE (PHASE 3.23)
-- SOURCE : supabase/proposals/20261217000002_admin_governance_seed_clubs_proposed.sql (proposition originale conservée intacte)
-- CIBLE AUTORISÉE : STAGING uniquement (rolpapzbszmfdhrfqkfy), JAMAIS Production.

-- ONZE CI — SEED ADDITIF & IDEMPOTENT DES CLUBS CANONIQUES (PHASE 3.19 — PROPOSITION LOCALE)
-- STATUT : PROPOSITION LOCALE — NON APPLIQUÉE À STAGING NI À PRODUCTION.
-- PRÉREQUIS : Exécuter d'abord `20261217000000_admin_governance_pre_audit.sql`,
--             `20261217000000_admin_governance_autonome_proposed.sql`
--             et `20261217000001_admin_governance_v2_hardening_proposed.sql`.
-- GARANTIES :
--   1. Transactionnelle (BEGIN ... COMMIT), additive et idempotente (`ON CONFLICT DO NOTHING`).
--   2. N'écrase aucune donnée existante, ne touche ni aux tables `ingest_*`, ni à J2/J5, ni à Production.
--   3. Insère `stars olympic football club dabobo → sol-fc` strictement avec le statut `proposed`
--      (aucune validation éditoriale automatique sans action humaine explicite).

begin;

insert into public.admin_club_identities (canonical_slug, official_name, short_name, city, stadium, is_active, updated_by)
values
  ('afad-plateau', 'AFAD Plateau', 'AFAD', 'Abidjan · Plateau', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('asec-mimosas', 'ASEC Mimosas', 'ASEC', 'Abidjan · Sol Béni', 'Stade Félix Houphouët-Boigny', true, 'system:phase-3.19-seed'),
  ('stella-club', 'Stella Club', 'STELLA', 'Abidjan · Adjamé', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('stade-abidjan', 'Stade d’Abidjan', 'STADE ABJ', 'Abidjan', 'Stade Félix Houphouët-Boigny', true, 'system:phase-3.19-seed'),
  ('fc-san-pedro', 'FC San Pedro', 'SAN PEDRO', 'San-Pédro', 'Stade Laurent Pokou', true, 'system:phase-3.19-seed'),
  ('soa', 'SOA', 'SOA', 'Yamoussoukro', 'Stade Charles Konan Banny', true, 'system:phase-3.19-seed'),
  ('sol-fc', 'SOL FC', 'SOL FC', 'Abidjan · Abobo', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('isca', 'ISCA', 'ISCA', 'Abidjan', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('bouake-fc', 'Bouaké FC', 'BOUAKÉ', 'Bouaké', 'Stade de la Paix', true, 'system:phase-3.19-seed'),
  ('fc-mouna', 'FC Mouna', 'MOUNA', 'Akoupé', 'Stade Henri Konan Bédié', true, 'system:phase-3.19-seed'),
  ('es-agboville', 'ES Agboville', 'AGBOVILLE', 'Agboville', 'Stade d’Agboville', true, 'system:phase-3.19-seed'),
  ('ofc-adiake', 'OFC Adiaké', 'ADIAKÉ', 'Adiaké', 'Stade Municipal Adiaké', true, 'system:phase-3.19-seed'),
  ('yamoussoukro-fc', 'Yamoussoukro FC', 'YAMOUSSOUKRO', 'Yamoussoukro', 'Stade Charles Konan Banny', true, 'system:phase-3.19-seed'),
  ('co-korhogo', 'CO Korhogo', 'KORHOGO', 'Korhogo', 'Stade Amadou Gon Coulibaly', true, 'system:phase-3.19-seed'),
  ('lys-sassandra', 'LYS Sassandra', 'LYS', 'Sassandra', 'Stade Laurent Pokou', true, 'system:phase-3.19-seed'),
  ('rca', 'RCA', 'RCA', 'Abidjan', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('zoman-fc', 'Zoman FC', 'ZOMAN', 'Abidjan', 'Stade Robert Champroux', true, 'system:phase-3.19-seed'),
  ('us-tchologo', 'US Tchologo', 'TCHOLOGO', 'Ferkessédougou', 'Stade Municipal Ferkessédougou', true, 'system:phase-3.19-seed'),
  ('asi-abengourou', 'ASI Abengourou', 'ASI', 'Abengourou', 'Stade Henri Konan Bédié', true, 'system:phase-3.19-seed'),
  ('es-baffing', 'ES Bafing', 'BAFING', 'Touba', 'Stade Amadou Gon Coulibaly', true, 'system:phase-3.19-seed'),
  ('denguele-odienne', 'AS Denguélé', 'DENGUÉLÉ', 'Odienné', 'Stade Municipal Odienné', true, 'system:phase-3.19-seed')
on conflict (canonical_slug) do nothing;

-- Proposition d'alias en attente de validation éditoriale humaine (non auto-approuvée).
insert into public.admin_club_aliases (
  canonical_slug,
  raw_alias,
  normalized_alias,
  provenance,
  source_sample,
  validation_status,
  confidence
)
values (
  'sol-fc',
  'Stars Olympic Football Club d''Abobo',
  'stars olympic football club dabobo',
  'afad',
  'Stars Olympic Football Club d''Abobo (fiche match J5 AFAD)',
  'proposed',
  0.960
)
on conflict (normalized_alias) where validation_status in ('proposed', 'approved') do nothing;

commit;
