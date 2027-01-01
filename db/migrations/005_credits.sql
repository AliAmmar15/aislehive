-- Claims for money vendors owe the store. Amounts live here and never in a delivery's
-- history, because everyone in the store reads that. Only an admin, manager or accounting
-- with their own login can read these tables, and changes go only through the functions below.

create table claims (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references stores (id),
  number int not null,
  delivery_id uuid not null,
  vendor_id uuid not null,
  line_id text not null,
  -- Set when the problem was found after the delivery was finished.
  report_id uuid references delivery_events (id),
  type text not null check (type in ('short', 'damaged', 'wrong')),
  -- What the delivery said when the claim was made. The delivery may be corrected later.
  item text not null,
  unit text not null,
  billed int not null,
  received int,
  found int not null,
  quantity int not null check (quantity between 1 and found),
  unit_cost_cents int not null check (unit_cost_cents between 1 and 1000000),
  amount_cents bigint not null generated always as (quantity::bigint * unit_cost_cents) stored,
  created_at timestamptz not null default now(),
  -- Where the claim stands. How it got there is in claim_history, which is only ever added to.
  -- "Paid" and "partly paid" are not stored: they come from matched_cents.
  status text not null default 'draft'
    check (status in ('draft', 'approved', 'sent', 'promised', 'denied', 'cancelled')),
  matched_cents bigint not null default 0,
  -- A person has seen the delivery's history up to here.
  checked_seq bigint not null,
  unique (store_id, id),
  unique (store_id, number),
  foreign key (store_id, delivery_id) references deliveries (store_id, id),
  foreign key (store_id, vendor_id) references vendors (store_id, id),
  check (matched_cents between 0 and amount_cents),
  check (matched_cents = 0 or status in ('sent', 'promised', 'denied'))
);
create index on claims (delivery_id);
-- The same problem can't be claimed twice. A denied claim still counts; a cancelled one doesn't.
create unique index one_claim_per_problem on claims (delivery_id, line_id, type)
  where report_id is null and status <> 'cancelled';
create unique index one_claim_per_report on claims (report_id, line_id)
  where report_id is not null and status <> 'cancelled';

-- A credit from a vendor, or a later bill the vendor made lower.
create table vendor_credits (
  id uuid primary key,
  store_id uuid not null references stores (id),
  vendor_id uuid not null,
  kind text not null check (kind in ('credit', 'lower_bill')),
  number text check (length(number) between 1 and 60),
  dated date not null,
  amount_cents bigint not null check (amount_cents between 1 and 100000000),
  created_at timestamptz not null default now(),
  matched_cents bigint not null default 0,
  voided boolean not null default false,
  unique (store_id, id),
  foreign key (store_id, vendor_id) references vendors (store_id, id),
  check (matched_cents between 0 and amount_cents),
  check (not voided or matched_cents = 0)
);

-- "CM 104", "cm104" and "#CM104" are one number.
create function plain_number(p_number text) returns text language sql immutable as $$
  select regexp_replace(lower(normalize(p_number, NFKC)), '[\s#\u00AD\u200B-\u200F\u2060-\u2064\uFEFF]', '', 'g')
$$;
alter table vendor_credits add check (plain_number(number) <> '');
create unique index one_credit_per_number on vendor_credits (vendor_id, plain_number(number))
  where not voided;

create table claim_history (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity unique,
  store_id uuid not null,
  member_id uuid not null,
  at timestamptz not null default now(),
  kind text not null check (kind in (
    'created', 'approved', 'sent', 'promised', 'denied', 'reopened', 'cancelled', 'kept',
    'credit_recorded', 'credit_voided', 'matched', 'unmatched'
  )),
  claim_id uuid,
  credit_id uuid,
  amount_cents bigint,
  note text check (length(trim(note)) between 1 and 300),
  -- The match that this entry takes back.
  undoes uuid unique references claim_history (id),
  foreign key (store_id, member_id) references members (store_id, id),
  foreign key (store_id, claim_id) references claims (store_id, id),
  foreign key (store_id, credit_id) references vendor_credits (store_id, id),
  check (claim_id is not null or credit_id is not null),
  check (kind not in ('denied', 'reopened', 'cancelled', 'kept', 'credit_voided', 'unmatched') or note is not null),
  check ((kind in ('matched', 'unmatched')) = (claim_id is not null and credit_id is not null)),
  check ((kind = 'unmatched') = (undoes is not null))
);
create index on claim_history (claim_id, seq);
create index on claim_history (credit_id, seq);

