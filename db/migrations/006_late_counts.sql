-- Warns about counts and notes that came in after a delivery was finished, before a claim is made.
-- Also tells a manager using a PIN that something is waiting, and nothing else.

-- What came in late, still disagrees with the delivery, and nobody has settled.
-- A correction settles it. So does newer word from the same person, or a newer note of the same problem.
-- After a claim is made, claim_changes() does this job instead.
create function late_changes(p_delivery uuid)
returns table (line_id text, event_id uuid, seq bigint)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.line_id, e.id, e.seq
  from deliveries d, delivery_lines(d.id) l, jsonb_array_elements(l.changes) x
    join delivery_events e on e.id = (x->>'id')::uuid
  where d.id = p_delivery and d.store_id = my_store_id() and is_store_manager()
    and e.kind <> 'correction'
    and not exists (
      select 1 from delivery_events n
      where n.delivery_id = d.id and n.status = 'accepted' and n.seq > e.seq and n.data->>'lineId' = l.line_id
        and case e.kind
          when 'count' then (n.kind = 'correction' and n.data->>'received' is not null)
            or (n.kind = 'count' and n.member_id = e.member_id)
          when 'line' then n.kind = 'line' or (n.kind = 'correction' and n.data->>'billed' is not null)
          when 'line_removed' then n.kind = 'correction'
          when 'problem' then n.kind = 'problem' and n.data->>'type' = e.data->>'type'
        end
    )
  order by e.seq
$$;

-- The same as before, and it stops when something came in late. To go ahead, a manager names
-- the newest late change they were shown and says why.
drop function create_claim(uuid, text, text, uuid, int, int);
create function create_claim(
  p_delivery uuid, p_line text, p_type text, p_report uuid, p_quantity int, p_unit_cost_cents int,
  p_seen uuid default null, p_note text default null,
  out outcome text, out claim uuid
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_late uuid;
  v_store uuid := my_store_id();
  d deliveries;
  l record;
  v_line text := p_line;
  v_report jsonb;
  v_found int;
  v_taken int;
begin
  if not is_store_manager() then outcome := 'refused'; return; end if;
  if not exists (select 1 from deliveries where id = p_delivery and store_id = v_store) then
    outcome := 'missing'; return;
  end if;
  -- Uploads and corrections to this delivery wait here too, so the numbers can't move meanwhile.
  perform pg_advisory_xact_lock(hashtextextended(p_delivery::text, 0));
  select * into d from deliveries where id = p_delivery;
  if d.finished_at is null then outcome := 'unfinished'; return; end if;
  if p_type is null or p_type not in ('short', 'damaged', 'wrong') then outcome := 'not_claimable'; return; end if;

  if p_report is not null then
    select r.data into v_report from delivery_events r
      where r.id = p_report and r.delivery_id = p_delivery and r.kind = 'report' and r.status = 'accepted'
        and exists (
          select 1 from delivery_events x where x.kind = 'report_decided'
            and x.data->>'reportId' = p_report::text and (x.data->>'accepted')::boolean
        );
    if not found then outcome := 'report_not_accepted'; return; end if;
    -- Something missing belongs in the count, where it can't be claimed a second time.
    if p_type = 'short' then outcome := 'correct_the_count'; return; end if;
    if v_report->>'lineId' is not null then
      if p_line is not null and p_line <> v_report->>'lineId' then outcome := 'other_item'; return; end if;
      v_line := v_report->>'lineId';
    end if;
  end if;
  if v_line is null then outcome := 'pick_item'; return; end if;

  select * into l from delivery_lines(p_delivery) x where x.line_id = v_line;
  if not found then outcome := 'missing'; return; end if;
  select c.id into claim from claims c
    where c.delivery_id = p_delivery and c.line_id = v_line and c.status <> 'cancelled'
      and c.report_id is not distinct from p_report and (p_report is not null or c.type = p_type);
  if found then outcome := 'claimed'; return; end if;
  if l.disputed then outcome := 'disputed'; return; end if;

  select x.event_id into v_late from late_changes(p_delivery) x where x.line_id = v_line order by x.seq desc limit 1;
  if v_late is not null then
    if p_seen is distinct from v_late then outcome := 'late_change'; return; end if;
    if coalesce(trim(p_note), '') = '' then outcome := 'needs_reason'; return; end if;
  end if;

  v_found := case when p_report is null
    then quantity_found(p_type, l.billed, l.received, l.marked) else l.billed end;
  if v_found = 0 then outcome := 'no_problem'; return; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > v_found then outcome := 'too_many'; return; end if;
  select coalesce(sum(c.quantity), 0) into v_taken from claims c
    where c.delivery_id = p_delivery and c.line_id = v_line and c.status <> 'cancelled';
  if v_taken + p_quantity > l.billed then outcome := 'over_billed'; return; end if;

  -- Claim numbers are given one at a time in each store.
  perform pg_advisory_xact_lock(hashtextextended('claims ' || v_store, 0));
  insert into claims (store_id, number, delivery_id, vendor_id, line_id, report_id, type, item, unit,
                      billed, received, found, quantity, unit_cost_cents, checked_seq)
  values (v_store, (select coalesce(max(c.number), 0) + 1 from claims c where c.store_id = v_store),
          p_delivery, d.vendor_id, v_line, p_report, p_type, l.item, l.unit,
          l.billed, l.received, case when p_report is null then v_found else p_quantity end,
          p_quantity, p_unit_cost_cents,
          (select max(e.seq) from delivery_events e where e.delivery_id = p_delivery))
  returning id into claim;
  -- The reason is kept only when there was something to go ahead in spite of.
  perform add_claim_history('created', claim, null, p_quantity::bigint * p_unit_cost_cents,
    case when v_late is not null then trim(p_note) end);
  outcome := 'done';
end $$;

-- Yes or no, for admins and managers in any sign-in. It never says what is waiting, or how many.
create function approval_waiting() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from claims c join current_session() s on s.store_id = c.store_id
    where s.role in ('admin', 'manager') and c.status = 'draft'
  )
$$;

revoke execute on function late_changes(uuid), approval_waiting(),
  create_claim(uuid, text, text, uuid, int, int, uuid, text) from public;
grant execute on function late_changes(uuid), approval_waiting(),
  create_claim(uuid, text, text, uuid, int, int, uuid, text) to aislehive_app;
