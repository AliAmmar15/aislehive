-- How large a claim a manager can approve. Only an admin's own login can set it, and every change is
-- kept. The newest row is the limit. A store with no rows, or an empty amount, has no limit.

create table approval_limits (
  seq bigint generated always as identity primary key,
  store_id uuid not null,
  member_id uuid not null,
  at timestamptz not null default now(),
  limit_cents bigint check (limit_cents between 0 and 100000000),
  foreign key (store_id, member_id) references members (store_id, id)
);
create index on approval_limits (store_id, seq);

create function keep_approval_limits() returns trigger language plpgsql as $$
begin
  raise exception 'Approval limit history cannot be changed';
end $$;
create trigger keep_approval_limits before update or delete on approval_limits
  for each row execute function keep_approval_limits();

alter table approval_limits enable row level security;
create policy limits_need_personal_login on approval_limits for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
grant select on approval_limits to aislehive_app;

create function manager_limit(p_store uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp as $$
  select limit_cents from approval_limits where store_id = p_store order by seq desc limit 1
$$;

-- An empty amount means no limit. Zero means an admin approves every claim.
create function admin_set_manager_limit(p_limit bigint) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not begin_team_change() then return 'refused'; end if;
  if p_limit not between 0 and 100000000 then return 'invalid'; end if;
  if p_limit is not distinct from manager_limit(my_store_id()) then return 'ok'; end if;
  insert into approval_limits (store_id, member_id, limit_cents)
    select s.store_id, s.member_id, p_limit from current_session() s;
  return 'ok';
end $$;

-- The same as before, and a manager can't approve a claim over the limit. Claims that were
-- already approved stay approved when the limit changes.
create or replace function change_claim(p_claim uuid, p_action text, p_note text, p_seen uuid) returns text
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

  if p_action = 'approve' then
    -- Waits for a limit being saved right now. The role is read after waiting, in case it changed too.
    perform 1 from stores where id = c.store_id for share;
    if (select s.role from current_session() s) is distinct from 'admin'
       and c.amount_cents > manager_limit(c.store_id) then return 'over_limit'; end if;
  end if;

  update claims set status = v_next where id = p_claim;
  -- For a denied claim, the amount is what the vendor still owed at that moment.
  perform add_claim_history(v_said, p_claim, null,
    case when p_action = 'deny' then c.amount_cents - c.matched_cents end, p_note);
  return 'done';
end $$;

-- The same as before, but a manager is told only about claims they can approve themselves.
create or replace function approval_waiting() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from claims c join current_session() s on s.store_id = c.store_id
    where c.status = 'draft' and (s.role = 'admin'
      or s.role = 'manager' and c.amount_cents <= coalesce(manager_limit(c.store_id), c.amount_cents))
  )
$$;

revoke execute on function keep_approval_limits(), manager_limit(uuid), admin_set_manager_limit(bigint) from public;
grant execute on function admin_set_manager_limit(bigint) to aislehive_app;