create function keep_credits() returns trigger language plpgsql as $$
declare
  -- Generated columns are still empty here, and their sources can't change.
  v_may_change text[] := case tg_table_name
    when 'claims' then array['status', 'matched_cents', 'checked_seq', 'amount_cents']
    when 'vendor_credits' then array['matched_cents', 'voided']
    else '{}' end;
begin
  if tg_op = 'UPDATE' and tg_table_name <> 'claim_history'
     and to_jsonb(old) - v_may_change = to_jsonb(new) - v_may_change then
    return new;
  end if;
  raise exception 'Credit records cannot be changed';
end $$;
create trigger keep_credits before update or delete on claims for each row execute function keep_credits();
create trigger keep_credits before update or delete on vendor_credits for each row execute function keep_credits();
create trigger keep_credits before update or delete on claim_history for each row execute function keep_credits();

alter table claims enable row level security;
alter table vendor_credits enable row level security;
alter table claim_history enable row level security;
create policy credits_need_personal_login on claims for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy credits_need_personal_login on vendor_credits for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy credits_need_personal_login on claim_history for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
grant select on claims, vendor_credits, claim_history to aislehive_app;

-- What a finished delivery says ---------------------------------------------------

-- Follows the same rules as buildDelivery() in lib/deliveries.ts, so a claim never relies on
-- numbers sent by the website. tests/credits.test.ts checks that the two agree.
-- "changes" lists what arrived after finishing and disagrees with the numbers at that moment,
-- including late counts, which the delivery shows but doesn't use.
create function delivery_lines(p_delivery uuid)
returns table (
  line_id text, item text, unit text, billed int, received int, disputed boolean,
  marked jsonb, changes jsonb
)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  e record;
  l jsonb;
  v_lines jsonb := '{}';
  v_id text;
  v_type text;
  v_quantity int;
  v_finished boolean := false;
  v_changed boolean;
begin
  for e in
    select d.id, d.seq, d.kind, d.data, d.member_id from delivery_events d
    where d.delivery_id = p_delivery and d.status = 'accepted'
      and d.kind in ('line', 'line_removed', 'count', 'problem', 'finish', 'correction')
    order by d.seq
  loop
    if e.kind = 'finish' then v_finished := true; continue; end if;
    v_id := e.data->>'lineId';
    l := v_lines->v_id;
    if l is null then
      if e.kind = 'line' and not v_finished then
        v_lines := v_lines || jsonb_build_object(v_id, jsonb_build_object(
          'item', e.data->'name', 'unit', e.data->'unit', 'billed', e.data->'billed',
          'received', null, 'counts', '{}'::jsonb, 'marked', '{}'::jsonb, 'changes', '[]'::jsonb));
      end if;
      continue;
    end if;
    v_changed := false;

    if e.kind = 'line' then
      if v_finished then
        v_changed := (l->'item', l->'unit', l->'billed')
          is distinct from (e.data->'name', e.data->'unit', e.data->'billed');
      else
        l := l || jsonb_build_object('item', e.data->'name', 'unit', e.data->'unit', 'billed', e.data->'billed');
      end if;
    elsif e.kind = 'line_removed' then
      if v_finished then v_changed := true;
      else
        v_lines := v_lines - v_id;
        continue;
      end if;
    elsif e.kind = 'count' then
      if v_finished then v_changed := l->'received' is distinct from e.data->'received';
      else
        l := l || jsonb_build_object('received', e.data->'received', 'counts',
          case when (e.data->>'settles')::boolean then '{}'::jsonb else l->'counts' end
            || jsonb_build_object(e.member_id::text, e.data->'received'));
      end if;
    elsif e.kind = 'problem' then
      v_type := e.data->>'type';
      if v_finished then
        v_quantity := case when (e.data->>'removed')::boolean then 0 else coalesce((e.data->>'quantity')::int, 0) end;
        v_changed := v_type in ('damaged', 'wrong')
          and v_quantity <> coalesce((l->'marked'->v_type->>'quantity')::int, 0);
      elsif (e.data->>'removed')::boolean then
        l := jsonb_set(l, '{marked}', (l->'marked') - v_type);
      else
        l := jsonb_set(l, '{marked}', (l->'marked') || jsonb_build_object(v_type, e.data));
      end if;
    elsif e.kind = 'correction' and v_finished then
      if e.data->>'billed' is not null then
        v_changed := l->'billed' is distinct from e.data->'billed';
        l := l || jsonb_build_object('billed', e.data->'billed');
      end if;
      if e.data->>'received' is not null then
        v_changed := v_changed or l->'received' is distinct from e.data->'received';
        l := l || jsonb_build_object('received', e.data->'received', 'counts', '{}'::jsonb);
      end if;
    end if;

    if v_changed then
      l := jsonb_set(l, '{changes}', (l->'changes') || jsonb_build_array(jsonb_build_object('id', e.id, 'seq', e.seq)));
    end if;
    v_lines := v_lines || jsonb_build_object(v_id, l);
  end loop;

  if not v_finished then return; end if;
  return query
  select x.key, x.value->>'item', x.value->>'unit', (x.value->>'billed')::int, (x.value->>'received')::int,
         (select count(distinct c.value) > 1 from jsonb_each(x.value->'counts') c),
         x.value->'marked', x.value->'changes'
  from jsonb_each(v_lines) x;
