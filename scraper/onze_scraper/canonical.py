"""Canonical Ligue 1 Ivoirienne normalization, alias resolution, and deduplication keys."""

from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
import hashlib
import json
from pathlib import Path
import re
import unicodedata
import urllib.error
import urllib.request
from typing import Any, Callable, Iterable, Iterator, Sequence

# Canonical Ligue 1 club mapping aligned with ONZE CI slugs & real live 10NAMIC / AFAD labels.
CANONICAL_CLUBS: dict[str, dict[str, str]] = {
    "afad-plateau": {"name": "AFAD Plateau", "short": "AFAD"},
    "asec-mimosas": {"name": "ASEC Mimosas", "short": "ASEC"},
    "stella-club": {"name": "Stella Club", "short": "STELLA"},
    "stade-abidjan": {"name": "Stade d’Abidjan", "short": "STADE ABJ"},
    "fc-san-pedro": {"name": "FC San Pedro", "short": "SAN PEDRO"},
    "soa": {"name": "SOA", "short": "SOA"},
    "sol-fc": {"name": "SOL FC", "short": "SOL FC"},
    "isca": {"name": "ISCA", "short": "ISCA"},
    "bouake-fc": {"name": "Bouaké FC", "short": "BOUAKÉ"},
    "fc-mouna": {"name": "FC Mouna", "short": "MOUNA"},
    "es-agboville": {"name": "ES Agboville", "short": "AGBOVILLE"},
    "ofc-adiake": {"name": "OFC Adiaké", "short": "ADIAKÉ"},
    "yamoussoukro-fc": {"name": "Yamoussoukro FC", "short": "YAMOUSSOUKRO"},
    "co-korhogo": {"name": "CO Korhogo", "short": "KORHOGO"},
    "lys-sassandra": {"name": "LYS Sassandra", "short": "LYS"},
    "rca": {"name": "RCA", "short": "RCA"},
    "zoman-fc": {"name": "Zoman FC", "short": "ZOMAN"},
    "us-tchologo": {"name": "US Tchologo", "short": "TCHOLOGO"},
    "asi-abengourou": {"name": "ASI Abengourou", "short": "ASI"},
    "es-baffing": {"name": "ES Bafing", "short": "BAFING"},
    "denguele-odienne": {"name": "AS Denguélé", "short": "DENGUÉLÉ"},
}

CLUB_ALIASES: dict[str, str] = {
    "afad": "afad-plateau",
    "afad plateau": "afad-plateau",
    "academie de football amadou diallo": "afad-plateau",
    "afad djekanou": "afad-plateau",
    "asec": "asec-mimosas",
    "asec mimosas": "asec-mimosas",
    "stella": "stella-club",
    "stella club": "stella-club",
    "stella dadjame": "stella-club",
    "stella adjame": "stella-club",
    "stella club dadjame": "stella-club",
    "stella club adjame": "stella-club",
    "stade dabidjan": "stade-abidjan",
    "stade abidjan": "stade-abidjan",
    "stade dbidjan": "stade-abidjan",
    "san pedro": "fc-san-pedro",
    "fc san pedro": "fc-san-pedro",
    "san-pedro": "fc-san-pedro",
    "soa": "soa",
    "so armee": "soa",
    "societe omnisports de larmee": "soa",
    "societe omnisports armee": "soa",
    "sol": "sol-fc",
    "sol fc": "sol-fc",
    "sol fc abobo": "sol-fc",
    "stars olympic": "sol-fc",
    "stars olympic fc": "sol-fc",
    "stars olympic football club": "sol-fc",
    "stars olympic football club dabobo": "sol-fc",
    "stars olympic football club d abobo": "sol-fc",
    "isca": "isca",
    "inova sca": "isca",
    "bouake": "bouake-fc",
    "bouake fc": "bouake-fc",
    "bouake football club": "bouake-fc",
    "mouna": "fc-mouna",
    "fc mouna": "fc-mouna",
    "mouna fc": "fc-mouna",
    "es agboville": "es-agboville",
    "es dagboville": "es-agboville",
    "es agbolllive": "es-agboville",
    "es bafing": "es-baffing",
    "ofc adiake": "ofc-adiake",
    "olympique fc dadiake": "ofc-adiake",
    "olympique fc d adiake": "ofc-adiake",
    "yamoussoukro": "yamoussoukro-fc",
    "yamoussoukro fc": "yamoussoukro-fc",
    # Normalized per Phase 3.13 / 3.14B editorial validation (same club as Yamoussoukro FC).
    "yakro": "yamoussoukro-fc",
    "yakro fc": "yamoussoukro-fc",
    "korhogo": "co-korhogo",
    "korhogo fc": "co-korhogo",
    "co korhogo": "co-korhogo",
    "co de korhogo": "co-korhogo",
    "co de korhogo cw": "co-korhogo",
    "lys": "lys-sassandra",
    "lys sassandra": "lys-sassandra",
    "rca": "rca",
    "racing club dabidjan": "rca",
    "racing club abidjan": "rca",
    "zoman": "zoman-fc",
    "zoman fc": "zoman-fc",
    "us tchologo": "us-tchologo",
    "asi abengourou": "asi-abengourou",
    "as denguele": "denguele-odienne",
    "denguele": "denguele-odienne",
}

