"""Independent collector base class and exports."""

from __future__ import annotations

from datetime import datetime, timezone
import re
from typing import Iterable

from onze_scraper.canonical import compute_sha256
from onze_scraper.contracts import (
    ClubRecord,
    CollectionBundle,
    MatchRecord,
    PlayerRecord,
    RawSnapshot,
    SourcePriority,
    SportsDataProvider,
    StandingRecord,
    ValidationStatus,
)
from onze_scraper.http_client import HttpResponse, PoliteHttpClient, extract_http_published_at

DEFAULT_STALE_AFTER_SECONDS: dict[str, int] = {
    "match": 21600,     # 6h
    "standing": 43200,  # 12h
    "player": 172800,   # 48h
    "club": 604800,     # 7d
}

_META_MODIFIED_RE = re.compile(
    r'<meta[^>]+(?:property|name)\s*=\s*["\'](?:article:modified_time|og:updated_time|article:published_time)["\'][^>]+content\s*=\s*["\']([^"\']+)["\']',
    re.IGNORECASE,
)


class BaseCollector(SportsDataProvider):
    """Shared helper logic for independent HTML or API collectors."""

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http = http_client or PoliteHttpClient()

    @staticmethod
    def extract_source_published_at(response: HttpResponse) -> str | None:
        """Extract genuine publication/modification timestamp from HTTP Last-Modified or meta tags."""
        from_http = extract_http_published_at(response.headers)
        if from_http:
            return from_http
        if not response.body:
            return None
        match = _META_MODIFIED_RE.search(response.body[:16384])
        if not match:
            return None
        raw = match.group(1).strip()
        try:
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    @staticmethod
    def apply_provenance_metadata(
        records: Iterable[ClubRecord | PlayerRecord | MatchRecord | StandingRecord],
        *,
        source_published_at: str | None = None,
        last_verified_at: str | None = None,
    ) -> None:
        for rec in records:
            if isinstance(rec, MatchRecord):
                etype = "match"
            elif isinstance(rec, StandingRecord):
                etype = "standing"
            elif isinstance(rec, PlayerRecord):
                etype = "player"
            else:
                etype = "club"
            if source_published_at and not rec.source_published_at:
                rec.source_published_at = source_published_at
            if last_verified_at and not rec.last_verified_at:
                rec.last_verified_at = last_verified_at
            if rec.stale_after_seconds is None:
                rec.stale_after_seconds = DEFAULT_STALE_AFTER_SECONDS[etype]

    def build_raw_snapshot(
        self,
        *,
        source: str,
        url: str,
        season: str,
        response: HttpResponse,
        raw_json: object | None = None,
    ) -> RawSnapshot:
        headers_copy = dict(response.headers or {})
        pub_at = self.extract_source_published_at(response)
        headers_copy["x-onze-attempts"] = str(max(1, int(getattr(response, "attempts", 1))))
        headers_copy["x-onze-duration-ms"] = str(getattr(response, "duration_ms", 0.0))
        if pub_at:
            headers_copy["x-onze-source-published-at"] = pub_at
        return RawSnapshot(
            source=source,
            url=url,
            season=season,
            content_hash=compute_sha256(response.body),
            validation_status=ValidationStatus.PENDING,
            http_status=response.status,
            content_type=response.content_type,
            raw_html=None if raw_json is not None else response.body,
            raw_json=raw_json,
            response_headers=headers_copy,
        )

    def fetch_and_snapshot(
        self,
        bundle: CollectionBundle,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        use_dynamic_renderer: bool = False,
    ) -> tuple[HttpResponse | None, RawSnapshot | None]:
        response = self.http.fetch(
            source=self.source_name,
            url=url,
            headers=headers,
            use_dynamic_renderer=use_dynamic_renderer,
            errors_out=bundle.errors,
        )
        if response is None:
            return None, None
        snapshot = self.build_raw_snapshot(
            source=self.source_name,
            url=url,
            season=bundle.season,
            response=response,
        )
        bundle.snapshots.append(snapshot)
        return response, snapshot
