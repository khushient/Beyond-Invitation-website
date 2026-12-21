-- Run as the project database owner. No Auth user, customer or order is modified.
begin;

-- A small index of ordinary admins for listing only. Authorization ALWAYS uses Auth.
create table public.website_admin_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  admin_since timestamptz
);

create table public.website_admin_access_log (
  operation_id uuid primary key default gen_random_uuid(),
  requested_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  actor_id uuid not null,
  target_id uuid not null,
  action text not null check (action in ('grant','revoke')),
  previous_role text not null check (previous_role in ('customer','admin','super_admin')),
  new_role text not null check (new_role in ('customer','admin','super_admin')),
  result text not null check (result in ('pending','succeeded','failed','unchanged','denied')),
  -- Compare the confirmed identity and old role again at commit. Cleared on completion.
  expected_email text,
  expected_role text
);
create index website_admin_recent on public.website_admin_access_log (requested_at desc);
create unique index website_admin_pending on public.website_admin_access_log (target_id)
  where result = 'pending';

create table public.website_admin_limits (
  actor_id uuid not null,
  kind text not null check (kind in ('directory','search','change')),
  window_start timestamptz not null,
  hits integer not null,
  primary key (actor_id, kind)
);

alter table public.website_admin_members enable row level security;
alter table public.website_admin_access_log enable row level security;
alter table public.website_admin_limits enable row level security;
revoke all on public.website_admin_members, public.website_admin_access_log, public.website_admin_limits
  from public, anon, authenticated, service_role;

