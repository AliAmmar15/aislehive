-- Foundation: stores, staff, sign-in and separated store data.
--
-- How the separation works:
--   * The app connects as "aislehive_app", which owns nothing and cannot bypass these rules.
--   * For each request the app passes only the sign-in token (hashed). The database looks up
--     who that is, which store they belong to and their role. The app never says
--     "show me store X", so a mistake in a screen cannot open another store.
--   * The app may only read tables. Every change goes through a function below that checks
--     the person's role first and writes to access_log.

create extension if not exists pgcrypto with schema public;
create schema app;

-- Tables ---------------------------------------------------------------

create table stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table staff (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores,
  name text not null check (length(name) between 1 and 60),
  role text not null check (role in ('admin', 'manager', 'accounting', 'team_member')),
  active boolean not null default true,
  -- Personal login (optional)
  email text unique check (email = lower(email)),
  password_hash text,
  password_failures int not null default 0,
  password_locked_until timestamptz,
  -- PIN for shared store devices
  pin_hash text,
  pin_is_temporary boolean not null default true,
  pin_failures int not null default 0,
  pin_locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (store_id, id),
  check ((email is null) = (password_hash is null))
);
-- Two active people with the same name could not be told apart on the shared device.
create unique index staff_one_active_name on staff (store_id, lower(name)) where active;

create table devices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores,
  name text not null check (length(name) between 1 and 60),
  token_hash text not null unique,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (store_id, id),
  foreign key (store_id, created_by) references staff (store_id, id)
);

create table sessions (
  token_hash text primary key,
  store_id uuid not null references stores,
  staff_id uuid not null,
  method text not null check (method in ('password', 'pin')),
  device_id uuid,                       -- set for PIN sign-ins
  on_shared_device boolean not null,    -- decides how soon the session goes idle
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Linking store and person together means a row can never mix two stores.
  foreign key (store_id, staff_id) references staff (store_id, id),
  foreign key (store_id, device_id) references devices (store_id, id),
  check (method = 'password' or (device_id is not null and on_shared_device))
);
create index on sessions (staff_id);

create table invites (
  token_hash text primary key,
  store_id uuid not null references stores,
  staff_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (store_id, staff_id) references staff (store_id, id),
  foreign key (store_id, created_by) references staff (store_id, id)
);

create table access_log (
  id bigint generated always as identity primary key,
  store_id uuid not null references stores,
  at timestamptz not null default now(),
  actor_id uuid not null,
  action text not null,
  subject_id uuid,
  detail text,
  foreign key (store_id, actor_id) references staff (store_id, id),
  foreign key (store_id, subject_id) references staff (store_id, id)
);

create table items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores,
  name text not null,
  size text not null,
  price_cents int not null check (price_cents >= 0),
  source text not null,
  sharing_allowed boolean not null default false,
  unique (store_id, id)
);

-- Costs live in their own table so the database can hide them from whole roles.
create table item_costs (
  item_id uuid primary key,
  store_id uuid not null references stores,
  cost_cents int not null check (cost_cents >= 0),
  source text not null,
  sharing_allowed boolean not null default false,
  foreign key (store_id, item_id) references items (store_id, id)
);

-- Who is asking? -------------------------------------------------------

-- The live session for this request, or no row. Removed staff, removed devices and idle
-- sessions stop counting here, so they lose access on their very next request.
create function app.live_session()
returns table (staff_id uuid, store_id uuid, name text, role text, method text,
               on_shared_device boolean, needs_new_pin boolean)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, p.store_id, p.name, p.role, s.method, s.on_shared_device,
         s.method = 'pin' and p.pin_is_temporary
  from sessions s
  join staff p on p.id = s.staff_id and p.store_id = s.store_id and p.active
  left join devices d on d.id = s.device_id
  where s.token_hash = current_setting('app.session', true)
    and (s.device_id is null or d.revoked_at is null)
    and s.last_seen_at > now() - case when s.on_shared_device
          then interval '5 minutes' else interval '30 days' end
