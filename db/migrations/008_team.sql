-- Adding, inviting and removing staff. Only an admin's own login can do any of it, and nobody can
-- change or remove themselves, so a store always keeps at least one admin.

-- One waiting link for each person. The link itself is never kept, only its scrambled form.
create table invites (
  token_hash text primary key,
  store_id uuid not null,
  member_id uuid not null unique,
  created_by uuid not null,
  expires_at timestamptz not null default now() + interval '7 days',
  foreign key (store_id, member_id) references members (store_id, id),
  foreign key (store_id, created_by) references members (store_id, id)
);

create table access_history (
  seq bigint generated always as identity primary key,
  store_id uuid not null,
  at timestamptz not null default now(),
  actor_id uuid not null,
  member_id uuid not null,
  action text not null check (action in (
    'added', 'role_changed', 'pin_set', 'invited', 'invite_cancelled', 'login_created', 'password_changed', 'removed')),
  role member_role check ((role is not null) = (action in ('added', 'role_changed'))),
  foreign key (store_id, actor_id) references members (store_id, id),
  foreign key (store_id, member_id) references members (store_id, id)
);
create index on access_history (store_id, seq);

create function keep_access_history() returns trigger language plpgsql as $$
begin
  raise exception 'Access history cannot be changed';
end $$;
create trigger keep_access_history before update or delete on access_history
  for each row execute function keep_access_history();

-- The app can't read invites at all.
alter table invites enable row level security;
alter table access_history enable row level security;
create policy admin_only on access_history for select
  using (store_id = (select my_store_id()) and (select is_store_admin()));
grant select on access_history to aislehive_app;

-- Two active people can't share a name, because a shared device shows only names.
create function clean_name(p_name text) returns text language sql immutable as $$
  select btrim(regexp_replace(p_name, '\s+', ' ', 'g'))
$$;

-- Changes to one store's staff happen one at a time. The admin is checked after waiting, so two
-- admins can't remove each other at the same moment.
create function begin_team_change() returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from stores where id = my_store_id() for no key update;
  return is_store_admin();
end $$;

create function add_access_history(p_action text, p_member uuid, p_role member_role default null) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into access_history (store_id, actor_id, member_id, action, role)
  select s.store_id, s.member_id, p_member, p_action, p_role from current_session() s
$$;