POSITION_NORMALIZATION: dict[str, tuple[str, str]] = {
    "goalkeeper": ("GB", "Gardien de but"),
    "gardien": ("GB", "Gardien de but"),
    "gardien de but": ("GB", "Gardien de but"),
    "gk": ("GB", "Gardien de but"),
    "gb": ("GB", "Gardien de but"),
    "defender": ("DEF", "Défenseur"),
    "defenseur": ("DEF", "Défenseur"),
    "defenseur central": ("DC", "Défenseur central"),
    "defenseur gauche": ("DG", "Défenseur gauche"),
    "defenseur droit": ("DD", "Défenseur droit"),
    "df": ("DEF", "Défenseur"),
    "def": ("DEF", "Défenseur"),
    "dc": ("DC", "Défenseur central"),
    "dg": ("DG", "Défenseur gauche"),
    "dd": ("DD", "Défenseur droit"),
    "midfielder": ("MIL", "Milieu de terrain"),
    "milieu": ("MIL", "Milieu de terrain"),
    "milieu de terrain": ("MIL", "Milieu de terrain"),
    "milieu central": ("MC", "Milieu central"),
    "milieu defensif": ("MDC", "Milieu défensif"),
    "milieu offensif": ("MOC", "Milieu offensif"),
    "mf": ("MIL", "Milieu de terrain"),
    "mc": ("MC", "Milieu central"),
    "mdc": ("MDC", "Milieu défensif"),
    "moc": ("MOC", "Milieu offensif"),
    "forward": ("ATT", "Attaquant"),
    "striker": ("ATT", "Attaquant"),
    "attacker": ("ATT", "Attaquant"),
    "attaquant": ("ATT", "Attaquant"),
    "ailier": ("ATT", "Ailier"),
    "fw": ("ATT", "Attaquant"),
    "att": ("ATT", "Attaquant"),
    "avant centre": ("BU", "Avant-centre"),
    "bu": ("BU", "Avant-centre"),
}


class AliasCollisionError(ValueError):
    """Raised when an alias collides with a distinct canonical club."""


@dataclass(frozen=True, slots=True)
class AliasRule:
    raw_alias: str
    normalized_alias: str
    canonical_slug: str
    provenance: str = "manual_admin"
    status: str = "approved"  # "proposed" | "approved" | "rejected" | "deactivated"
    decided_by: str | None = None
    decided_at: str | None = None
    source_sample: str | None = None


@dataclass(frozen=True, slots=True)
class ClubIdentityResolution:
    canonical_slug: str
    canonical_name: str
    raw_name: str
    normalized_key: str
    matched: bool
    is_unknown: bool
    provenance: str
    status: str