end $$;

create function quantity_found(p_type text, p_billed int, p_received int, p_marked jsonb) returns int
language sql immutable as $$
  select case p_type
    when 'short' then greatest(0, coalesce(p_billed - p_received, 0))
    when 'damaged' then coalesce((p_marked->'damaged'->>'quantity')::int, 0)
    when 'wrong' then coalesce((p_marked->'wrong'->>'quantity')::int, 0)
  end
$$;

-- Short, damaged and wrong items in one finished delivery that nobody has claimed yet.
-- Extra items never appear.
create function claimable_problems(p_delivery uuid)
returns table (
  line_id text, item text, unit text, type text, found int, billed int, received int,
  can_claim int, disputed boolean, other_problems boolean, note text, photo_id text
)
language sql stable security definer set search_path = public, pg_temp as $$
  with problems as (
    select l.*, t.type as problem, quantity_found(t.type, l.billed, l.received, l.marked) as quantity
    from deliveries d, delivery_lines(d.id) l, (values ('short'), ('damaged'), ('wrong')) t (type)
    where d.id = p_delivery and d.store_id = my_store_id() and is_store_manager()
  ), taken as (
    select c.line_id, sum(c.quantity)::int as quantity from claims c
    where c.delivery_id = p_delivery and c.status <> 'cancelled' group by c.line_id
  )
  select p.line_id, p.item, p.unit, p.problem, p.quantity, p.billed, p.received,
    greatest(0, least(p.quantity, p.billed - coalesce(t.quantity, 0))), p.disputed,
    t.quantity is not null
      or exists (select 1 from problems o where o.line_id = p.line_id and o.problem <> p.problem and o.quantity > 0),
    p.marked->p.problem->>'note', p.marked->p.problem->>'photoId'
  from problems p left join taken t on t.line_id = p.line_id
  where p.quantity > 0 and not exists (
    select 1 from claims c where c.delivery_id = p_delivery and c.line_id = p.line_id
      and c.type = p.problem and c.report_id is null and c.status <> 'cancelled'
  )
  order by p.item, p.line_id, p.problem
$$;

-- What changed on the claim's line since a person last looked. Anything here flags the claim.
-- It is worked out from the delivery each time, so no kind of late change can slip past.
create function claim_changes(p_claim uuid) returns table (event_id uuid, seq bigint)
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare c claims;
begin
  select * into c from claims x
    where x.id = p_claim and x.store_id = my_store_id() and x.status <> 'cancelled' and can_see_costs();
  -- Most claims stop here, without reading the delivery again.
  if not found or not exists (
    select 1 from delivery_events e where e.delivery_id = c.delivery_id and e.seq > c.checked_seq
      and e.status = 'accepted' and e.data->>'lineId' = c.line_id
  ) then return; end if;
  return query
  select (x->>'id')::uuid, (x->>'seq')::bigint
  from delivery_lines(c.delivery_id) l, jsonb_array_elements(l.changes) x
  where l.line_id = c.line_id and (x->>'seq')::bigint > c.checked_seq
  order by 2;
end $$;

-- Changes, each checked against the session --------------------------------------------

