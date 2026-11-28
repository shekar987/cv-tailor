-- 28 Nov 2026: Submitted, unconfirmed; a cold-lead store; an outreach log.
--
-- Additive. The status CHECK gains one value (and its API label). Two new
-- tables, each scoped to the signed-in user, cascade when the account is
-- deleted. Nothing already stored is rewritten.
--
-- Reversible (run by hand):
--
--   update public.applications set status = 'applied' where status in ('submitted_unconfirmed', 'Submitted, unconfirmed');
--   alter table public.applications drop constraint if exists applications_status_check;
--   alter table public.applications add constraint applications_status_check check (status in (
--     'saved', 'applied', 'screening', 'interview', 'assessment', 'offer', 'accepted', 'rejected', 'withdrawn', 'ghosted',
--     'Ready to submit', 'Applied', 'Screening', 'Interview', 'Offer', 'Rejected', 'Withdrawn'
--   ));
--   -- restore public.applications_record_stage from 20261103120000_application_events.sql
--   drop table if exists public.outreach_log;
--   drop table if exists public.cold_leads;

-- 1. Status -----------------------------------------------------------------

alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check check (status in (
  'saved', 'applied', 'submitted_unconfirmed', 'screening', 'interview', 'assessment', 'offer', 'accepted', 'rejected', 'withdrawn', 'ghosted',
  'Ready to submit', 'Applied', 'Submitted, unconfirmed', 'Screening', 'Interview', 'Offer', 'Rejected', 'Withdrawn'
));

-- The stage history ranks Submitted, unconfirmed with Applied (both "sent,
-- not yet in process"). The API label maps to the stored key. Moving the row
-- to Applied keeps this stage in the history.
create or replace function public.applications_record_stage()
returns trigger
language plpgsql
set search_path = ''
as $func$
declare
  stage text := case new.status
    when 'Ready to submit' then 'saved'
    when 'Submitted, unconfirmed' then 'submitted_unconfirmed'
    else lower(new.status)
  end;
  endings constant text[] := array['rejected', 'withdrawn', 'ghosted'];
  history text[];
begin
  select coalesce(array_agg(s order by o), '{}') into history
    from unnest(coalesce(new.stages_reached, '{}')) with ordinality as t(s, o)
  where s <> all (endings)
    and s <> stage
    and (
      stage = any (endings)
      or case s
           when 'saved' then 0 when 'applied' then 1 when 'submitted_unconfirmed' then 1
           when 'screening' then 2 when 'interview' then 3 when 'assessment' then 3
           when 'offer' then 4 when 'accepted' then 5 else 9 end
        <= case stage
           when 'saved' then 0 when 'applied' then 1 when 'submitted_unconfirmed' then 1
           when 'screening' then 2 when 'interview' then 3 when 'assessment' then 3
           when 'offer' then 4 when 'accepted' then 5 else 9 end
    );
  new.stages_reached := history || stage;
  return new;
end;
$func$;

-- 2. Cold leads -------------------------------------------------------------

create table if not exists public.cold_leads (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users(id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 200),
  role             text not null check (char_length(role) between 1 and 200),
  company          text not null check (char_length(company) between 1 and 200),
  email            text not null check (char_length(email) between 3 and 254),
  source_url       text check (source_url is null or char_length(source_url) <= 2000),
  verify_result    text not null check (verify_result in ('VERIFIED_MAILBOX', 'CATCHALL', 'FAIL')),
  last_contact_on  date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint cold_leads_user_email_key unique (user_id, email)
);

create index if not exists cold_leads_user_company_idx on public.cold_leads (user_id, company);

alter table public.cold_leads enable row level security;
drop policy if exists cold_leads_select_own on public.cold_leads;
create policy cold_leads_select_own on public.cold_leads
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists cold_leads_insert_own on public.cold_leads;
create policy cold_leads_insert_own on public.cold_leads
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists cold_leads_update_own on public.cold_leads;
create policy cold_leads_update_own on public.cold_leads
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists cold_leads_delete_own on public.cold_leads;
create policy cold_leads_delete_own on public.cold_leads
  for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.cold_leads from anon;

-- 3. Outreach log (LinkedIn invites and DMs) --------------------------------

create table if not exists public.outreach_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('linkedin_invite', 'linkedin_dm')),
  logged_on   date not null,
  note        text check (note is null or char_length(note) <= 300),
  logged_by   text check (logged_by is null or char_length(logged_by) <= 40),
  created_at  timestamptz not null default now()
);

create index if not exists outreach_log_user_day_idx on public.outreach_log (user_id, logged_on);

alter table public.outreach_log enable row level security;
drop policy if exists outreach_log_select_own on public.outreach_log;
create policy outreach_log_select_own on public.outreach_log
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists outreach_log_insert_own on public.outreach_log;
create policy outreach_log_insert_own on public.outreach_log
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists outreach_log_delete_own on public.outreach_log;
create policy outreach_log_delete_own on public.outreach_log
  for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.outreach_log from anon;
