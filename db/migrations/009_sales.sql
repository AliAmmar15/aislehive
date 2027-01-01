-- Sales come from reports exported by the register. Each upload is kept as a record, and each sale
-- points back to the file and row it came from. Nothing is deleted: a newer report for the same days
-- replaces the older one, and undoing an upload brings the older one back.
-- Sales totals need a personal login, like costs.

create table sales_imports (
  id uuid primary key,
  store_id uuid not null references stores (id),
  seq bigint generated always as identity,
  member_id uuid not null,
  at timestamptz not null default now(),
  file_name text not null check (length(file_name) between 1 and 200),
  file_hash text not null,
  saved int not null,
  skipped int not null,
  total_cents bigint not null,
  -- The register's own total, when the report has one, to compare with ours.
  report_row int,
  report_cents bigint,
  problems jsonb not null,
  undone_at timestamptz,
  undone_by uuid,
  unique (store_id, id),
  foreign key (store_id, member_id) references members (store_id, id),
  foreign key (store_id, undone_by) references members (store_id, id)
);
create index on sales_imports (store_id, seq desc);

-- How the columns were matched, so the next file with the same headings starts from the same answer.
create table sales_import_columns (
  import_id uuid primary key,
  store_id uuid not null,
  headings jsonb not null,
  columns jsonb not null,
  foreign key (store_id, import_id) references sales_imports (store_id, id)
);

-- The days a report covers. A report with dates has one of these for each day. A report without
-- dates has a single one, which can be several days long.
create table sales_periods (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  import_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  total_cents bigint not null,
  -- The newer upload that covers these days. Only periods without one are counted.
  replaced_by uuid,
  check (ends_on between starts_on and starts_on + 400),
  unique (store_id, id),
  foreign key (store_id, import_id) references sales_imports (store_id, id),
  foreign key (store_id, replaced_by) references sales_imports (store_id, id)
);
create index on sales_periods (store_id, ends_on desc);
create index on sales_periods (import_id);

create table sales (
  store_id uuid not null,
  period_id uuid not null,
  import_row int not null,
  name text not null check (length(name) between 1 and 200),
  code text check (length(code) between 1 and 60),
  barcode text check (barcode ~ '^[0-9]{3,14}$'),
  barcode_key text generated always as (ltrim(barcode, '0')) stored,
  department text check (length(department) between 1 and 200),
  quantity numeric(12, 3),
  amount_cents int not null,
  -- Rung under a general button such as "Grocery", so nobody knows which item it was.
  no_item boolean not null,
  item_id uuid,
  -- Groups the sales of one thing, whether or not it is in the item list.
  item_key text generated always as (case
    when item_id is not null then item_id::text
    when no_item then 'd:' || lower(coalesce(department, name))
    when code is not null then 'c:' || code
    when barcode is not null then 'b:' || ltrim(barcode, '0')
    else 'n:' || lower(name) end) stored,
  primary key (period_id, import_row),
  foreign key (store_id, period_id) references sales_periods (store_id, id),
  foreign key (store_id, item_id) references items (store_id, id)
);
create index on sales (store_id, item_key);
create index on items (store_id, lower(name));

alter table sales_imports enable row level security;
alter table sales_import_columns enable row level security;
alter table sales_periods enable row level security;
alter table sales enable row level security;
create policy sales_need_personal_login on sales_imports for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy sales_need_personal_login on sales_import_columns for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy sales_need_personal_login on sales_periods for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy sales_need_personal_login on sales for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));

-- The periods that count. It follows the rules above for whoever reads it.
create view current_sales_periods with (security_invoker = true) as
  select p.* from sales_periods p join sales_imports f on f.id = p.import_id
  where p.replaced_by is null and f.undone_at is null;
grant select on sales_imports, sales_import_columns, sales_periods, sales, current_sales_periods to aislehive_app;