$$;

-- Null until a temporary PIN has been replaced, so nothing in the store opens before then.
create function app.current_store_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select store_id from app.live_session() where not needs_new_pin
$$;

create function app.current_staff_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select staff_id from app.live_session() where not needs_new_pin
$$;

-- A PIN is never enough for admin work or costs, whatever the person's role.
create function app.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select from app.live_session() where method = 'password' and role = 'admin')
$$;

create function app.can_see_costs() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select from app.live_session()
    where method = 'password' and role in ('admin', 'manager', 'accounting'))
$$;

-- Row rules ------------------------------------------------------------

alter table stores enable row level security;
alter table staff enable row level security;
alter table devices enable row level security;
alter table sessions enable row level security;
alter table invites enable row level security;
alter table access_log enable row level security;
alter table items enable row level security;
alter table item_costs enable row level security;

create policy own_store on stores for select
  using (id = (select app.current_store_id()));
create policy admin_or_self on staff for select
  using (store_id = (select app.current_store_id())
    and ((select app.is_admin()) or id = (select app.current_staff_id())));
create policy admin_only on devices for select
  using (store_id = (select app.current_store_id()) and (select app.is_admin()));
create policy admin_only on access_log for select
  using (store_id = (select app.current_store_id()) and (select app.is_admin()));
create policy own_store on items for select
  using (store_id = (select app.current_store_id()));
create policy cost_roles_only on item_costs for select
  using (store_id = (select app.current_store_id()) and (select app.can_see_costs()));
-- sessions and invites have no policy: the app can never read them directly.

-- Signing in -----------------------------------------------------------

