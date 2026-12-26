-- A delivery is a history of events that are only ever added. The app works out
-- counts and problems from that history, so a correction never hides what came before.

create table vendors (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id),
  name text not null check (length(name) between 1 and 80),
  unique (store_id, id)
);
create unique index vendor_names on vendors (store_id, lower(name));

create table deliveries (
  id uuid primary key,
  store_id uuid not null references stores (id),
  vendor_id uuid not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (store_id, id),
  foreign key (store_id, vendor_id) references vendors (store_id, id)
);
create index on deliveries (store_id, created_at desc);

-- An upload pass can only add to deliveries, as one person, from one browser.
create table upload_passes (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  store_id uuid not null,
  member_id uuid not null,
  browser_hash text not null,
  device_id uuid references devices (id),
  expires_at timestamptz not null default now() + interval '7 days',
  used_bytes bigint not null default 0,
  used_entries int not null default 0,
  foreign key (store_id, member_id) references members (store_id, id)
);

create type upload_status as enum ('accepted', 'held', 'rejected');

create table delivery_events (
  id uuid primary key,
  seq bigint generated always as identity unique,
  store_id uuid not null,
  delivery_id uuid not null,
  member_id uuid not null,
  pass_id uuid references upload_passes (id),
  kind text not null check (kind in (
    'start', 'no_photo', 'page', 'line', 'line_removed', 'count', 'problem', 'driver',
    'finish', 'correction', 'retake'
  )),
  -- Everyone in the store reads the history, so no dollar amount may be written into it.
  data jsonb not null check (
    jsonb_typeof(data) = 'object' and length(data::text) <= 4000 and data::text !~ '[$€£]'
  ),
  made_at timestamptz not null,
  received_at timestamptz not null default now(),
  status upload_status not null default 'accepted',
  foreign key (store_id, delivery_id) references deliveries (store_id, id),
  foreign key (store_id, member_id) references members (store_id, id)
);
create index on delivery_events (delivery_id, seq);

create function keep_history() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.status = 'held'
     and to_jsonb(old) - 'status' - 'seq' = to_jsonb(new) - 'status' - 'seq' then
    return new;
  end if;
  raise exception 'Delivery history cannot be changed';
end $$;
create trigger keep_history before update or delete on delivery_events
  for each row execute function keep_history();

create table delivery_photos (
  id uuid primary key,
  store_id uuid not null,
  delivery_id uuid not null,
  member_id uuid not null,
  pass_id uuid not null references upload_passes (id),
  saved_at timestamptz not null default now(),
  status upload_status not null default 'accepted',
  unique (store_id, id),
  foreign key (store_id, delivery_id) references deliveries (store_id, id)
);
create index on delivery_photos (delivery_id);

-- The locked pictures live apart, so the database can refuse them separately.
create table delivery_photo_files (
  photo_id uuid primary key,
  store_id uuid not null,
  key_id text not null,
  locked_key bytea not null,
  iv bytea not null,
  sealed bytea not null,
  foreign key (store_id, photo_id) references delivery_photos (store_id, id)
);
alter table delivery_photo_files alter column sealed set storage external;

create table delivery_presence (
  delivery_id uuid not null,
  member_id uuid not null,
  store_id uuid not null,
  seen_at timestamptz not null default now(),
  primary key (delivery_id, member_id),
  foreign key (store_id, delivery_id) references deliveries (store_id, id)
);

-- A PIN sign-in gets 10 idle minutes while a delivery is open, instead of 3.
-- A personal login never does, because it can show costs.
alter table sessions add column open_delivery uuid;

create or replace function current_session()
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
    and (s.idle_seconds is null or s.last_active_at > now() - make_interval(secs =>
      case when s.kind = 'pin' and s.open_delivery is not null then 600 else s.idle_seconds end))
    and d.removed_at is null
$$;

drop function record_activity();
create function record_activity(p_open_delivery uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from current_session()) then return false; end if;
  update sessions set last_active_at = now(), open_delivery = case
      when not exists (
        select 1 from deliveries d where d.id = p_open_delivery
          and (d.finished_at is not null or d.store_id <> sessions.store_id)
      ) then p_open_delivery end
    where token_hash = current_setting('app.session', true);
  return true;
end $$;

create function can_receive() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select role in ('admin', 'manager', 'team_member') from current_session()), false)
$$;

create function is_store_manager() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select kind = 'personal' and role in ('admin', 'manager') from current_session()
  ), false)
$$;

-- What each sign-in can read --------------------------------------------------

alter table vendors enable row level security;
alter table deliveries enable row level security;
alter table upload_passes enable row level security;
alter table delivery_events enable row level security;
alter table delivery_photos enable row level security;
alter table delivery_photo_files enable row level security;
alter table delivery_presence enable row level security;

