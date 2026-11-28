-- Apply only to isolated QA first. No existing profile or subscription is modified.
begin;
create table public.retention_consent_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  allowed boolean not null,
  consent_version text not null default '2026-11-v1' check (consent_version = '2026-11-v1'),
  recorded_at timestamptz not null default now()
);
create index retention_consent_user_idx on public.retention_consent_events(user_id,id desc);
alter table public.retention_consent_events enable row level security;
revoke all on public.retention_consent_events from public, anon, authenticated;
grant select on public.retention_consent_events to authenticated;
grant insert (user_id, allowed) on public.retention_consent_events to authenticated;
create policy retention_consent_read on public.retention_consent_events for select to authenticated
using (user_id = (select auth.uid()) or (select private.is_docenty_admin()));
create policy retention_consent_own_insert on public.retention_consent_events for insert to authenticated
with check (user_id = (select auth.uid()));
-- Append-only; timestamps and consent version are server-assigned.
create table public.retention_contact_events (
  id bigint generated always as identity primary key,
  profile_id text not null references public.profiles(id) on delete cascade,
  expiry_at timestamptz not null,
  kind text not null check (kind in ('before7','before1','expired','offer','survey')),
  actor_id uuid not null default auth.uid(),
  recorded_at timestamptz not null default now(),
  unique(profile_id, expiry_at, kind)
);
alter table public.retention_contact_events enable row level security;
revoke all on public.retention_contact_events from public, anon, authenticated;
grant select on public.retention_contact_events to authenticated;
grant insert(profile_id, expiry_at, kind) on public.retention_contact_events to authenticated;
create policy retention_contacts_read on public.retention_contact_events for select to authenticated using ((select private.is_docenty_admin()));
create policy retention_contacts_insert on public.retention_contact_events for insert to authenticated with check ((select private.is_docenty_admin()) and actor_id = (select auth.uid()));
-- This table records an administrator's manual confirmation, not provider delivery.
commit;