-- Changes whenever a report is saved or undone, so nobody saves over something they haven't seen.
create function sales_version() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select md5(coalesce(max(seq), 0) || ':' || count(undone_at))::uuid
  from sales_imports where store_id = my_store_id() and can_see_costs()
$$;

-- The product a sale is about, by the same rules as an item list: item number, then barcode without
-- its starting zeros, then exact name. A row with a number only joins a product by name if that has none.
create function find_item(p_store uuid, p_code text, p_barcode text, p_name text) returns uuid
language sql stable set search_path = public, pg_temp as $$
  select coalesce(
    (select id from items where store_id = p_store and code = p_code),
    (select id from items where store_id = p_store and barcode_key = ltrim(p_barcode, '0')),
    (select (array_agg(id))[1] from items where store_id = p_store and lower(name) = lower(p_name)
      and ((p_code is null and p_barcode is null) or (code is null and barcode is null)) having count(*) = 1)
  )
$$;
revoke execute on function find_item(uuid, text, text, text) from public;

-- How many rows of a checked report aren't in the item list. Saves nothing.
create function count_unlisted(p_rows jsonb) returns int
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_store uuid := my_store_id();
begin
  if not is_store_admin() then return null; end if;
  return (select count(*) from jsonb_to_recordset(p_rows) as r(name text, code text, barcode text, no_item boolean)
    where not r.no_item and find_item(v_store, r.code, r.barcode, r.name) is null);
end $$;

