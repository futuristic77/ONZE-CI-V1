"""Independent collector base class and exports."""

from __future__ import annotations

from onze_scraper.canonical import compute_sha256
from onze_scraper.contracts import (
    CollectionBundle,
    RawSnapshot,
    SourcePriority,
    SportsDataProvider,
    ValidationStatus,
)
from onze_scraper.http_client import HttpResponse, PoliteHttpClient


class BaseCollector(SportsDataProvider):
    """Shared helper logic for independent HTML or API collectors."""

    def __init__(self, http_client: PoliteHttpClient | None = None) -> None:
        self.http = http_client or PoliteHttpClient()

    def build_raw_snapshot(
        self,
        *,
        source: str,
        url: str,
        season: str,
        response: HttpResponse,
        raw_json: object | None = None,
    ) -> RawSnapshot:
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
            response_headers=response.headers,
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
