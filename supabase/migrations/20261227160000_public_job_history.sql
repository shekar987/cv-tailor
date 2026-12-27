-- File only. Enable the new readers only after approval and installation.
begin;
alter table public.public_job_feed drop constraint if exists public_job_feed_board_check;
alter table public.public_job_feed add constraint public_job_feed_board_check
  check (board in ('greenhouse','lever','ashby','teamtailor','pinpoint','jobsacuk'));
alter table public.apply_jobs drop constraint if exists apply_jobs_ats_check;
alter table public.apply_jobs add constraint apply_jobs_ats_check
  check (ats in ('greenhouse','lever','ashby','workday','pinpoint','workable','teamtailor','other','unknown'));

create table if not exists public.public_job_history (
  company text not null,
  title text not null,
  location text not null,
  first_seen_at timestamptz not null,
  last_seen_at timestamptz not null,
  last_closed_at timestamptz,
  times_posted integer not null default 1 check (times_posted > 0),
  primary key (company, title, location)
);
alter table public.public_job_history enable row level security;
revoke all on public.public_job_history from public, anon, authenticated;
grant select on public.public_job_history to authenticated;
grant select, insert, update, delete on public.public_job_history to service_role;
drop policy if exists read_public_job_history on public.public_job_history;
create policy read_public_job_history on public.public_job_history for select to authenticated using (true);
commit;

-- Rollback: switch off first. Archive the history and new board rows, then remove
-- the new feed rows and reclassify any queued teamtailor ATS values as other.
-- Restore the two checks above without the new names and drop public.public_job_history.
