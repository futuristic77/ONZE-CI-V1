begin;
drop policy if exists "Admins can read football sync runs" on public.football_sync_runs;
create policy "Admins can read football sync runs"
  on public.football_sync_runs for select to authenticated
  using (((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
commit;
