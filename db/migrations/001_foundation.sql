-- The website connects as aislehive_app, which can only read tables, and only
-- the rows its current sign-in allows. Every change goes through a function below.

create type member_role as enum ('admin', 'manager', 'accounting', 'team_member');
create type session_kind as enum ('personal', 'pin');

create table stores (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table members (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id),
  name text not null,
  role member_role not null,
  active boolean not null default true,
  pin_hash text,
  pin_failures int not null default 0,
  pin_locked_until timestamptz,
  unique (store_id, id)
);

create table logins (
  email text primary key check (email = lower(email)),
  member_id uuid not null unique references members (id),
  password_hash text not null,
  failures int not null default 0,
  locked_until timestamptz
);

create table devices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id),
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  removed_at timestamptz
);

create table sessions (
  token_hash text primary key,
  store_id uuid not null,
  member_id uuid not null,
  kind session_kind not null,
  device_id uuid references devices (id),
  idle_seconds int,
  last_active_at timestamptz not null default now(),
  expires_at timestamptz not null,
  foreign key (store_id, member_id) references members (store_id, id),
  check (kind = 'personal' or device_id is not null),
  check (device_id is null or idle_seconds is not null)
);

create table items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id),
  name text not null,
  price_cents int not null check (price_cents >= 0),
  unique (store_id, id)
);

-- Costs live apart from items so the database can refuse them separately.
create table item_costs (
  item_id uuid primary key,
  store_id uuid not null,
  cost_cents int not null check (cost_cents >= 0),
  foreign key (store_id, item_id) references items (store_id, id)
);

-- Who is asking -------------------------------------------------------------

create function current_session()
returns table (
  store_id uuid, member_id uuid, member_name text, role member_role,
  kind session_kind, device_id uuid, idle_seconds int
)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.store_id, m.id, m.name, m.role, s.kind, s.device_id, s.idle_seconds
  from sessions s
  join members m on m.id = s.member_id and m.active
  left join devices d on d.id = s.device_id
  where s.token_hash = current_setting('app.session', true)
    and s.expires_at > now()
    and (s.idle_seconds is null or s.last_active_at > now() - make_interval(secs => s.idle_seconds))
    and d.removed_at is null
$$;

create function my_store_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select store_id from current_session()
$$;

create function can_see_costs() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select kind = 'personal' and role in ('admin', 'manager', 'accounting')
    from current_session()
  ), false)
$$;

create function is_store_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select kind = 'personal' and role = 'admin' from current_session()
  ), false)
$$;

-- What each sign-in can read ------------------------------------------------

alter table stores enable row level security;
alter table members enable row level security;
alter table logins enable row level security;
alter table devices enable row level security;
alter table sessions enable row level security;
alter table items enable row level security;
alter table item_costs enable row level security;

create policy own_store on stores for select using (id = (select my_store_id()));
create policy own_store on members for select using (store_id = (select my_store_id()));
create policy own_store on items for select using (store_id = (select my_store_id()));
create policy admin_only on devices for select
  using (store_id = (select my_store_id()) and (select is_store_admin()));
create policy costs_need_personal_login on item_costs for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));

grant select on stores, items, item_costs to aislehive_app;
grant select (id, store_id, name, role, active) on members to aislehive_app;
grant select (id, store_id, name, created_at, removed_at) on devices to aislehive_app;

-- Signing in ----------------------------------------------------------------

-- Each attempt is counted before the password is checked, so many guesses sent
-- at the same moment cannot get past the limit.
create function begin_password_attempt(p_email text)
returns table (member_id uuid, password_hash text)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  return query
  update logins l
  set failures = case when l.locked_until is null then l.failures + 1 else 1 end,
      locked_until = case
        when l.locked_until is null and l.failures + 1 >= 10 then now() + interval '15 minutes'
      end
  where l.email = lower(p_email)
    and (l.locked_until is null or l.locked_until <= now())
    and exists (select 1 from members m where m.id = l.member_id and m.active)
  returning l.member_id, l.password_hash;
end $$;

