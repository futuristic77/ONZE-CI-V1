"""Canonical Ligue 1 Ivoirienne normalization, alias resolution, and deduplication keys."""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from typing import Any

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
    "isca": "isca",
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
    "yamoussoukro": "yamoussoukro-fc",
    "yamoussoukro fc": "yamoussoukro-fc",
    # Normalized per Phase 3.13 / 3.14B editorial validation (same club as Yamoussoukro FC).
    "yakro": "yamoussoukro-fc",
    "yakro fc": "yamoussoukro-fc",
    "korhogo": "co-korhogo",
    "korhogo fc": "co-korhogo",
    "co korhogo": "co-korhogo",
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
    "def": ("DEF", "Défenseur"),
    "dc": ("DC", "Défenseur central"),
    "dg": ("DG", "Défenseur gauche"),
    "dd": ("DD", "Défenseur droit"),
    "midfielder": ("MIL", "Milieu de terrain"),
    "milieu": ("MIL", "Milieu de terrain"),
    "milieu de terrain": ("MIL", "Milieu de terrain"),
    "mc": ("MC", "Milieu central"),
    "mdc": ("MDC", "Milieu défensif"),
    "moc": ("MOC", "Milieu offensif"),
    "forward": ("ATT", "Attaquant"),
    "striker": ("ATT", "Attaquant"),
    "attacker": ("ATT", "Attaquant"),
    "attaquant": ("ATT", "Attaquant"),
    "att": ("ATT", "Attaquant"),
    "bu": ("BU", "Avant-centre"),
}


def strip_accents_and_punct(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    ascii_text = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    ascii_text = ascii_text.lower().replace("’", "'").replace("'", "")
    ascii_text = re.sub(r"[^a-z0-9]+", " ", ascii_text)
    return re.sub(r"\s+", " ", ascii_text).strip()


def slugify(value: str) -> str:
    return strip_accents_and_punct(value).replace(" ", "-")


def normalize_club_name(raw_name: str) -> tuple[str, str]:
    """Return `(canonical_slug, canonical_name)` preserving raw name and any legitimate numbers."""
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