-- Saves a checked report, all of it or none.
-- p_periods: from, to. p_rows: period (its place in p_periods, from 0), row, name, code, barcode, department, quantity, cents, no_item.
create function save_sales_import(
  p_id uuid, p_version uuid, p_file_name text, p_file_hash text, p_headings jsonb, p_columns jsonb,
  p_periods jsonb, p_rows jsonb, p_skipped int, p_report_row int, p_report_cents bigint, p_problems jsonb
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_store uuid := my_store_id();
  v_member uuid;
begin
  if not is_store_admin() then return 'refused'; end if;
  select member_id into v_member from current_session();
  -- One upload at a time for each store.
  perform 1 from stores where id = v_store for update;

  -- A repeated request, such as after a lost reply, was already saved.
  if exists (select 1 from sales_imports where id = p_id) then
    return case when exists (
      select 1 from sales_imports where id = p_id and store_id = v_store and file_hash = p_file_hash
    ) then 'done' else 'id_used' end;
  end if;
  if sales_version() is distinct from p_version then return 'changed'; end if;
  if jsonb_array_length(p_rows) = 0 or jsonb_array_length(p_periods) = 0 then return 'empty'; end if;

  -- The same file counts once, even if someone picks other dates for it.
  if exists (
    select 1 from sales_periods p join sales_imports f on f.id = p.import_id
    where f.store_id = v_store and f.file_hash = p_file_hash and f.undone_at is null and p.replaced_by is null
  ) then return 'same_file'; end if;

  create temp table incoming on commit drop as
    select gen_random_uuid() as id, n - 1 as place, (v ->> 'from')::date as starts_on, (v ->> 'to')::date as ends_on
    from jsonb_array_elements(p_periods) with ordinality as x(v, n);
  if exists (select 1 from pg_temp.incoming where ends_on > current_date + 1)
    or exists (select 1 from pg_temp.incoming a join pg_temp.incoming b
      on a.place < b.place and a.starts_on <= b.ends_on and b.starts_on <= a.ends_on) then return 'bad_dates'; end if;
  -- A single total for several days can't be split, so a report for only some of them would count twice.
  if exists (
    select 1 from sales_periods p join sales_imports f on f.id = p.import_id
    join pg_temp.incoming n on n.starts_on <= p.ends_on and p.starts_on <= n.ends_on
    where p.store_id = v_store and p.replaced_by is null and f.undone_at is null
      and not (n.starts_on <= p.starts_on and p.ends_on <= n.ends_on)
  ) then return 'overlap'; end if;

  insert into sales_imports (id, store_id, member_id, file_name, file_hash, saved, skipped, total_cents, report_row, report_cents, problems)
    select p_id, v_store, v_member, p_file_name, p_file_hash, count(*), p_skipped, sum(r.cents), p_report_row, p_report_cents, p_problems
    from jsonb_to_recordset(p_rows) as r(cents int);
  insert into sales_import_columns values (p_id, v_store, p_headings, p_columns);
  update sales_periods p set replaced_by = p_id
    from sales_imports f, pg_temp.incoming n
    where f.id = p.import_id and f.undone_at is null and p.store_id = v_store and p.replaced_by is null
      and n.starts_on <= p.starts_on and p.ends_on <= n.ends_on;
  insert into sales_periods (id, store_id, import_id, starts_on, ends_on, total_cents)
    select n.id, v_store, p_id, n.starts_on, n.ends_on, coalesce(t.cents, 0)
    from pg_temp.incoming n left join (
      select r.period, sum(r.cents) as cents from jsonb_to_recordset(p_rows) as r(period int, cents int) group by r.period
    ) t on t.period = n.place;
  insert into sales (store_id, period_id, import_row, name, code, barcode, department, quantity, amount_cents, no_item, item_id)
    select v_store, n.id, r."row", r.name, r.code, r.barcode, r.department, r.quantity, r.cents, r.no_item,
      case when not r.no_item then find_item(v_store, r.code, r.barcode, r.name) end
    from jsonb_to_recordset(p_rows) as r(
      period int, "row" int, name text, code text, barcode text, department text, quantity numeric, cents int, no_item boolean
    ) join pg_temp.incoming n on n.place = r.period;
  return 'done';
end $$;

-- Takes an upload out of the totals, such as one saved with the wrong dates. Its record is kept.
create function undo_sales_import(p_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_store uuid := my_store_id();
  v_member uuid;
begin
  if not is_store_admin() then return 'refused'; end if;
  select member_id into v_member from current_session();
  perform 1 from stores where id = v_store for update;
  if not exists (select 1 from sales_imports where id = p_id and store_id = v_store) then return 'missing'; end if;
  update sales_imports set undone_at = now(), undone_by = v_member where id = p_id and undone_at is null;
  if not found then return 'done'; end if;
  -- What it replaced counts again, unless a newer report covers those days too.
  update sales_periods old set replaced_by = mine.replaced_by
    from sales_periods mine
    where mine.import_id = p_id and old.replaced_by = p_id and old.store_id = v_store
      and mine.starts_on <= old.starts_on and old.ends_on <= mine.ends_on;
  return 'done';
end $$;

-- Joins earlier sales to products that a newer item list added. A sale with a number that had only
-- matched a product by name moves to the product that has its number.
create function link_sales() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_store uuid := my_store_id();
begin
  if not is_store_admin() then return; end if;
  update sales s set item_id = f.item_id
    from (select s.period_id, s.import_row, s.item_id as was, find_item(v_store, s.code, s.barcode, s.name) as item_id
      from sales s left join items i on i.id = s.item_id
      where s.store_id = v_store and not s.no_item and (s.item_id is null
        or (i.code is null and i.barcode is null and (s.code is not null or s.barcode is not null)))) f
    where s.period_id = f.period_id and s.import_row = f.import_row and f.item_id is not null and f.item_id is distinct from f.was;
end $$;

revoke execute on function
  sales_version(), count_unlisted(jsonb), undo_sales_import(uuid), link_sales(),
  save_sales_import(uuid, uuid, text, text, jsonb, jsonb, jsonb, jsonb, int, int, bigint, jsonb) from public;
grant execute on function
  sales_version(), count_unlisted(jsonb), undo_sales_import(uuid), link_sales(),
  save_sales_import(uuid, uuid, text, text, jsonb, jsonb, jsonb, jsonb, int, int, bigint, jsonb) to aislehive_app;
