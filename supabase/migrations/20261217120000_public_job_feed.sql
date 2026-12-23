-- Public postings only. User eligibility and fit are never stored here.
create table public.public_job_feed (
  url text not null check (length(url) <= 2000 and url ~ '^https://[A-Za-z0-9.-]+(/[^[:space:]]*)?$'),
  board text not null check (board in ('greenhouse','lever','ashby')),
  slug text not null,
  external_id text not null,
  primary key (board, slug, external_id),
  company text not null,
  title text not null,
  location text not null,
  description text not null,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  refreshed_at timestamptz not null default now()
);
create index public_job_feed_refresh on public.public_job_feed (board, slug, refreshed_at);
create index public_job_feed_order on public.public_job_feed (posted_at desc nulls last, url);
alter table public.public_job_feed enable row level security;
revoke all on public.public_job_feed from public, anon, authenticated;
grant select on public.public_job_feed to authenticated;
create policy read_public_jobs on public.public_job_feed for select to authenticated using (true);
grant select, insert, update, delete on public.public_job_feed to service_role;