-- Replaces team_pin_status, and adds each person's own login and waiting invite.
drop function team_pin_status();
create function team_access()
returns table (member_id uuid, pin_state text, email text, invited_until timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.id, case
    when m.pin_hash is null then 'none'
    when m.pin_failures >= 10 then 'needs_reset'
    when m.pin_locked_until > now() then 'locked'
    else 'ok' end, l.email, i.expires_at
  from members m
  left join logins l on l.member_id = m.id
  left join invites i on i.member_id = m.id and i.expires_at > now()
  where m.store_id = my_store_id() and m.active and is_store_admin()
$$;

create function admin_add_member(p_name text, p_role member_role, p_pin_hash text)
returns table (outcome text, member_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_name text := clean_name(p_name);
  v_id uuid;
begin
  if not begin_team_change() then return query select 'refused', null::uuid; return; end if;
  if v_name is null or v_name = '' or length(v_name) > 60 or p_role is null then
    return query select 'invalid', null::uuid; return;
  end if;
  if exists (select 1 from members m where m.store_id = my_store_id() and m.active
             and lower(clean_name(m.name)) = lower(v_name)) then
    return query select 'name_taken', null::uuid; return;
  end if;
  insert into members (store_id, name, role, pin_hash)
    values (my_store_id(), v_name, p_role, p_pin_hash) returning id into v_id;
  perform add_access_history('added', v_id, p_role);
  return query select 'ok', v_id;
end $$;

-- A link made for a smaller role must not open a bigger one, so changing a role cancels it.
-- Someone who stops being an admin also loses the links they made for others.
create function admin_change_role(p_member uuid, p_role member_role) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_role member_role;
begin
  if not begin_team_change() then return 'refused'; end if;
  if p_role is null then return 'invalid'; end if;
  if p_member = (select member_id from current_session()) then return 'self'; end if;
  select role into v_role from members
    where id = p_member and store_id = my_store_id() and active for update;
  if not found then return 'unknown'; end if;
  if v_role = p_role then return 'ok'; end if;
  update members set role = p_role where id = p_member;
  delete from invites where member_id = p_member or created_by = p_member;
  perform add_access_history('role_changed', p_member, p_role);
  return 'ok';
end $$;

-- The person's name and past work stay. Work still on their phone is held for a manager.
create function admin_remove_member(p_member uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not begin_team_change() then return 'refused'; end if;
  if p_member = (select member_id from current_session()) then return 'self'; end if;
  update members set active = false, pin_hash = null, pin_failures = 0, pin_locked_until = null
    where id = p_member and store_id = my_store_id() and active;
  if not found then return 'unknown'; end if;
  delete from sessions where member_id = p_member;
  delete from logins where member_id = p_member;
  delete from invites where member_id = p_member or created_by = p_member;
  delete from delivery_presence where member_id = p_member;
  perform add_access_history('removed', p_member);
  return 'ok';
end $$;

-- Only the newest link works. For someone who already has a login, it sets a new password.
create function admin_invite(p_member uuid, p_token_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not begin_team_change() then return 'refused'; end if;
  if p_member = (select member_id from current_session()) then return 'self'; end if;
  if not exists (select 1 from members where id = p_member and store_id = my_store_id() and active) then
    return 'unknown';
  end if;
  delete from invites where member_id = p_member;
  insert into invites (token_hash, store_id, member_id, created_by)
    select p_token_hash, s.store_id, p_member, s.member_id from current_session() s;
  perform add_access_history('invited', p_member);
  return 'ok';
end $$;

create function admin_cancel_invite(p_member uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not begin_team_change() then return 'refused'; end if;
  delete from invites where member_id = p_member and store_id = my_store_id();
  if not found then return 'unknown'; end if;
  perform add_access_history('invite_cancelled', p_member);
  return 'ok';
end $$;

create or replace function admin_reset_pin(p_member uuid, p_pin_hash text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not begin_team_change() then return false; end if;
  update members set pin_hash = p_pin_hash, pin_failures = 0, pin_locked_until = null
    where id = p_member and store_id = my_store_id() and active;
  if not found then return false; end if;
  delete from sessions where member_id = p_member and kind = 'pin';
  perform add_access_history('pin_set', p_member);
  return true;
end $$;

-- For whoever holds the link, before they have a login -------------------------

create function invite_info(p_token_hash text)
returns table (member_name text, store_name text, email text)
language sql stable security definer set search_path = public, pg_temp as $$
  select m.name, s.name, l.email
  from invites i
  join members m on m.id = i.member_id and m.active
  join stores s on s.id = i.store_id
  left join logins l on l.member_id = m.id
  where i.token_hash = p_token_hash and i.expires_at > now()
$$;

create function accept_invite(p_token_hash text, p_email text, p_password_hash text)
returns table (outcome text, member_id uuid)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v invites;
  v_had_login boolean;
begin
  -- Waits for any change to this store's staff, then looks at the link again.
  perform 1 from stores where id = (select i.store_id from invites i where i.token_hash = p_token_hash)
    for no key update;
  select i.* into v from invites i join members m on m.id = i.member_id and m.active
    where i.token_hash = p_token_hash and i.expires_at > now();
  if not found then return query select 'unknown', null::uuid; return; end if;

  v_had_login := exists (select 1 from logins l where l.member_id = v.member_id);
  begin
    insert into logins as l (email, member_id, password_hash)
      values (lower(p_email), v.member_id, p_password_hash)
    on conflict on constraint logins_member_id_key do update
      set email = excluded.email, password_hash = excluded.password_hash, failures = 0, locked_until = null;
  exception when unique_violation then
    return query select 'email_taken', null::uuid; return;
  end;
  delete from invites i where i.token_hash = p_token_hash;
  -- A new password signs out every place the old one was used.
  delete from sessions s where s.member_id = v.member_id and s.kind = 'personal';
  insert into access_history (store_id, actor_id, member_id, action)
    values (v.store_id, v.member_id, v.member_id, case when v_had_login then 'password_changed' else 'login_created' end);
  return query select 'ok', v.member_id;
end $$;

revoke execute on function
  keep_access_history(), clean_name(text), begin_team_change(), add_access_history(text, uuid, member_role),
  team_access(), admin_add_member(text, member_role, text), admin_change_role(uuid, member_role),
  admin_remove_member(uuid), admin_invite(uuid, text), admin_cancel_invite(uuid),
  invite_info(text), accept_invite(text, text, text)
from public;
grant execute on function
  team_access(), admin_add_member(text, member_role, text), admin_change_role(uuid, member_role),
  admin_remove_member(uuid), admin_invite(uuid, text), admin_cancel_invite(uuid),
  invite_info(text), accept_invite(text, text, text)
to aislehive_app;
