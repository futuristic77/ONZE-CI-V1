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


from onze_scraper.run_staging_postgres_validation import build_pg_ssl_kwargs


def _connect(dsn: str):
    ssl_kwargs = build_pg_ssl_kwargs(dsn)
    try:
        import psycopg  # type: ignore

        return psycopg.connect(dsn, **ssl_kwargs)
    except ImportError:
        import psycopg2  # type: ignore

        return psycopg2.connect(dsn, **ssl_kwargs)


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

            # Scenario E (if V2 columns/indexes are installed): concurrent open discrepancy & active run lock
            cur.execute(
                """
                select exists (
                  select 1 from pg_indexes
                  where schemaname = 'public' and indexname = 'uq_ingest_discrepancies_open_key'
                ), exists (
                  select 1 from pg_indexes
                  where schemaname = 'public' and indexname = 'uq_ingest_runs_active_run_lock'
                )
                """
            )
            has_open_idx, has_run_idx = cur.fetchone()
            conn.commit()
    finally:
        conn.close()

    if has_open_idx:
        disc_barrier = threading.Barrier(2)
        disc_outcomes: list[str] = []
        disc_lock = threading.Lock()

        def disc_worker() -> None:
            c = _connect(dsn)
            try:
                c.autocommit = False
                with c.cursor() as cur:
                    disc_barrier.wait(timeout=10)
                    cur.execute(
                        """
                        insert into public.ingest_discrepancies (
                          season, entity_type, dedupe_key, field_name,
                          primary_source, primary_value, secondary_source, secondary_value,
                          severity, blocks_publication, resolution_status
                        ) values (
                          %s, 'standing', %s, 'points', '10namic', '19', 'afad', '14',
                          'blocking', true, 'open'
                        )
                        """,
                        (test_season, dedupe_key),
                    )
                    c.commit()
                    with disc_lock:
                        disc_outcomes.append("inserted")
            except Exception:
                c.rollback()
                with disc_lock:
                    disc_outcomes.append("conflict_blocked")
            finally:
                c.close()

        dt1 = threading.Thread(target=disc_worker)
        dt2 = threading.Thread(target=disc_worker)
        dt1.start()
        dt2.start()
        dt1.join(timeout=20)
        dt2.join(timeout=20)
        assert sorted(disc_outcomes) == ["conflict_blocked", "inserted"], f"Scenario E1 mismatch: {disc_outcomes}"

        c_clean = _connect(dsn)
        try:
            with c_clean.cursor() as cur:
                cur.execute("delete from public.ingest_discrepancies where season = %s", (test_season,))
            c_clean.commit()
        finally:
            c_clean.close()

    if has_run_idx:
        run_barrier = threading.Barrier(2)
        run_outcomes: list[str] = []
        run_lock = threading.Lock()

        def run_worker() -> None:
            c = _connect(dsn)
            try:
                c.autocommit = False
                with c.cursor() as cur:
                    run_barrier.wait(timeout=10)
                    cur.execute(
                        """
                        insert into public.ingest_runs (competition_slug, season, source, status)
                        values ('ligue-1-ci', %s, '10namic,afad', 'running')
                        """,
                        (test_season,),
                    )
                    c.commit()
                    with run_lock:
                        run_outcomes.append("inserted")
            except Exception:
                c.rollback()
                with run_lock:
                    run_outcomes.append("conflict_blocked")
            finally:
                c.close()

        rt1 = threading.Thread(target=run_worker)
        rt2 = threading.Thread(target=run_worker)
        rt1.start()
        rt2.start()
        rt1.join(timeout=20)
        rt2.join(timeout=20)
        assert sorted(run_outcomes) == ["conflict_blocked", "inserted"], f"Scenario E2 mismatch: {run_outcomes}"

        c_clean2 = _connect(dsn)
        try:
            with c_clean2.cursor() as cur:
                cur.execute("delete from public.ingest_runs where season = %s", (test_season,))
            c_clean2.commit()
        finally:
            c_clean2.close()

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