create policy own_store on vendors for select using (store_id = (select my_store_id()));
create policy own_store on deliveries for select using (store_id = (select my_store_id()));
create policy own_store on delivery_presence for select using (store_id = (select my_store_id()));
create policy own_store on delivery_events for select using (
  store_id = (select my_store_id())
  and (status = 'accepted' or (status = 'held' and (select is_store_manager())))
);
create policy own_store on delivery_photos for select using (
  store_id = (select my_store_id())
  and (status = 'accepted' or (status = 'held' and (select is_store_manager())))
);
create policy photos_need_personal_login on delivery_photo_files for select using (
  store_id = (select my_store_id()) and (select can_see_costs())
  and exists (select 1 from delivery_photos p where p.id = photo_id)
);

grant select on vendors, deliveries, delivery_events, delivery_photos, delivery_photo_files,
  delivery_presence to aislehive_app;

-- Uploading -------------------------------------------------------------------

create function issue_upload_pass(p_token_hash text, p_browser_hash text)
returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_expires timestamptz;
begin
  if not can_receive() or p_browser_hash is null then return null; end if;
  insert into upload_passes (token_hash, store_id, member_id, browser_hash, device_id)
  select p_token_hash, s.store_id, s.member_id, p_browser_hash, s.device_id from current_session() s
  returning expires_at into v_expires;
  return v_expires;
end $$;

-- Counts one upload against the pass. 'held' means the pass has expired, the device was
-- removed or the person lost access: the work is kept for a manager to decide.
create function use_upload_pass(
  p_token_hash text, p_browser_hash text, p_bytes int,
  out outcome text, out pass upload_passes
)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  select * into pass from upload_passes
    where token_hash = p_token_hash and browser_hash = p_browser_hash for update;
  if not found then outcome := 'unknown'; return; end if;
  if pass.used_bytes + p_bytes > 500000000 or pass.used_entries >= 5000 then
    outcome := 'limit'; return;
  end if;
  update upload_passes set used_bytes = used_bytes + p_bytes, used_entries = used_entries + 1
    where id = pass.id;
  outcome := case when pass.expires_at > now()
    and exists (select 1 from members where id = pass.member_id and active
                and role in ('admin', 'manager', 'team_member'))
    and not exists (select 1 from devices where id = pass.device_id and removed_at is not null)
    then 'accepted' else 'held' end;
end $$;

create function add_delivery_event(
  p_token_hash text, p_browser_hash text, p_event uuid, p_delivery uuid,
  p_kind text, p_data jsonb, p_made_at timestamptz
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v record;
  v_pass upload_passes;
  v_old delivery_events;
  v_delivery deliveries;
  v_vendor uuid;
begin
  -- Two copies of one upload arriving together wait for each other here.
  perform pg_advisory_xact_lock(hashtextextended(p_delivery::text, 0));
  select * into v from use_upload_pass(p_token_hash, p_browser_hash, length(p_data::text));
  if v.outcome in ('unknown', 'limit') then return v.outcome; end if;
  v_pass := v.pass;

  select * into v_old from delivery_events where id = p_event;
  if found then
    return case when v_old.store_id = v_pass.store_id and v_old.member_id = v_pass.member_id
      and v_old.delivery_id = p_delivery then v_old.status::text else 'refused' end;
  end if;
  if p_kind = 'retake' then return 'refused'; end if;

  select * into v_delivery from deliveries where id = p_delivery;
  if not found then
    if p_kind <> 'start' then return 'refused'; end if;
    insert into vendors (id, store_id, name)
      values ((p_data->>'vendorId')::uuid, v_pass.store_id, p_data->>'vendor')
      on conflict do nothing;
    select id into v_vendor from vendors
      where store_id = v_pass.store_id and lower(name) = lower(p_data->>'vendor');
    if v_vendor is null then return 'refused'; end if;
    insert into deliveries (id, store_id, vendor_id) values (p_delivery, v_pass.store_id, v_vendor);
  elsif v_delivery.store_id <> v_pass.store_id then
    return 'refused';
  end if;

  insert into delivery_events
    (id, store_id, delivery_id, member_id, pass_id, kind, data, made_at, status)
  values (p_event, v_pass.store_id, p_delivery, v_pass.member_id, v_pass.id, p_kind, p_data,
          least(p_made_at, now()), v.outcome::upload_status);

  if p_kind = 'finish' and v.outcome = 'accepted' then
    update deliveries set finished_at = coalesce(finished_at, now()) where id = p_delivery;
    update sessions set open_delivery = null where open_delivery = p_delivery;
  end if;
  return v.outcome;
end $$;

create function add_delivery_photo(
  p_token_hash text, p_browser_hash text, p_photo uuid, p_delivery uuid,
  p_key_id text, p_locked_key bytea, p_iv bytea, p_sealed bytea
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v record;
  v_pass upload_passes;
  v_old delivery_photos;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_photo::text, 0));
  if length(p_sealed) > 4000000 then return 'refused'; end if;
  select * into v from use_upload_pass(p_token_hash, p_browser_hash, length(p_sealed));
  if v.outcome in ('unknown', 'limit') then return v.outcome; end if;
  v_pass := v.pass;

  select * into v_old from delivery_photos where id = p_photo;
  if found then
    return case when v_old.store_id = v_pass.store_id and v_old.member_id = v_pass.member_id
      then v_old.status::text else 'refused' end;
  end if;
  if not exists (select 1 from deliveries where id = p_delivery and store_id = v_pass.store_id) then
    return 'refused';
  end if;
  insert into delivery_photos (id, store_id, delivery_id, member_id, pass_id, status)
    values (p_photo, v_pass.store_id, p_delivery, v_pass.member_id, v_pass.id, v.outcome::upload_status);
  insert into delivery_photo_files (photo_id, store_id, key_id, locked_key, iv, sealed)
    values (p_photo, v_pass.store_id, p_key_id, p_locked_key, p_iv, p_sealed);
  return v.outcome;
