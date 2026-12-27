-- What may happen after a delivery is finished: managers correct, anyone receiving can report.

-- The same rules as in lib/deliveries.ts. Names keep sizes such as "1.25 L"; notes allow no amounts.
create function mentions_money(p_text text, p_note boolean) returns boolean
language sql immutable as $$
  select t ~* '[$¢£¤¥\u20A0-\u20CF]|(?<![a-z])(dollars?|usd)(?![a-z])|[0-9] *(cents?|euros?|eur|gbp|cad)(?![a-z])|(?<![a-z])(euros?|eur|gbp|cad) *[0-9]'
    or (p_note and t ~* '[0-9][.,][0-9]{2}(?![0-9]|\.[0-9])|(?<![a-z0-9_.])\.[0-9]{2}(?![0-9])')
  from (select regexp_replace(normalize(p_text, NFKC), '[\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]', '', 'g') as t) x
$$;

alter table delivery_events
  drop constraint delivery_events_kind_check,
  add constraint delivery_events_kind_check check (kind in (
    'start', 'no_photo', 'page', 'line', 'line_removed', 'count', 'problem', 'driver',
    'finish', 'correction', 'retake', 'report', 'report_decided'
  )),
  -- Not checked against older entries, because history is never changed.
  add constraint no_money check (not coalesce(
    mentions_money(data->>'name', false) or mentions_money(data->>'vendor', false)
    or mentions_money(data->>'note', true) or mentions_money(data->>'reason', true), false
  )) not valid;

create unique index one_decision_per_report on delivery_events ((data->>'reportId'))
  where kind = 'report_decided';

create or replace function add_delivery_event(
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
  -- These two need a manager's own sign-in, not an upload pass.
  if p_kind in ('retake', 'report_decided') then return 'refused'; end if;
  -- Refused outright, never held, so accepting held work can't let one through.
  if p_kind = 'correction' and not exists (
    select 1 from members where id = v_pass.member_id and role in ('admin', 'manager')
  ) then
    return 'refused';
  end if;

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

create function decide_report(p_event uuid, p_delivery uuid, p_report uuid, p_accept boolean)
returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not is_store_manager() then return 'refused'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_delivery::text, 0));
  if not exists (
    select 1 from delivery_events where id = p_report and delivery_id = p_delivery
      and store_id = my_store_id() and kind = 'report' and status = 'accepted'
  ) then return 'refused'; end if;
  insert into delivery_events (id, store_id, delivery_id, member_id, kind, data, made_at)
  select p_event, s.store_id, p_delivery, s.member_id, 'report_decided',
         jsonb_build_object('reportId', p_report, 'accepted', p_accept), now()
  from current_session() s
  on conflict ((data->>'reportId')) where kind = 'report_decided' do nothing;
  return case when found then 'done' else 'decided' end;
end $$;

drop function delivery_alerts();
create function delivery_alerts()
returns table (held int, missing_photos int, unfinished int, reports int)
language sql stable security definer set search_path = public, pg_temp as $$
  with me as (select store_id from current_session() where role in ('admin', 'manager'))
  select
    (select count(distinct x.delivery_id)::int from (
       select e.delivery_id from delivery_events e join me using (store_id) where e.status = 'held'
       union select p.delivery_id from delivery_photos p join me using (store_id) where p.status = 'held'
     ) x),
    (select count(distinct e.delivery_id)::int from delivery_events e join me using (store_id)
      where e.status = 'accepted' and e.kind in ('page', 'problem', 'report')
        and e.data->>'photoId' is not null and e.made_at < now() - interval '1 day'
        and not exists (select 1 from delivery_photos p where p.id = (e.data->>'photoId')::uuid)),
    (select count(*)::int from deliveries d join me using (store_id)
      where d.finished_at is null and d.created_at < now() - interval '1 day'
        and exists (select 1 from delivery_events e
                    where e.delivery_id = d.id and e.kind = 'start' and e.status = 'accepted')),
    (select count(distinct e.delivery_id)::int from delivery_events e join me using (store_id)
      where e.status = 'accepted' and e.kind = 'report'
        and not exists (select 1 from delivery_events x
                        where x.kind = 'report_decided' and x.data->>'reportId' = e.id::text))
  where exists (select 1 from me)
$$;

revoke execute on function mentions_money(text, boolean), decide_report(uuid, uuid, uuid, boolean),
  delivery_alerts() from public;
grant execute on function decide_report(uuid, uuid, uuid, boolean), delivery_alerts() to aislehive_app;
