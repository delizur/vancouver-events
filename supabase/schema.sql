-- Vancouver Events: accounts, each person's own data, and suggestions.
--
-- Paste all of this into Supabase → SQL Editor → New query, and press Run.
-- Running it again is safe (it only adds what's missing and resets the rules).
--
-- Who can do what (row-level security; nobody signed out can read anything):
--   profiles     everyone signed in reads names (for later social features);
--                you change your own name; only the owner changes roles.
--   user_data    yours only: likes, removals, own events, your fixes, settings.
--   suggestions  you add your own (pending); you see your own and every
--                approved one; the owner sees, approves and rejects all.
--   app_secrets  the events file's password, readable by anyone signed in.
--                Written only by the nightly collection (with the secret key).

-- --- profiles -------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now()
);

-- A profile for every new account (invited people), named from Google or the email.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Is the person signed in the owner?
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner');
$$;

-- A member can't make themselves the owner. (The SQL Editor, where nobody is
-- signed in, can: that's how the owner is set.)
create or replace function public.keep_role() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.role is distinct from old.role and auth.uid() is not null and not public.is_owner() then
    new.role := old.role;
  end if;
  return new;
end $$;

drop trigger if exists profiles_keep_role on public.profiles;
create trigger profiles_keep_role before update on public.profiles
  for each row execute function public.keep_role();

alter table public.profiles enable row level security;
drop policy if exists "profiles: read" on public.profiles;
create policy "profiles: read" on public.profiles for select to authenticated using (true);
drop policy if exists "profiles: own name" on public.profiles;
create policy "profiles: own name" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_owner()) with check (id = auth.uid() or public.is_owner());

-- --- each person's own data ----------------------------------------------------------
-- One row per thing: kind is 'like', 'remove', 'mine' (own event), 'typefix',
-- 'areafix' or 'setting'; key says which (an event id, a venue, "types"...).
-- Deleting sets `deleted` so a phone that was offline learns about it.

create table if not exists public.user_data (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('like', 'remove', 'mine', 'typefix', 'areafix', 'setting')),
  key text not null check (length(key) between 1 and 500),
  value jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);
create index if not exists user_data_changed on public.user_data (user_id, updated_at);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists user_data_touch on public.user_data;
create trigger user_data_touch before insert or update on public.user_data
  for each row execute function public.touch_updated_at();

alter table public.user_data enable row level security;
drop policy if exists "user_data: own" on public.user_data;
create policy "user_data: own" on public.user_data for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- --- suggestions (and the owner's approvals) ----------------------------------------------
-- kind: 'type', 'area', 'remove', 'restore' or 'idea'; payload is what the app
-- sends today in a GitHub issue. The owner's own come in approved.

create table if not exists public.suggestions (
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users on delete set null,
  kind text not null check (kind in ('type', 'area', 'remove', 'restore', 'idea')),
  payload jsonb not null,
  note text check (length(note) <= 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users on delete set null
);
create index if not exists suggestions_status on public.suggestions (status, created_at);
-- Set by the nightly collection once an approved fix is saved in the
-- repository's correction files (result: what it said, shown to the owner).
alter table public.suggestions add column if not exists saved_at timestamptz;
alter table public.suggestions add column if not exists result text;

-- People in the app can't set those, or change what a suggestion says or whose
-- it is (the owner only decides: status). The collection (no signed-in person) can.
create or replace function public.suggestions_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.saved_at := null;
      new.result := null;
    else
      new.saved_at := old.saved_at;
      new.result := old.result;
      new.payload := old.payload;
      new.kind := old.kind;
      new.user_id := old.user_id;
      new.note := old.note;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists suggestions_guard on public.suggestions;
create trigger suggestions_guard before insert or update on public.suggestions
  for each row execute function public.suggestions_guard();

alter table public.suggestions enable row level security;
drop policy if exists "suggestions: read" on public.suggestions;
create policy "suggestions: read" on public.suggestions for select to authenticated
  using (user_id = auth.uid() or status = 'approved' or public.is_owner());
drop policy if exists "suggestions: add" on public.suggestions;
create policy "suggestions: add" on public.suggestions for insert to authenticated
  with check (user_id = auth.uid() and (status = 'pending' or public.is_owner()));
drop policy if exists "suggestions: decide" on public.suggestions;
create policy "suggestions: decide" on public.suggestions for update to authenticated
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "suggestions: withdraw" on public.suggestions;
create policy "suggestions: withdraw" on public.suggestions for delete to authenticated
  using ((user_id = auth.uid() and status = 'pending') or public.is_owner());

-- --- the events file's password ---------------------------------------------------------------

create table if not exists public.app_secrets (
  name text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.app_secrets enable row level security;
drop policy if exists "app_secrets: read" on public.app_secrets;
create policy "app_secrets: read" on public.app_secrets for select to authenticated using (true);
-- No insert/update policy: only the secret key (the nightly collection) writes it.

-- --- access for signed-in people only ------------------------------------------------------
-- (The rules above still decide which rows; signed-out visitors get nothing.)

revoke all on public.profiles, public.user_data, public.suggestions, public.app_secrets from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_data to authenticated;
grant select, insert, update, delete on public.suggestions to authenticated;
grant select on public.app_secrets to authenticated;