def strip_accents_and_punct(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    ascii_text = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    ascii_text = ascii_text.lower().replace("’", "'").replace("'", "")
    ascii_text = re.sub(r"[^a-z0-9]+", " ", ascii_text)
    return re.sub(r"\s+", " ", ascii_text).strip()


def slugify(value: str) -> str:
    return strip_accents_and_punct(value).replace(" ", "-")


class DynamicAliasRegistry:
    """
    Combines canonical club identities with dynamic approved aliases while enforcing
    collision checks, provenance tracking, and non-auto-merge guarantees.
    """

    def __init__(
        self,
        *,
        clubs: dict[str, dict[str, str]] | None = None,
        baseline_aliases: dict[str, str] | None = None,
        dynamic_rules: Sequence[AliasRule] = (),
        pending_keys: Iterable[str] = (),
    ) -> None:
        self.clubs: dict[str, dict[str, str]] = {
            slug: dict(meta) for slug, meta in (clubs if clubs is not None else CANONICAL_CLUBS).items()
        }
        base_map = baseline_aliases if baseline_aliases is not None else CLUB_ALIASES
        self._active_aliases: dict[str, str] = {}
        self._rules_by_key: dict[str, AliasRule] = {}
        self._pending_keys: set[str] = {strip_accents_and_punct(k) for k in pending_keys if k.strip()}
        self.history: list[dict[str, Any]] = []

        for key, slug in base_map.items():
            norm = strip_accents_and_punct(key)
            if norm and slug in self.clubs:
                self._active_aliases[norm] = slug
                self._rules_by_key[norm] = AliasRule(
                    raw_alias=key,
                    normalized_alias=norm,
                    canonical_slug=slug,
                    provenance="canonical_baseline",
                    status="approved",
                )

        for rule in dynamic_rules:
            self.apply_rule(rule)

    def detect_collision(self, candidate_alias: str, target_slug: str) -> dict[str, Any]:
        norm = strip_accents_and_punct(candidate_alias)
        existing_slug = self._active_aliases.get(norm)
        if not norm:
            return {
                "collision": True,
                "same_club": False,
                "normalized_alias": norm,
                "existing_slug": None,
                "reason": "Alias normalisé vide.",
            }
        if target_slug not in self.clubs:
            return {
                "collision": True,
                "same_club": False,
                "normalized_alias": norm,
                "existing_slug": existing_slug,
                "reason": f"Club canonique inconnu '{target_slug}'.",
            }
        if existing_slug and existing_slug != target_slug:
            return {
                "collision": True,
                "same_club": False,
                "normalized_alias": norm,
                "existing_slug": existing_slug,
                "reason": (
                    f"Collision détectée : l'alias '{norm}' est déjà rattaché au club "
                    f"'{existing_slug}' ({self.clubs[existing_slug]['name']}). "
                    "Aucune fusion automatique autorisée."
                ),
            }
        return {
            "collision": False,
            "same_club": existing_slug == target_slug,
            "normalized_alias": norm,
            "existing_slug": existing_slug,
            "reason": None,
        }

    def apply_rule(self, rule: AliasRule) -> None:
        norm = strip_accents_and_punct(rule.normalized_alias or rule.raw_alias)
        if not norm:
            raise ValueError("AliasRule requires a non-empty normalized_alias or raw_alias")
        if rule.canonical_slug not in self.clubs:
            raise ValueError(f"Unknown canonical club slug '{rule.canonical_slug}' in AliasRule")

        if rule.status == "approved":
            existing_slug = self._active_aliases.get(norm)
            if existing_slug and existing_slug != rule.canonical_slug:
                existing_rule = self._rules_by_key.get(norm)
                # Only block when collision comes from another approved alias; allow explicit replacement
                # only when previous alias was explicitly deactivated first.
                raise AliasCollisionError(
                    f"Collision sur l'alias '{norm}': déjà attribué à '{existing_slug}' "
                    f"(provenance={existing_rule.provenance if existing_rule else 'baseline'}), "
                    f"impossible de l'attribuer silencieusement à '{rule.canonical_slug}'."
                )
            self._active_aliases[norm] = rule.canonical_slug
            self._pending_keys.discard(norm)
            self._rules_by_key[norm] = AliasRule(
                raw_alias=rule.raw_alias or norm,
                normalized_alias=norm,
                canonical_slug=rule.canonical_slug,
                provenance=rule.provenance,
                status="approved",
                decided_by=rule.decided_by,
                decided_at=rule.decided_at,
                source_sample=rule.source_sample,
            )
        elif rule.status == "proposed":
            self._pending_keys.add(norm)
            self._rules_by_key[norm] = AliasRule(
                raw_alias=rule.raw_alias or norm,
                normalized_alias=norm,
                canonical_slug=rule.canonical_slug,
                provenance=rule.provenance,
                status="proposed",
                decided_by=rule.decided_by,
                decided_at=rule.decided_at,
                source_sample=rule.source_sample,
            )
        elif rule.status in {"deactivated", "rejected"}:
            if self._active_aliases.get(norm) == rule.canonical_slug:
                self._active_aliases.pop(norm, None)
            self._pending_keys.discard(norm)
            self._rules_by_key[norm] = AliasRule(
                raw_alias=rule.raw_alias or norm,
                normalized_alias=norm,
                canonical_slug=rule.canonical_slug,
                provenance=rule.provenance,
                status=rule.status,
                decided_by=rule.decided_by,
                decided_at=rule.decided_at,
                source_sample=rule.source_sample,
            )
        else:
            raise ValueError(f"Unsupported AliasRule status '{rule.status}'")

        self.history.append(
            {
                "normalized_alias": norm,
                "raw_alias": rule.raw_alias,
                "canonical_slug": rule.canonical_slug,
                "status": rule.status,
                "provenance": rule.provenance,
                "decided_by": rule.decided_by,
                "decided_at": rule.decided_at,
            }
        )

    def is_pending_alias(self, raw_or_norm: str) -> bool:
        return strip_accents_and_punct(raw_or_norm) in self._pending_keys

    def active_aliases_for(self, canonical_slug: str) -> list[str]:
        return sorted(k for k, slug in self._active_aliases.items() if slug == canonical_slug)

    def resolve(self, raw_name: str) -> ClubIdentityResolution:
        cleaned = re.sub(r"\s+", " ", raw_name).strip()
        key = strip_accents_and_punct(cleaned)
        slug = self._active_aliases.get(key)
        if slug and slug in self.clubs:
            rule = self._rules_by_key.get(key)
            return ClubIdentityResolution(
                canonical_slug=slug,
                canonical_name=self.clubs[slug]["name"],
                raw_name=cleaned,
                normalized_key=key,
                matched=True,
                is_unknown=False,
                provenance=rule.provenance if rule else "canonical_baseline",
                status="pending" if key in self._pending_keys else "approved",
            )
        return ClubIdentityResolution(
            canonical_slug=slugify(cleaned),
            canonical_name=cleaned,
            raw_name=cleaned,
            normalized_key=key,
            matched=False,
            is_unknown=True,
            provenance="unresolved",
            status="pending" if key in self._pending_keys else "unknown",
        )


def _validate_alias_server_url(url: str) -> str:
    clean = url.strip()
    if clean.startswith("https://"):
        return clean
    if clean.startswith("http://127.0.0.1") or clean.startswith("http://localhost"):
        return clean
    raise ValueError(f"Refusing insecure non-HTTPS alias endpoint URL: {clean}")


def _parse_alias_payload_rows(rows: Sequence[dict[str, Any]]) -> tuple[AliasRule, ...]:
    rules: list[AliasRule] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        status = str(row.get("validation_status") or row.get("status") or "approved").lower()
        if status != "approved":
            continue
        slug = str(row.get("canonical_slug") or "").strip()
        raw = str(row.get("raw_alias") or row.get("normalized_alias") or "").strip()
        norm = strip_accents_and_punct(str(row.get("normalized_alias") or raw))
        if not slug or not norm:
            continue
        rules.append(
            AliasRule(
                raw_alias=raw or norm,
                normalized_alias=norm,
                canonical_slug=slug,
                provenance=str(row.get("provenance") or "server_governance"),
                status="approved",
                decided_by=row.get("decided_by"),
                decided_at=row.get("decided_at"),
                source_sample=row.get("source_sample"),
            )
        )
    return tuple(rules)


def load_approved_aliases_from_server(
    endpoint_url: str,
    *,
    bearer_token: str | None = None,
    collector_token: str | None = None,
    timeout: float = 8.0,
    transport: Callable[[str, dict[str, str], float], tuple[int, str]] | None = None,
) -> tuple[AliasRule, ...]:
    """
    Fetch dynamically approved club aliases from the secure ONZE CI server interface
    (`/api/internal/approved-aliases`) without exposing `service_role` in the browser.
    """
    url = _validate_alias_server_url(endpoint_url)
    headers: dict[str, str] = {"Accept": "application/json"}
    if bearer_token:
        headers["Authorization"] = f"Bearer {bearer_token.strip()}"
    if collector_token:
        headers["x-onze-collector-token"] = collector_token.strip()

    if transport is not None:
        status, body = transport(url, headers, timeout)
    else:
        req = urllib.request.Request(url, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8")

    if status != 200:
        raise RuntimeError(f"Alias endpoint returned HTTP {status}")

    payload = json.loads(body)
    rows = payload.get("aliases", []) if isinstance(payload, dict) else payload
    if not isinstance(rows, list):
        raise RuntimeError("Invalid alias payload structure from server interface")
    return _parse_alias_payload_rows(rows)


def load_approved_aliases_from_postgrest(
    supabase_url: str,
    service_role_key: str,
    *,
    timeout: float = 8.0,
    transport: Callable[[str, dict[str, str], float], tuple[int, str]] | None = None,
) -> tuple[AliasRule, ...]:
    """Fetch approved club aliases directly from Supabase PostgREST RPC (server/collector side only)."""
    base = _validate_alias_server_url(supabase_url.rstrip("/"))
    url = f"{base}/rest/v1/rpc/get_approved_club_aliases"
    headers = {
        "apikey": service_role_key.strip(),
        "Authorization": f"Bearer {service_role_key.strip()}",
        "Accept": "application/json",
    }
    if transport is not None:
        status, body = transport(url, headers, timeout)
    else:
        req = urllib.request.Request(url, headers=headers, method="POST", data=b"{}")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8")

    if status not in (200, 201):
        raise RuntimeError(f"PostgREST approved-aliases RPC failed with HTTP {status}")
    rows = json.loads(body)
    if not isinstance(rows, list):
        raise RuntimeError("Expected list response from get_approved_club_aliases()")
    return _parse_alias_payload_rows(rows)


def load_approved_aliases_from_json(file_path: str | Path) -> tuple[AliasRule, ...]:
    path = Path(file_path)
    if not path.exists():
        return ()
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        rows = data.get("aliases", [])
    elif isinstance(data, list):
        rows = data
    else:
        return ()
    return _parse_alias_payload_rows(rows)


def build_runtime_alias_registry(
    dynamic_rules: Sequence[AliasRule] = (),
    *,
    pending_keys: Iterable[str] = (),
) -> DynamicAliasRegistry:
    return DynamicAliasRegistry(dynamic_rules=dynamic_rules, pending_keys=pending_keys)


_ACTIVE_ALIAS_REGISTRY: ContextVar[DynamicAliasRegistry | None] = ContextVar(
    "onze_active_alias_registry", default=None
)


def get_active_alias_registry() -> DynamicAliasRegistry | None:
    """Return the scoped runtime DynamicAliasRegistry active for the current pipeline run, if any."""
    return _ACTIVE_ALIAS_REGISTRY.get()


@contextmanager
def active_alias_registry(registry: DynamicAliasRegistry) -> Iterator[DynamicAliasRegistry]:
    """Scope a DynamicAliasRegistry for all collectors calling `normalize_club_name(...)`."""
    token = _ACTIVE_ALIAS_REGISTRY.set(registry)
    try:
        yield registry
    finally:
        _ACTIVE_ALIAS_REGISTRY.reset(token)


def normalize_club_name(
    raw_name: str,
    *,
    registry: DynamicAliasRegistry | None = None,
) -> tuple[str, str]:
    """Return `(canonical_slug, canonical_name)` preserving raw name and any legitimate numbers."""
    effective_registry = registry if registry is not None else _ACTIVE_ALIAS_REGISTRY.get()
    if effective_registry is not None:
        resolved = effective_registry.resolve(raw_name)
        return resolved.canonical_slug, resolved.canonical_name
    cleaned = re.sub(r"\s+", " ", raw_name).strip()
    key = strip_accents_and_punct(cleaned)
    slug = CLUB_ALIASES.get(key)
    if slug and slug in CANONICAL_CLUBS:
        return slug, CANONICAL_CLUBS[slug]["name"]
    return slugify(cleaned), cleaned


def normalize_position(raw_position: str | None) -> tuple[str | None, str | None]:
    """Normalize role string without inventing missing positions."""
    if not raw_position or not raw_position.strip():
        return None, None
    cleaned = re.sub(r"\s+", " ", raw_position).strip()
    key = strip_accents_and_punct(cleaned)
    if key in POSITION_NORMALIZATION:
        return POSITION_NORMALIZATION[key]
    return cleaned.upper()[:6], cleaned


def split_player_name(full_name: str) -> tuple[str | None, str | None]:
    parts = [p for p in re.sub(r"\s+", " ", full_name).strip().split(" ") if p]
    if not parts:
        return None, None
    if len(parts) == 1:
        return None, parts[0]
    return parts[0], " ".join(parts[1:])


def normalize_player_name_tokens(full_name: str) -> tuple[str, ...]:
    """
    Return sorted unique ASCII tokens for token-order-insensitive comparison
    (handles 'BAKAYOKO Yaya' vs 'Yaya Bakayoko' and hyphenated/accented names).
    """
    norm = strip_accents_and_punct(full_name)
    if not norm:
        return ()
    tokens = [t for t in norm.split(" ") if t]
    long_tokens = sorted({t for t in tokens if len(t) >= 2})
    if long_tokens:
        return tuple(long_tokens)
    return tuple(sorted(set(tokens)))


def player_token_signature(full_name: str) -> str:
    return " ".join(normalize_player_name_tokens(full_name))


def compare_player_names(name_a: str, name_b: str) -> dict[str, Any]:
    """
    Compare two player names without assuming 'First Last' vs 'LAST First' ordering.
    Used ONLY for corroboration/duplicate flagging (NEVER auto-merges).
    """
    norm_a = strip_accents_and_punct(name_a)
    norm_b = strip_accents_and_punct(name_b)
    if not norm_a or not norm_b:
        return {"kind": "none", "confidence": 0.0, "exact": False, "token_reordered": False, "subset": False}
    if norm_a == norm_b:
        return {"kind": "exact", "confidence": 1.0, "exact": True, "token_reordered": False, "subset": True}

    toks_a = set(normalize_player_name_tokens(name_a))
    toks_b = set(normalize_player_name_tokens(name_b))
    if not toks_a or not toks_b:
        return {"kind": "none", "confidence": 0.0, "exact": False, "token_reordered": False, "subset": False}

    if toks_a == toks_b:
        return {"kind": "token_reordered", "confidence": 0.96, "exact": False, "token_reordered": True, "subset": True}

    inter = toks_a & toks_b
    union = toks_a | toks_b
    jaccard = len(inter) / len(union) if union else 0.0
    is_subset = len(inter) >= 2 and (toks_a <= toks_b or toks_b <= toks_a)
    if is_subset:
        return {
            "kind": "subset_tokens",
            "confidence": round(max(0.84, jaccard), 3),
            "exact": False,
            "token_reordered": False,
            "subset": True,
        }
    return {
        "kind": "partial" if jaccard >= 0.5 and len(inter) >= 2 else "none",
        "confidence": round(jaccard, 3) if len(inter) >= 2 else 0.0,
        "exact": False,
        "token_reordered": False,
        "subset": False,
    }


def parse_optional_int(raw: Any) -> int | None:
    """Strictly parse integer cell; return None for '-', empty, or unparseable text (never invent 0)."""
    if raw is None:
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw
    text = str(raw).strip()
    if not text or text in {"-", "—", "–", "N/A", "na", "null", "None", "?"}:
        return None
    match = re.fullmatch(r"[+\-]?\d+", text.replace(" ", ""))
    if not match:
        return None
    return int(match.group(0))


def compute_sha256(content: str | bytes) -> str:
    data = content.encode("utf-8") if isinstance(content, str) else content
    return hashlib.sha256(data).hexdigest()


def compute_payload_hash(payload: dict[str, Any]) -> str:
    serialized = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str)
    return compute_sha256(serialized)


def make_club_dedupe_key(season: str, canonical_slug: str) -> str:
    return f"club:{season}:{canonical_slug}"


def make_player_dedupe_key(season: str, club_slug: str, full_name: str) -> str:
    return f"player:{season}:{club_slug}:{slugify(full_name)}"


def make_match_dedupe_key(
    season: str, matchday: int | None, home_slug: str, away_slug: str
) -> str:
    md = f"j{matchday}" if matchday is not None else "j-unknown"
    return f"match:{season}:{md}:{home_slug}-vs-{away_slug}"


def make_standing_dedupe_key(season: str, club_slug: str) -> str:
    return f"standing:{season}:{club_slug}"


def _encode_discrepancy_part(value: str | None) -> str:
    """Encode NULL as 'N' and strings as 'S:<utf8-hex>' to guarantee Python/SQL hash parity."""
    if value is None:
        return "N"
    return f"S:{str(value).encode('utf-8').hex()}"


def make_discrepancy_dedupe_key(
    *,
    season: str,
    entity_type: str,
    dedupe_key: str,
    field_name: str,
    primary_source: str,
    primary_value: str | None,
    secondary_source: str,
    secondary_value: str | None,
) -> str:
    """
    Deterministic SHA-256 fingerprint identifying a logical cross-source discrepancy
    across recurring runs. Matches PostgreSQL `public.compute_discrepancy_key(...)`
    bit-for-bit (distinguishing NULL from empty string and immune to delimiter collisions).
    """
    preimage = "|".join(
        [
            "v1",
            _encode_discrepancy_part(season),
            _encode_discrepancy_part(entity_type),
            _encode_discrepancy_part(dedupe_key),
            _encode_discrepancy_part(field_name),
            _encode_discrepancy_part(primary_source),
            _encode_discrepancy_part(None if primary_value is None else str(primary_value)),
            _encode_discrepancy_part(secondary_source),
            _encode_discrepancy_part(None if secondary_value is None else str(secondary_value)),
        ]
    )
    return compute_sha256(preimage)

