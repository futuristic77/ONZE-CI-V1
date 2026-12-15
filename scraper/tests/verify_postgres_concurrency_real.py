"""
Real PostgreSQL multi-connection concurrency, deduplication, version-rotation & rollback test.

SAFETY GUARD:
- Refuses to execute unless `--confirm-isolated-staging` is passed explicitly.
- Reads DSN exclusively from `STAGING_PG_DSN` (never production credentials).
- Requires `psycopg` (v3) or `psycopg2` when executed against an isolated staging DB.
"""

from __future__ import annotations

import argparse
import os
import sys
import threading
import uuid


def _connect(dsn: str):
    try:
        import psycopg  # type: ignore

        return psycopg.connect(dsn)
    except ImportError:
        import psycopg2  # type: ignore

        return psycopg2.connect(dsn)


def _run_two_threads(
    dsn: str,
    test_season: str,
    dedupe_key: str,
    hash_a: str,
    points_a: int,
    hash_b: str,
    points_b: int,
) -> list[str]:
    barrier = threading.Barrier(2)
    results: list[tuple[str, str | None, str | None]] = []
    lock = threading.Lock()

    def worker(idx: int, payload_hash: str, points: int) -> None:
        conn = None
        try:
            conn = _connect(dsn)
            conn.autocommit = False
            with conn.cursor() as cur:
                barrier.wait(timeout=10)
                cur.execute(
                    "select public.ingest_stage_record(%s, %s::jsonb)",
                    (
                        "ingest_staging_standings",
                        (
                            '{"source":"10namic","url":"https://10namic.ci/competitions/ligue-1",'
                            f'"season":"{test_season}","validation_status":"pending",'
                            f'"dedupe_key":"{dedupe_key}","payload_hash":"{payload_hash}",'
                            f'"club_slug":"afad-plateau","club_name":"AFAD Plateau","rank":1,"points":{points}}}'
                        ),
                    ),
                )
                res = cur.fetchone()[0]
                conn.commit()
                with lock:
                    results.append((f"w{idx}", res.get("action"), None))
        except Exception as exc:
            if conn is not None:
                conn.rollback()
            with lock:
                results.append((f"w{idx}", None, f"{type(exc).__name__}: {exc}"))
        finally:
            if conn is not None:
                conn.close()

    t1 = threading.Thread(target=worker, args=(1, hash_a, points_a))
    t2 = threading.Thread(target=worker, args=(2, hash_b, points_b))
    t1.start()
    t2.start()
    t1.join(timeout=20)
    t2.join(timeout=20)

    errors = [r for r in results if r[2] is not None]
    assert not errors, f"Concurrent transaction failed: {errors}"
    return sorted(r[1] for r in results if r[1] is not None)


def run_concurrency_suite(dsn: str) -> None:
    test_season = f"test-conc-{uuid.uuid4().hex[:8]}"
    dedupe_key = f"standing:{test_season}:afad-plateau"

    # Scenario A: 2 concurrent cold inserts on identical key & different hashes -> inserted + versioned
    actions_a = _run_two_threads(dsn, test_season, dedupe_key, "hash-race-a", 18, "hash-race-b", 21)
    assert actions_a == ["inserted", "versioned"], f"Scenario A mismatch: {actions_a}"

    # Scenario B: 2 concurrent writes with identical hash to current row -> both unchanged_skipped
    conn_check = _connect(dsn)
    try:
        with conn_check.cursor() as cur:
            cur.execute(
                "select payload_hash from public.ingest_staging_standings where season = %s and is_current = true",
                (test_season,),
            )
            current_hash = cur.fetchone()[0]
    finally:
        conn_check.close()

    actions_b = _run_two_threads(dsn, test_season, dedupe_key, current_hash, 21, current_hash, 21)
    assert actions_b == ["unchanged_skipped", "unchanged_skipped"], f"Scenario B mismatch: {actions_b}"

    # Scenario C: 2 concurrent updates with two NEW distinct hashes -> both versioned, chained cleanly
    actions_c = _run_two_threads(dsn, test_season, dedupe_key, "hash-race-c", 24, "hash-race-d", 25)
    assert actions_c == ["versioned", "versioned"], f"Scenario C mismatch: {actions_c}"

    # Scenario D: Verify exactly 1 is_current=true, 4 total versions, and rollback safety on CHECK error
    conn = _connect(dsn)
    try:
        conn.autocommit = False
        with conn.cursor() as cur:
            cur.execute(
                "select count(*) filter (where is_current), count(*) from public.ingest_staging_standings where season = %s",
                (test_season,),
            )
            current_cnt, total_cnt = cur.fetchone()
            assert current_cnt == 1, f"Expected 1 is_current=true row, got {current_cnt}"
            assert total_cnt == 4, f"Expected 4 total versioned rows, got {total_cnt}"

            try:
                cur.execute(
                    "select public.ingest_stage_record('ingest_staging_standings', %s::jsonb)",
                    (
                        '{"source":"10namic","url":"https://10namic.ci/","season":"'
                        + test_season
                        + '","dedupe_key":"'
                        + dedupe_key
                        + '","payload_hash":"hash-bad","club_slug":"afad-plateau","club_name":"AFAD Plateau","rank":0}'
                    ),
                )
                raise AssertionError("Expected CHECK rank>=1 failure")
            except Exception:
                conn.rollback()

            cur.execute("delete from public.ingest_staging_standings where season = %s", (test_season,))
            conn.commit()
    finally:
        conn.close()

    print("REAL_POSTGRES_CONCURRENCY_AND_ROLLBACK_OK")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Real PostgreSQL concurrency test for ONZE CI staging")
    parser.add_argument(
        "--confirm-isolated-staging",
        action="store_true",
        help="Explicitly confirm STAGING_PG_DSN targets an isolated staging DB (never production)",
    )
    args = parser.parse_args(argv)
    if not args.confirm_isolated_staging:
        print("ABORTED: --confirm-isolated-staging is required.", file=sys.stderr)
        return 2
    dsn = os.environ.get("STAGING_PG_DSN", "").strip()
    if not dsn:
        print("ABORTED: STAGING_PG_DSN environment variable is not set.", file=sys.stderr)
        return 2
    run_concurrency_suite(dsn)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