create function add_claim_history(
  p_kind text, p_claim uuid, p_credit uuid, p_amount bigint, p_note text,
  p_id uuid default gen_random_uuid(), p_undoes uuid default null
) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into claim_history (id, store_id, member_id, kind, claim_id, credit_id, amount_cents, note, undoes)
  select p_id, s.store_id, s.member_id, p_kind, p_claim, p_credit, p_amount, p_note, p_undoes
  from current_session() s
$$;

create function create_claim(
  p_delivery uuid, p_line text, p_type text, p_report uuid, p_quantity int, p_unit_cost_cents int,
  out outcome text, out claim uuid
)
language plpgsql security definer set search_path = public, pg_temp as $$
declare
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
  perform add_claim_history('created', claim, null, p_quantity::bigint * p_unit_cost_cents, null);
  outcome := 'done';
end $$;

-- p_seen is the newest change the manager was shown, so they can't approve of one they haven't seen.
create function change_claim(p_claim uuid, p_action text, p_note text, p_seen uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c claims;
  v_latest record;
  v_next text;
  v_said text;
begin
  if not is_store_manager() then return 'refused'; end if;
  select * into c from claims where id = p_claim and store_id = my_store_id();
  if not found then return 'missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended(c.delivery_id::text, 0));
  select * into c from claims where id = p_claim for update;
  if p_action in ('deny', 'reopen', 'cancel', 'keep') and coalesce(trim(p_note), '') = '' then
    return 'needs_reason';
  end if;
  select * into v_latest from claim_changes(p_claim) order by seq desc limit 1;

  if p_action = 'keep' then
    if v_latest.event_id is null then return 'not_flagged'; end if;
    if p_seen is distinct from v_latest.event_id then return 'changed_again'; end if;
    update claims set checked_seq = v_latest.seq where id = p_claim;
    perform add_claim_history('kept', p_claim, null, null, p_note);
    return 'done';
  end if;

  if p_action = 'cancel' and c.matched_cents > 0 then return 'has_money'; end if;
  if c.matched_cents = c.amount_cents then return 'wrong_step'; end if;
  select x.next, x.said into v_next, v_said from (values
    ('approve', array['draft'], 'approved', 'approved'),
    ('send', array['approved'], 'sent', 'sent'),
    ('promise', array['sent'], 'promised', 'promised'),
    ('deny', array['sent', 'promised'], 'denied', 'denied'),
    ('reopen', array['denied'], 'sent', 'reopened'),
    ('cancel', array['draft', 'approved', 'sent', 'promised'], 'cancelled', 'cancelled')
  ) x (action, starts, next, said) where x.action = p_action and c.status = any(x.starts);
  if not found then return 'wrong_step'; end if;
  if p_action in ('approve', 'send') and v_latest.event_id is not null then return 'flagged'; end if;

  update claims set status = v_next where id = p_claim;
  -- For a denied claim, the amount is what the vendor still owed at that moment.
  perform add_claim_history(v_said, p_claim, null,
    case when p_action = 'deny' then c.amount_cents - c.matched_cents end, p_note);
  return 'done';
end $$;

create function record_vendor_credit(
  p_id uuid, p_vendor uuid, p_kind text, p_number text, p_dated date, p_amount bigint, p_confirmed boolean,
  out outcome text, out credit uuid
)
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not can_see_costs() then outcome := 'refused'; return; end if;
  if not exists (select 1 from vendors where id = p_vendor and store_id = my_store_id()) then
    outcome := 'missing_vendor'; return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('credits ' || p_vendor, 0));
  -- The same request sent twice records one credit.
  if exists (select 1 from vendor_credits where id = p_id) then
    outcome := case when exists (
      select 1 from vendor_credits v where v.id = p_id and v.vendor_id = p_vendor and v.kind = p_kind
        and v.number is not distinct from p_number and v.dated = p_dated and v.amount_cents = p_amount
    ) then 'done' else 'id_used' end;
    return;
  end if;
  select v.id into credit from vendor_credits v
    where v.vendor_id = p_vendor and not v.voided and plain_number(v.number) = plain_number(p_number);
  if found then outcome := 'duplicate'; return; end if;
  if p_confirmed is not true then
    select v.id into credit from vendor_credits v
      where v.vendor_id = p_vendor and not v.voided and v.dated = p_dated and v.amount_cents = p_amount
        and (v.number is null or p_number is null) limit 1;
    if found then outcome := 'similar'; return; end if;
  end if;
  insert into vendor_credits (id, store_id, vendor_id, kind, number, dated, amount_cents)
    values (p_id, my_store_id(), p_vendor, p_kind, p_number, p_dated, p_amount);
  perform add_claim_history('credit_recorded', null, p_id, p_amount, null);
  credit := p_id;
  outcome := 'done';