-- Fixed windows shared by all Netlify instances. One row per actor and purpose.
create function public.website_admin_allow(p_actor uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  used integer;
  minute_start timestamptz := date_trunc('minute', clock_timestamp());
begin
  insert into public.website_admin_limits as l values (p_actor, p_kind, minute_start, 1)
  on conflict (actor_id, kind) do update
    set window_start = excluded.window_start,
        hits = case when l.window_start = excluded.window_start then l.hits + 1 else 1 end
  returning hits into used;
  return used <= case p_kind when 'change' then 12 when 'search' then 30 else 60 end;
end;
$$;

-- Supabase normalizes website email identities to lowercase. Use the Auth email
-- index for non-enterprise-SSO users, including email/password and Google.
create function public.website_admin_find(p_email text)
returns uuid language sql stable security definer set search_path = '' as $$
  select id from auth.users
  where email = lower(btrim(p_email)) and not is_sso_user and not is_anonymous
    and deleted_at is null and email <> '';
$$;

-- A reservation is NOT permission to change a user directly via SQL. Only the
-- server calls Auth Admin, after confirming the chosen UUID and email here.
create function public.website_admin_begin(
  p_actor uuid, p_target uuid, p_email text, p_action text, p_owners uuid[], p_legacy uuid[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target record;
  previous text;
  desired text;
  outcome text := 'pending';
  operation uuid;
begin
  if (p_actor = any(p_owners)) is not true or p_action not in ('grant', 'revoke') then
    return jsonb_build_object('result', 'denied');
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger where tgrelid = 'auth.users'::regclass
    and tgname = 'website_admin_sync' and tgenabled in ('O','A')) then
    raise exception 'Admin audit unavailable';
  end if;
  -- Serialize reservations and re-read after acquiring the per-target lock.
  perform pg_advisory_xact_lock(hashtextextended(p_target::text, 0));
  update public.website_admin_access_log set result = 'failed', completed_at = clock_timestamp(),
    expected_email = null, expected_role = null
    where target_id = p_target and result = 'pending' and requested_at <= clock_timestamp() - interval '2 minutes';
  if exists (select 1 from public.website_admin_access_log where target_id = p_target and result = 'pending') then
    return jsonb_build_object('result', 'busy');
  end if;
  select lower(coalesce(email,'')) as email, email_confirmed_at, banned_until,
         raw_app_meta_data->>'role' as stored_role
    into target from auth.users where id = p_target and deleted_at is null and not is_anonymous;
  if not found then return jsonb_build_object('result', 'missing'); end if;
  previous := case when p_target = any(p_owners) then 'super_admin'
    when target.stored_role = 'admin' or
      (target.stored_role is distinct from 'customer' and p_target = any(p_legacy)) then 'admin'
    else 'customer' end;
  desired := case when p_action = 'grant' then 'admin' else 'customer' end;
  if p_actor = p_target or previous = 'super_admin' then
    outcome := 'denied';
  elsif target.email is distinct from p_email or
    (p_action = 'grant' and (target.email = '' or target.email_confirmed_at is null or target.banned_until > now())) then
    outcome := 'failed';
  elsif (p_action = 'grant' and target.stored_role = 'admin') or
        (p_action = 'revoke' and previous = 'customer') then
    outcome := 'unchanged';
  end if;
  insert into public.website_admin_access_log
    (actor_id, target_id, action, previous_role, new_role, result, completed_at, expected_email, expected_role)
  values (p_actor, p_target, p_action, previous, desired, outcome,
    case when outcome <> 'pending' then clock_timestamp() end,
    case when outcome = 'pending' then target.email end,
    case when outcome = 'pending' then target.stored_role end)
  returning operation_id into operation;
  return jsonb_build_object('result', outcome, 'operation', operation);
end;
$$;

-- The opaque operation UUID contains no identity or credentials. Auth merges
-- the two server-supplied keys. If the audit write fails, Auth rolls back too.
create function public.website_admin_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  prior text;
  granted_at timestamptz;
begin
  if tg_op = 'UPDATE' and new.raw_app_meta_data->>'bi_admin_operation' is not null and
      new.raw_app_meta_data->>'bi_admin_operation' is distinct from old.raw_app_meta_data->>'bi_admin_operation' then
    update public.website_admin_access_log set result = 'succeeded', completed_at = clock_timestamp(),
      expected_email = null, expected_role = null
    where operation_id = (new.raw_app_meta_data->>'bi_admin_operation')::uuid
      and target_id = new.id and actor_id <> new.id and result = 'pending'
      and requested_at > clock_timestamp() - interval '2 minutes'
      and expected_email = lower(coalesce(new.email,''))
      and expected_role is not distinct from (old.raw_app_meta_data->>'role')
      and new_role = new.raw_app_meta_data->>'role'
      and new.deleted_at is null and not new.is_anonymous
      and (action = 'revoke' or (new.email_confirmed_at is not null and
        (new.banned_until is null or new.banned_until <= now())))
      and (coalesce(old.raw_app_meta_data,'{}'::jsonb) - 'role' - 'bi_admin_operation')
        = (new.raw_app_meta_data - 'role' - 'bi_admin_operation')
    returning previous_role, completed_at into prior, granted_at;
    if not found then raise exception 'Admin change could not be verified'; end if;
  end if;

  if new.raw_app_meta_data->>'role' = 'admin' then
    insert into public.website_admin_members (user_id, admin_since)
      values (new.id, case when prior = 'customer' then granted_at end)
      on conflict (user_id) do nothing;
  elsif tg_op = 'UPDATE' and old.raw_app_meta_data->>'role' = 'admin' then
    delete from public.website_admin_members where user_id = new.id;
  end if;
  return new;
end;
$$;
create trigger website_admin_sync after insert or update of raw_app_meta_data on auth.users
  for each row execute function public.website_admin_sync();

insert into public.website_admin_members(user_id)
  select id from auth.users where raw_app_meta_data->>'role' = 'admin'
  on conflict do nothing;

-- If the network failed after Auth committed, report success. Otherwise close
-- the reservation. A delayed Auth request can no longer commit against it.
create function public.website_admin_resolve(p_actor uuid, p_operation uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  update public.website_admin_access_log set result = 'failed', completed_at = clock_timestamp(),
    expected_email = null, expected_role = null
    where operation_id = p_operation and actor_id = p_actor and result = 'pending';
  return (select result from public.website_admin_access_log where operation_id = p_operation and actor_id = p_actor);
end;
$$;

create function public.website_admin_directory(p_owners uuid[], p_legacy uuid[], p_query text, p_page integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  -- Recover abandoned reservations even if the application process crashed.
  update public.website_admin_access_log set result = 'failed', completed_at = clock_timestamp(),
    expected_email = null, expected_role = null
    where result = 'pending' and requested_at <= clock_timestamp() - interval '2 minutes';
  return (
    with candidates as (
      select user_id as id from public.website_admin_members
      union select unnest(p_owners)
      union select unnest(p_legacy)
    ), staff as materialized (
      select u.id, coalesce(u.email,'') as email,
        left(coalesce(nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
          nullif(btrim(u.raw_user_meta_data->>'name'),'')),120) as name,
        u.email_confirmed_at is not null as verified, u.created_at as "registeredAt",
        u.last_sign_in_at as "lastSignIn",
        case when u.id = any(p_owners) then 'super_admin' else 'admin' end as role,
        case when not (u.id = any(p_owners)) then m.admin_since end as "adminSince",
        not (u.id = any(p_owners)) and (u.raw_app_meta_data->>'role') is distinct from 'admin' as legacy
      from candidates c join auth.users u on u.id = c.id
      left join public.website_admin_members m on m.user_id = u.id
      where not u.is_anonymous and u.deleted_at is null and
        (u.id = any(p_owners) or u.raw_app_meta_data->>'role' = 'admin' or
          (u.id = any(p_legacy) and (u.raw_app_meta_data->>'role') is distinct from 'customer'))
    ), matches as (
      select * from staff where strpos(lower(email), lower(p_query)) > 0
        or strpos(lower(name), lower(p_query)) > 0
    ), page as (
      select * from matches order by role desc, lower(email), id
      limit 20 offset (greatest(1, least(p_page, 1000000)) - 1) * 20
    ), recent as (
      select requested_at as "requestedAt", completed_at as "completedAt", actor_id as "actorId",
        target_id as "targetId", action, previous_role as "previousRole", new_role as "newRole", result,
        (select email from auth.users where id = actor_id and deleted_at is null) as "actorEmail",
        (select email from auth.users where id = target_id and deleted_at is null) as "targetEmail"
      from public.website_admin_access_log order by requested_at desc limit 20
    )
    select jsonb_build_object(
      'total', (select count(*) from staff),
      'superAdmins', (select count(*) from staff where role = 'super_admin'),
      'matching', (select count(*) from matches),
      'users', coalesce((select jsonb_agg(page order by role desc, lower(email), id) from page), '[]'::jsonb),
      'history', coalesce((select jsonb_agg(recent order by "requestedAt" desc) from recent), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.website_admin_sync() from public, anon, authenticated, service_role;
revoke all on function public.website_admin_allow(uuid,text), public.website_admin_find(text),
  public.website_admin_begin(uuid,uuid,text,text,uuid[],uuid[]), public.website_admin_resolve(uuid,uuid),
  public.website_admin_directory(uuid[],uuid[],text,integer) from public, anon, authenticated;
grant execute on function public.website_admin_allow(uuid,text), public.website_admin_find(text),
  public.website_admin_begin(uuid,uuid,text,text,uuid[],uuid[]), public.website_admin_resolve(uuid,uuid),
  public.website_admin_directory(uuid[],uuid[],text,integer) to service_role;

commit;