create function finish_password_sign_in(
  p_member uuid, p_token_hash text, p_device_token_hash text, p_idle_seconds int
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_device uuid;
begin
  update logins set failures = 0, locked_until = null where member_id = p_member;
  select id into v_device from devices
    where token_hash = p_device_token_hash and removed_at is null;
  insert into sessions (token_hash, store_id, member_id, kind, device_id, idle_seconds, expires_at)
  select p_token_hash, m.store_id, m.id, 'personal', v_device,
         case when v_device is not null then p_idle_seconds end,
         now() + case when v_device is null then interval '30 days' else interval '12 hours' end
  from members m where m.id = p_member and m.active;
end $$;

create function device_sign_in_list(p_device_token_hash text)
returns table (store_name text, device_name text, member_id uuid, member_name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select st.name, d.name, m.id, m.name
  from devices d
  join stores st on st.id = d.store_id
  left join members m on m.store_id = d.store_id and m.active and m.pin_hash is not null
  where d.token_hash = p_device_token_hash and d.removed_at is null
  order by m.name
$$;

-- Five wrong PINs lock the person out for 15 minutes. Ten lock them out until
-- an admin sets a new PIN.
create function begin_pin_attempt(p_device_token_hash text, p_member uuid)
returns table (outcome text, pin_hash text)
language plpgsql security definer set search_path = public, pg_temp as $$
declare m members;
begin
  select mm.* into m
  from members mm join devices d on d.store_id = mm.store_id
  where mm.id = p_member and mm.active and mm.pin_hash is not null
    and d.token_hash = p_device_token_hash and d.removed_at is null
  for update of mm;

  if not found then
    return query select 'unknown', null::text;
  elsif m.pin_failures >= 10 then
    return query select 'needs_reset', null::text;
  elsif m.pin_locked_until > now() then
    return query select 'locked', null::text;
  else
    update members set
      pin_failures = m.pin_failures + 1,
      pin_locked_until = case when m.pin_failures + 1 = 5 then now() + interval '15 minutes' end
    where id = m.id;
    return query select 'check', m.pin_hash;
  end if;
end $$;

create function finish_pin_sign_in(
  p_device_token_hash text, p_member uuid, p_token_hash text, p_idle_seconds int
) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update members set pin_failures = 0, pin_locked_until = null where id = p_member;
  insert into sessions (token_hash, store_id, member_id, kind, device_id, idle_seconds, expires_at)
  select p_token_hash, m.store_id, m.id, 'pin', d.id, p_idle_seconds, now() + interval '12 hours'
  from members m join devices d on d.store_id = m.store_id
  where m.id = p_member and m.active
    and d.token_hash = p_device_token_hash and d.removed_at is null;
end $$;

create function record_activity() returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from current_session()) then return false; end if;
  update sessions set last_active_at = now()
    where token_hash = current_setting('app.session', true);
  return true;
end $$;

create function sign_out() returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where token_hash = current_setting('app.session', true)
$$;

-- Admin actions, from a personal login only ---------------------------------

create function team_pin_status()
returns table (member_id uuid, pin_state text)
language sql stable security definer set search_path = public, pg_temp as $$
  select id, case
    when pin_hash is null then 'none'
    when pin_failures >= 10 then 'needs_reset'
    when pin_locked_until > now() then 'locked'
    else 'ok' end
  from members where store_id = my_store_id() and is_store_admin()
$$;

create function admin_reset_pin(p_member uuid, p_pin_hash text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_store_admin() then return false; end if;
  update members set pin_hash = p_pin_hash, pin_failures = 0, pin_locked_until = null
    where id = p_member and store_id = my_store_id() and active;
  if not found then return false; end if;
  delete from sessions where member_id = p_member and kind = 'pin';
  return true;
end $$;

create function admin_add_device(p_name text, p_token_hash text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_store_admin() then return false; end if;
  insert into devices (store_id, name, token_hash) values (my_store_id(), p_name, p_token_hash);
  return true;
end $$;

create function admin_remove_device(p_device uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_store_admin() then return false; end if;
  update devices set removed_at = now()
    where id = p_device and store_id = my_store_id() and removed_at is null;
  return found;
end $$;

revoke execute on all functions in schema public from public;
grant execute on function
  current_session(), my_store_id(), can_see_costs(), is_store_admin(),
  begin_password_attempt(text), finish_password_sign_in(uuid, text, text, int),
  device_sign_in_list(text), begin_pin_attempt(text, uuid),
  finish_pin_sign_in(text, uuid, text, int), record_activity(), sign_out(),
  team_pin_status(), admin_reset_pin(uuid, text), admin_add_device(text, text),
  admin_remove_device(uuid)
to aislehive_app;