end $$;

-- Working together --------------------------------------------------------------

create function note_presence(p_delivery uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not can_receive() then return false; end if;
  -- Nobody counts two deliveries at once.
  delete from delivery_presence p using current_session() s
    where p.member_id = s.member_id and p.delivery_id <> p_delivery;
  insert into delivery_presence (delivery_id, member_id, store_id)
  select d.id, s.member_id, d.store_id from current_session() s
    join deliveries d on d.store_id = s.store_id
    where d.id = p_delivery and d.finished_at is null
  on conflict (delivery_id, member_id) do update set seen_at = now();
  return found;
end $$;

-- Manager decisions, from a personal login only -----------------------------------

create function decide_held_work(p_delivery uuid, p_member uuid, p_accept boolean) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_status upload_status := case when p_accept then 'accepted' else 'rejected' end;
  v_ids uuid[];
  v_photos int;
begin
  if not is_store_manager() then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_delivery::text, 0));
  select array_agg(id order by seq) into v_ids from delivery_events
    where delivery_id = p_delivery and member_id = p_member and status = 'held'
      and store_id = my_store_id();
  -- Accepted work joins the end of the history, so it cannot rewrite a finished delivery.
  for i in 1 .. coalesce(array_length(v_ids, 1), 0) loop
    update delivery_events set status = v_status, seq = default where id = v_ids[i];
  end loop;
  update delivery_photos set status = v_status
    where delivery_id = p_delivery and member_id = p_member and status = 'held'
      and store_id = my_store_id();
  get diagnostics v_photos = row_count;
  if p_accept and exists (
    select 1 from delivery_events where id = any(v_ids) and kind = 'finish'
  ) then
    update deliveries set finished_at = coalesce(finished_at, now()) where id = p_delivery;
  end if;
  return v_ids is not null or v_photos > 0;
end $$;

create function request_new_photo(p_event uuid, p_delivery uuid, p_photo uuid, p_reason text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_store_manager() then return false; end if;
  insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
  select p_event, s.store_id, p.delivery_id, s.member_id, 'retake',
         jsonb_build_object('photoId', p_photo, 'reason', p_reason), now()
  from current_session() s join delivery_photos p on p.store_id = s.store_id
  where p.id = p_photo and p.delivery_id = p_delivery and p.status = 'accepted';
  return found;
end $$;

-- Things a manager should look at. Counts only, so a PIN sign-in can show them too.
create function delivery_alerts()
returns table (held int, missing_photos int, unfinished int)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select store_id from current_session() where role in ('admin', 'manager'))
  select
    (select count(distinct x.delivery_id)::int from (
       select e.delivery_id from delivery_events e join me using (store_id) where e.status = 'held'
       union select p.delivery_id from delivery_photos p join me using (store_id) where p.status = 'held'
     ) x),
    (select count(distinct e.delivery_id)::int from delivery_events e join me using (store_id)
      where e.status = 'accepted' and e.kind in ('page', 'problem')
        and e.data->>'photoId' is not null and e.made_at < now() - interval '1 day'
        and not exists (select 1 from delivery_photos p where p.id = (e.data->>'photoId')::uuid)),
    (select count(*)::int from deliveries d join me using (store_id)
      where d.finished_at is null and d.created_at < now() - interval '1 day'
        and exists (select 1 from delivery_events e
                    where e.delivery_id = d.id and e.kind = 'start' and e.status = 'accepted'))
  where exists (select 1 from me)
$$;

revoke execute on all functions in schema public from public;
grant execute on function
  record_activity(uuid), can_receive(), is_store_manager(),
  issue_upload_pass(text, text),
  add_delivery_event(text, text, uuid, uuid, text, jsonb, timestamptz),
  add_delivery_photo(text, text, uuid, uuid, text, bytea, bytea, bytea),
  note_presence(uuid), decide_held_work(uuid, uuid, boolean),
  request_new_photo(uuid, uuid, uuid, text), delivery_alerts()
to aislehive_app;