create function app.start_session(p_staff staff, p_method text, p_device uuid, p_shared boolean, p_token text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Replace whatever this browser was signed in as, and clear out old rows.
  delete from sessions where token_hash = current_setting('app.session', true)
    or last_seen_at < now() - interval '30 days';
  insert into sessions (token_hash, store_id, staff_id, method, device_id, on_shared_device)
  values (p_token, p_staff.store_id, p_staff.id, p_method, p_device, p_shared);
end $$;

-- p_secret is the password after the app has scrambled it, so the real one never gets here.
create function app.sign_in_password(p_email text, p_secret text, p_device_token text, p_token text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare p staff;
begin
  select * into p from staff where email = lower(trim(p_email)) and active for update;
  if not found then
    perform crypt(p_secret, gen_salt('bf', 11)); -- take the same time as a real check
    return 'wrong';
  end if;
  if crypt(p_secret, p.password_hash) <> p.password_hash or p.password_locked_until > now() then
    if p.password_locked_until is null or p.password_locked_until <= now() then
      update staff set
        password_failures = case when p.password_failures + 1 >= 10 then 0 else p.password_failures + 1 end,
        password_locked_until = case when p.password_failures + 1 >= 10 then now() + interval '15 minutes' end
      where id = p.id;
    end if;
    return 'wrong';
  end if;
  update staff set password_failures = 0, password_locked_until = null where id = p.id;
  perform app.start_session(p, 'password', null,
    exists (select from devices where token_hash = p_device_token and revoked_at is null), p_token);
  return 'ok';
end $$;

-- The names shown on a registered shared device before anyone signs in.
create function app.device_people(p_device_token text)
returns table (store_name text, device_name text, staff_id uuid, name text)
language sql stable security definer set search_path = public, pg_temp as $$
  select s.name, d.name, p.id, p.name
  from devices d join stores s on s.id = d.store_id
  join staff p on p.store_id = d.store_id and p.active and p.pin_hash is not null
  where d.token_hash = p_device_token and d.revoked_at is null
  order by p.name
$$;

create function app.sign_in_pin(p_device_token text, p_staff_id uuid, p_secret text, p_token text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare p staff; d devices;
begin
  select * into d from devices where token_hash = p_device_token and revoked_at is null;
  if not found then return 'no_device'; end if;
  select * into p from staff
    where id = p_staff_id and store_id = d.store_id and active and pin_hash is not null for update;
  if not found then return 'wrong'; end if;
  if p.pin_locked_until > now() then return 'locked'; end if;
  if crypt(p_secret, p.pin_hash) <> p.pin_hash then
    if p.pin_failures + 1 >= 5 then
      update staff set pin_failures = 0, pin_locked_until = now() + interval '15 minutes' where id = p.id;
      return 'locked';
    end if;
    update staff set pin_failures = pin_failures + 1 where id = p.id;
    return 'wrong';
  end if;
  update staff set pin_failures = 0, pin_locked_until = null where id = p.id;
  perform app.start_session(p, 'pin', d.id, true, p_token);
  return 'ok';
end $$;

create function app.sign_out() returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from sessions where token_hash = current_setting('app.session', true)
$$;

-- Keeps an active session from going idle. Cannot revive one that already has.
create function app.touch_session() returns void
language sql security definer set search_path = public, pg_temp as $$
  update sessions set last_seen_at = now()
  where token_hash = current_setting('app.session', true)
    and last_seen_at < now() - interval '10 seconds'
    and exists (select from app.live_session())
$$;

-- Only for someone who has just signed in with a temporary PIN.
create function app.choose_pin(p_secret text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare p staff;
begin
  select staff.* into p from staff join app.live_session() s on s.staff_id = staff.id
    where s.needs_new_pin for update of staff;
  if not found then raise exception 'not allowed' using errcode = '42501'; end if;
  if crypt(p_secret, p.pin_hash) = p.pin_hash then return 'same'; end if;
  update staff set pin_hash = crypt(p_secret, gen_salt('bf', 11)), pin_is_temporary = false where id = p.id;
  return 'ok';
end $$;

create function app.invite_info(p_invite text)
returns table (name text, store_name text, email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select p.name, s.name, p.email from invites i
  join staff p on p.id = i.staff_id and p.active join stores s on s.id = i.store_id
  where i.token_hash = p_invite and i.expires_at > now()
$$;

create function app.accept_invite(p_invite text, p_email text, p_secret text, p_device_token text, p_token text)
returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare p staff;
begin
  select staff.* into p from staff join invites i on i.staff_id = staff.id
    where i.token_hash = p_invite and i.expires_at > now() and staff.active for update;
  if not found then return 'bad_invite'; end if;
  begin
    update staff set email = lower(trim(p_email)), password_hash = crypt(p_secret, gen_salt('bf', 11)),
      password_failures = 0, password_locked_until = null where id = p.id;
  exception when unique_violation then return 'email_taken';
  end;
  delete from invites where staff_id = p.id;
  -- A new password signs out every place the old one was used.
  delete from sessions where staff_id = p.id and method = 'password';
  insert into access_log (store_id, actor_id, action, subject_id)
    values (p.store_id, p.id, 'login_created', p.id);
  perform app.start_session(p, 'password', null,
    exists (select from devices where token_hash = p_device_token and revoked_at is null), p_token);
  return 'ok';
end $$;

-- Admin changes --------------------------------------------------------

-- Checks the caller is an admin with a personal login. Locking the store row makes access
-- changes happen one at a time, so two admins cannot remove each other at the same moment.
create function app.begin_admin_change() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.current_store_id();
begin
  perform from stores where id = v_store for update;
  if not app.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return v_store;
end $$;

create function app.log_change(p_action text, p_subject uuid, p_detail text default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into access_log (store_id, actor_id, action, subject_id, detail)
  values (app.current_store_id(), app.current_staff_id(), p_action, p_subject, p_detail)
$$;

create function app.add_staff(p_name text, p_role text, p_pin_secret text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change(); v_id uuid;
begin
  insert into staff (store_id, name, role, pin_hash)
    values (v_store, trim(p_name), p_role, crypt(p_pin_secret, gen_salt('bf', 11))) returning id into v_id;
  perform app.log_change('added', v_id, p_role);
  return 'ok';
exception when unique_violation then return 'name_taken';
end $$;

create function app.reset_pin(p_staff_id uuid, p_pin_secret text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change();
begin
  update staff set pin_hash = crypt(p_pin_secret, gen_salt('bf', 11)), pin_is_temporary = true,
    pin_failures = 0, pin_locked_until = null
    where id = p_staff_id and store_id = v_store and active;
  if not found then return 'not_found'; end if;
  delete from sessions where staff_id = p_staff_id and method = 'pin';
  perform app.log_change('pin_reset', p_staff_id);
  return 'ok';
end $$;

create function app.change_role(p_staff_id uuid, p_role text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change();
begin
  -- Admins cannot change themselves, so a store always keeps at least one.
  if p_staff_id = app.current_staff_id() then return 'self'; end if;
  update staff set role = p_role where id = p_staff_id and store_id = v_store and active;
  if not found then return 'not_found'; end if;
  perform app.log_change('role_changed', p_staff_id, p_role);
  return 'ok';
end $$;

create function app.remove_access(p_staff_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change();
begin
  if p_staff_id = app.current_staff_id() then return 'self'; end if;
  update staff set active = false, email = null, password_hash = null, pin_hash = null
    where id = p_staff_id and store_id = v_store and active;
  if not found then return 'not_found'; end if;
  delete from sessions where staff_id = p_staff_id;
  delete from invites where staff_id = p_staff_id;
  perform app.log_change('access_removed', p_staff_id);
  return 'ok';
end $$;

create function app.create_invite(p_staff_id uuid, p_invite text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change();
begin
  perform from staff where id = p_staff_id and store_id = v_store and active;
  if not found then return 'not_found'; end if;
  delete from invites where staff_id = p_staff_id; -- only the newest link works
  insert into invites (token_hash, store_id, staff_id, created_by)
    values (p_invite, v_store, p_staff_id, app.current_staff_id());
  perform app.log_change('invited', p_staff_id);
  return 'ok';
end $$;

-- Registering ends the admin's session, so the tablet is not left signed in as the owner.
create function app.register_device(p_name text, p_device_token text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change();
begin
  insert into devices (store_id, name, token_hash, created_by)
    values (v_store, trim(p_name), p_device_token, app.current_staff_id());
  perform app.log_change('device_added', null, trim(p_name));
  perform app.sign_out();
  return 'ok';
end $$;

create function app.remove_device(p_device_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := app.begin_admin_change(); v_name text;
begin
  update devices set revoked_at = now()
    where id = p_device_id and store_id = v_store and revoked_at is null returning name into v_name;
  if not found then return 'not_found'; end if;
  delete from sessions where device_id = p_device_id;
  perform app.log_change('device_removed', null, v_name);
  return 'ok';
end $$;

-- What the app's account may use ---------------------------------------

revoke all on schema public from public;
revoke all on all functions in schema app from public;
grant usage on schema public, app to aislehive_app;

grant select on stores, access_log, items, item_costs to aislehive_app;
grant select (id, store_id, name, created_at, revoked_at) on devices to aislehive_app;
-- Password and PIN hashes are left out: the app cannot read them at all.
grant select (id, store_id, name, role, active, email, pin_is_temporary, pin_locked_until) on staff to aislehive_app;

grant execute on function
  app.live_session(), app.current_store_id(), app.current_staff_id(), app.is_admin(), app.can_see_costs(),
  app.sign_in_password(text, text, text, text), app.device_people(text), app.sign_in_pin(text, uuid, text, text),
  app.sign_out(), app.touch_session(), app.choose_pin(text), app.invite_info(text),
  app.accept_invite(text, text, text, text, text), app.add_staff(text, text, text), app.reset_pin(uuid, text),
  app.change_role(uuid, text), app.remove_access(uuid), app.create_invite(uuid, text),
  app.register_device(text, text), app.remove_device(uuid)
to aislehive_app;
