# Manifeste de Prépublication ONZE CI — Saison 2026-2027

- **Date de génération** : `2026-12-22T17:04:41Z`
- **Environnement** : `staging_readonly` (cible `rolpapzbszmfdhrfqkfy`)
- **Publication réelle exécutée** : `False` (simulation exclusivement)
- **Empreinte déterministe (SHA-256)** : `e9bd0d34d35d860d1edafa0c1a7087d910b4ec3d11e4c6bef7b0723918eb8670`

## 1. Entonnoir du cycle de vie

- Observations actives évaluées : **159**
- Entités canoniques évaluées : **139**
- Normalisées (non rejetées) : **118**
- Validées : **5**
- En attente : **113**
- Divergentes : **0**
- Rejetées / quarantaine : **21**
- Éligibles à la publication (simulation) : **5**
- Bloquées : **134**

## 2. États de saison (4 états conservés)

- `verified` : **118**
- `inferred` : **0**
- `unknown` : **0**
- `conflicting` : **21**

## 3. Motifs de blocage

- **NOT_VALIDATED_PENDING** (Validation éditoriale humaine requise) : 113 blocage(s) — entités `club, match, player, standing`
- **REJECTED_STATUS** (Statut rejeté) : 21 blocage(s) — entités `player`
- **QUARANTINED_RECORD** (Enregistrement en quarantaine) : 21 blocage(s) — entités `player`
- **SEASON_CONFLICTING** (Saison contradictoire) : 21 blocage(s) — entités `player`
- **PENDING_CLUB_ALIAS** (Alias de club en attente de validation humaine) : 12 blocage(s) — entités `club, match, standing`

## 4. Invariants et contrôles de sécurité

- 21 clubs canoniques : `True`
- Alias SOL FC `proposed` conservé : `True`
- J2 ASEC – Stella (0–0, validated) : `True`
- J5 SOL FC – ES Agboville (1–1, pending) : `True`
- Zéro contact Production : `True`
- API-Football exclu : `True`

## 5. Synthèse finale

- Tous les contrôles bloquants réussis : **True**
- Candidats éligibles : **5** / Bloqués : **134**
- Mode simulation uniquement : **True**
