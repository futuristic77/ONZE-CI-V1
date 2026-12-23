"""SofaScore reference-only adapter (manual comparison mode, fail-closed by default).

SofaScore robots.txt returns HTTP 403 and automated extraction of protected data is
strictly disabled until explicit written authorization is configured.
This module never scrapes protected pages, never calls undocumented/private APIs,
never bypasses technical protections, and never copies copyrighted logos or photos.
"""

from __future__ import annotations

from dataclasses import dataclass

from onze_scraper.contracts import (
    CollectionBundle,
    ErrorLogRecord,
    SourcePriority,
    SportsDataProvider,
)

SOFASCORE_REFERENCE_URL = (
    "https://www.sofascore.com/fr/football/tournament/ivory-coast/ligue-1/1211#id:104331"
)


@dataclass(frozen=True, slots=True)
class SofaScoreAuthorizationConfig:
    """Explicit authorization gate required before any future collector activation."""

    authorized: bool = False
    authorization_ref: str | None = None
    approved_by: str | None = None
    approved_at: str | None = None


class SofaScoreReferenceSource(SportsDataProvider):
    """Reference-only source entry in the ONZE CI multi-source registry."""

    source_name = "sofascore"
    provider_mode = "manual_reference"
    priority = SourcePriority.SECONDARY_CONTROL_API

    def __init__(
        self,
        *,
        reference_url: str = SOFASCORE_REFERENCE_URL,
        authorization: SofaScoreAuthorizationConfig | None = None,
    ) -> None:
        self.reference_url = reference_url
        self.authorization = authorization or SofaScoreAuthorizationConfig()

    def is_authorized_for_auto_collect(self) -> bool:
        return bool(
            self.authorization.authorized
            and self.authorization.authorization_ref
            and self.authorization.approved_by
        )

    def describe_registry_entry(self) -> dict[str, object]:
        return {
            "id": self.source_name,
            "name": "SofaScore · Référence manuelle Ligue 1",
            "reference_url": self.reference_url,
            "collection_type": "manual_reference",
            "authorization_status": (
                "authorized" if self.is_authorized_for_auto_collect() else "pending_authorization"
            ),
            "auto_collect_enabled": False,
            "robots_allowed": False,
            "last_http_status": 403,
            "accessible_categories": [],
            "note_fr": (
                "Mode référence et comparaison manuelle uniquement : robots.txt HTTP 403 constaté. "
                "Aucune collecte automatique, aucune API privée et aucun contournement technique."
            ),
        }

    def collect(self, season: str) -> CollectionBundle:
        bundle = CollectionBundle(
            source=self.source_name,
            season=season,
            provider_mode=self.provider_mode,
        )
        bundle.season_verification_status = "unknown"
        bundle.season_governance_status = "unverified"
        if not self.is_authorized_for_auto_collect():
            bundle.errors.append(
                ErrorLogRecord(
                    source=self.source_name,
                    url=self.reference_url,
                    stage="robots",
                    error_type="AuthorizationRequired",
                    error_message=(
                        "SofaScore reste en mode référence manuelle (robots.txt HTTP 403, "
                        "autorisation écrite non configurée). Aucune requête effectuée."
                    ),
                    retryable=False,
                    context={"mode": "manual_reference", "auto_collect_enabled": False},
                )
            )
            return bundle

        # Even when authorization metadata is present, require an explicitly approved adapter
        # to be wired in a dedicated authorized release (never fall back to stealth scraping).
        bundle.errors.append(
            ErrorLogRecord(
                source=self.source_name,
                url=self.reference_url,
                stage="collect",
                error_type="AuthorizedFeedAdapterRequired",
                error_message=(
                    "Autorisation référencée mais aucun flux officiel autorisé n'est branché."
                ),
                retryable=False,
                context={"authorization_ref": self.authorization.authorization_ref},
            )
        )
        return bundle
