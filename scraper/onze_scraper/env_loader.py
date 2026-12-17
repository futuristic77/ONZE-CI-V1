"""Server-only environment loader for the ONZE CI Python scraping pipeline."""

from __future__ import annotations

import os
from pathlib import Path


DEFAULT_SERVER_ENV_FILES: tuple[str, ...] = (
    ".env.staging",
    ".env.server",
    "scraper/.env",
    ".env.local",
    ".env",
)


def parse_dotenv_lines(raw_text: str) -> dict[str, str]:
    parsed: dict[str, str] = {}
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and (
            (value.startswith('"') and value.endswith('"'))
            or (value.startswith("'") and value.endswith("'"))
        ):
            value = value[1:-1]
        if key:
            parsed[key] = value
    return parsed


def _is_production_runtime() -> bool:
    env_name = (os.environ.get("ONZE_ENV") or os.environ.get("NODE_ENV") or "").strip().lower()
    return env_name == "production"


def load_server_env(
    root_dir: str | Path | None = None,
    candidate_files: tuple[str, ...] = DEFAULT_SERVER_ENV_FILES,
) -> list[str]:
    """
    Load server-side environment variables from gitignored dotenv files into `os.environ`
    without overwriting variables already provided by the host secret manager.

    Safety rules:
    - Never loads `.env*` files automatically in production runtime unless `ONZE_ALLOW_DOTENV=1`.
    - Never loads `.env.production*` files.
    - Prevents symlink escape outside `root_dir`.
    - Never returns secret values.
    """
    if _is_production_runtime() and os.environ.get("ONZE_ALLOW_DOTENV") != "1":
        return []

    base = (Path(root_dir) if root_dir is not None else Path(__file__).resolve().parents[2]).resolve()
    loaded_files: list[str] = []

    for rel_path in candidate_files:
        if ".env.production" in rel_path:
            continue
        candidate = base / rel_path
        if not candidate.is_file():
            continue
        try:
            resolved = candidate.resolve(strict=True)
            if not resolved.is_relative_to(base):
                continue
        except OSError:
            continue

        entries = parse_dotenv_lines(resolved.read_text(encoding="utf-8"))
        for key, value in entries.items():
            if value and key not in os.environ:
                os.environ[key] = value
        loaded_files.append(str(resolved))

    return loaded_files