end $$;

create function void_vendor_credit(p_credit uuid, p_note text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v vendor_credits;
begin
  if not can_see_costs() then return 'refused'; end if;
  select * into v from vendor_credits where id = p_credit and store_id = my_store_id() for update;
  if not found then return 'missing'; end if;
  if coalesce(trim(p_note), '') = '' then return 'needs_reason'; end if;
  if v.voided then return 'voided'; end if;
  if v.matched_cents > 0 then return 'in_use'; end if;
  update vendor_credits set voided = true where id = p_credit;
  perform add_claim_history('credit_voided', null, p_credit, v.amount_cents, p_note);
  return 'done';
end $$;

-- Always locks the claim before the credit, so two people matching at once can't block each other.
create function match_credit(p_id uuid, p_claim uuid, p_credit uuid, p_amount bigint) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  c claims;
  v vendor_credits;
begin
  if not can_see_costs() then return 'refused'; end if;
  select * into c from claims where id = p_claim and store_id = my_store_id() for update;
  if not found then return 'missing'; end if;
  select * into v from vendor_credits where id = p_credit and store_id = my_store_id() for update;
  if not found then return 'missing'; end if;
  -- The same request sent twice matches once.
  if exists (select 1 from claim_history where id = p_id) then
    return case when exists (
      select 1 from claim_history h where h.id = p_id and h.kind = 'matched' and h.claim_id = p_claim
        and h.credit_id = p_credit and h.amount_cents = p_amount
    ) then 'done' else 'id_used' end;
  end if;
  if v.voided then return 'voided'; end if;
  if v.vendor_id <> c.vendor_id then return 'other_vendor'; end if;
  if c.status not in ('sent', 'promised') or c.matched_cents = c.amount_cents then return 'not_waiting'; end if;
  if p_amount is null or p_amount < 1 or p_amount > c.amount_cents - c.matched_cents then return 'over_claim'; end if;
  if p_amount > v.amount_cents - v.matched_cents then return 'over_credit'; end if;
  update claims set matched_cents = matched_cents + p_amount where id = p_claim;
  update vendor_credits set matched_cents = matched_cents + p_amount where id = p_credit;
  perform add_claim_history('matched', p_claim, p_credit, p_amount, null, p_id);
  return 'done';
end $$;

create function undo_match(p_match uuid, p_note text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare m claim_history;
begin
  if not can_see_costs() then return 'refused'; end if;
  select * into m from claim_history where id = p_match and kind = 'matched' and store_id = my_store_id();
  if not found then return 'missing'; end if;
  if coalesce(trim(p_note), '') = '' then return 'needs_reason'; end if;
  perform 1 from claims where id = m.claim_id for update;
  perform 1 from vendor_credits where id = m.credit_id for update;
  if exists (select 1 from claim_history where undoes = p_match) then return 'undone'; end if;
  update claims set matched_cents = matched_cents - m.amount_cents where id = m.claim_id;
  update vendor_credits set matched_cents = matched_cents - m.amount_cents where id = m.credit_id;
  perform add_claim_history('unmatched', m.claim_id, m.credit_id, m.amount_cents, p_note, gen_random_uuid(), p_match);
  return 'done';
end $$;

revoke execute on function
  plain_number(text), keep_credits(), delivery_lines(uuid), quantity_found(text, int, int, jsonb),
  claimable_problems(uuid), claim_changes(uuid),
  add_claim_history(text, uuid, uuid, bigint, text, uuid, uuid),
  create_claim(uuid, text, text, uuid, int, int), change_claim(uuid, text, text, uuid),
  record_vendor_credit(uuid, uuid, text, text, date, bigint, boolean), void_vendor_credit(uuid, text),
  match_credit(uuid, uuid, uuid, bigint), undo_match(uuid, text)
from public;
grant execute on function
  claimable_problems(uuid), claim_changes(uuid),
  create_claim(uuid, text, text, uuid, int, int), change_claim(uuid, text, text, uuid),
  record_vendor_credit(uuid, uuid, text, text, date, bigint, boolean), void_vendor_credit(uuid, text),
  match_credit(uuid, uuid, uuid, bigint), undo_match(uuid, text)
to aislehive_app;
