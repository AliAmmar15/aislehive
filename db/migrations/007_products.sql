-- Products come from item lists exported by the register. Each upload is kept as a record,
-- and each price and cost it set points back to the file and row it came from.

create table item_imports (
  id uuid primary key,
  store_id uuid not null references stores (id),
  seq bigint generated always as identity,
  member_id uuid not null,
  at timestamptz not null default now(),
  file_name text not null check (length(file_name) between 1 and 200),
  file_hash text not null,
  added int not null,
  changed int not null,
  unchanged int not null,
  skipped int not null,
  -- Row numbers and the kind of problem. Never an amount, because people using a PIN can read this.
  problems jsonb not null,
  unique (store_id, id),
  foreign key (store_id, member_id) references members (store_id, id)
);
create index on item_imports (store_id, seq desc);

-- How the columns were matched, so the next file with the same headings starts from the same answer.
-- Kept apart because a file without headings could show a cost here.
create table item_import_columns (
  import_id uuid primary key,
  store_id uuid not null,
  headings jsonb not null,
  columns jsonb not null,
  foreign key (store_id, import_id) references item_imports (store_id, id)
);

alter table items
  add column code text check (length(code) between 1 and 60),
  add column barcode text check (barcode ~ '^[0-9]{3,14}$'),
  -- Spreadsheets drop the zeros a barcode starts with, so matching ignores them.
  add column barcode_key text generated always as (ltrim(barcode, '0')) stored,
  add column department text check (length(department) between 1 and 200),
  add column vendor_name text check (length(vendor_name) between 1 and 200),
  -- The newest file this product was in.
  add column import_id uuid,
  add column import_row int,
  add foreign key (store_id, import_id) references item_imports (store_id, id);
create unique index on items (store_id, code);
create unique index on items (store_id, barcode_key);

-- Every price and cost a file set. Rows are only ever added.
create table item_price_history (
  store_id uuid not null,
  item_id uuid not null,
  import_id uuid not null,
  import_row int not null,
  price_cents int not null check (price_cents > 0),
  primary key (item_id, import_id),
  foreign key (store_id, item_id) references items (store_id, id),
  foreign key (store_id, import_id) references item_imports (store_id, id)
);
create table item_cost_history (
  store_id uuid not null,
  item_id uuid not null,
  import_id uuid not null,
  import_row int not null,
  cost_cents int not null check (cost_cents > 0),
  primary key (item_id, import_id),
  foreign key (store_id, item_id) references items (store_id, id),
  foreign key (store_id, import_id) references item_imports (store_id, id)
);

alter table item_imports enable row level security;
alter table item_import_columns enable row level security;
alter table item_price_history enable row level security;
alter table item_cost_history enable row level security;
create policy office_only on item_imports for select
  using (store_id = (select my_store_id()) and (select can_see_prices()));
create policy costs_need_personal_login on item_import_columns for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
create policy prices_need_office_role on item_price_history for select
  using (store_id = (select my_store_id()) and (select can_see_prices()));
create policy costs_need_personal_login on item_cost_history for select
  using (store_id = (select my_store_id()) and (select can_see_costs()));
grant select on item_imports, item_import_columns, item_price_history, item_cost_history to aislehive_app;

-- Saves a checked item list. The app works out which product each row is about; this makes sure the
-- person may do it, that nothing was uploaded since they checked, and that all of it is saved or none.
-- p_rows: id, row, name, code, barcode, department, vendor, price, cost. An empty price or cost is left as it was.
create function save_item_import(
  p_id uuid, p_based_on uuid, p_file_name text, p_file_hash text, p_headings jsonb, p_columns jsonb,
  p_rows jsonb, p_added int, p_changed int, p_unchanged int, p_skipped int, p_problems jsonb
) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_store uuid := my_store_id();
  v_member uuid;
  v_latest uuid;
begin
  if not is_store_admin() then return 'refused'; end if;
  select member_id into v_member from current_session();
  -- One upload at a time for each store.
  perform 1 from stores where id = v_store for update;

  -- A repeated request, such as after a lost reply, was already saved.
  if exists (select 1 from item_imports where id = p_id) then
    return case when exists (
      select 1 from item_imports where id = p_id and store_id = v_store and file_hash = p_file_hash
    ) then 'done' else 'id_used' end;
  end if;

  select id into v_latest from item_imports where store_id = v_store order by seq desc limit 1;
  if v_latest is distinct from p_based_on then return 'changed'; end if;
  if jsonb_array_length(p_rows) = 0 then return 'empty'; end if;

  create temp table incoming on commit drop as
    select * from jsonb_to_recordset(p_rows) as r(
      id uuid, "row" int, name text, code text, barcode text, department text, vendor text, price int, cost int
    );
  if exists (select 1 from pg_temp.incoming r join items i on i.id = r.id where i.store_id <> v_store) then
    return 'id_used';
  end if;

  insert into item_imports (id, store_id, member_id, file_name, file_hash, added, changed, unchanged, skipped, problems)
  values (p_id, v_store, v_member, p_file_name, p_file_hash, p_added, p_changed, p_unchanged, p_skipped, p_problems);
  insert into item_import_columns values (p_id, v_store, p_headings, p_columns);

  -- Cleared first, because two products in one file may have swapped barcodes.
  update items i set code = null, barcode = null
    from pg_temp.incoming r where i.id = r.id and i.store_id = v_store
      and (i.code is distinct from r.code or i.barcode is distinct from r.barcode);
  update items i set name = r.name, code = r.code, barcode = r.barcode, department = r.department,
      vendor_name = r.vendor, import_id = p_id, import_row = r."row"
    from pg_temp.incoming r where i.id = r.id and i.store_id = v_store;
  insert into items (id, store_id, name, code, barcode, department, vendor_name, import_id, import_row)
    select r.id, v_store, r.name, r.code, r.barcode, r.department, r.vendor, p_id, r."row"
    from pg_temp.incoming r where not exists (select 1 from items i where i.id = r.id);

  insert into item_price_history (store_id, item_id, import_id, import_row, price_cents)
    select v_store, r.id, p_id, r."row", r.price from pg_temp.incoming r
    left join item_prices p on p.item_id = r.id
    where r.price is not null and (p.price_cents is distinct from r.price
      -- An amount from before the first file gets its source once a file confirms it.
      or not exists (select 1 from item_price_history h where h.item_id = r.id));
  insert into item_prices (item_id, store_id, price_cents)
    select item_id, store_id, price_cents from item_price_history where import_id = p_id
    on conflict (item_id) do update set price_cents = excluded.price_cents;

  insert into item_cost_history (store_id, item_id, import_id, import_row, cost_cents)
    select v_store, r.id, p_id, r."row", r.cost from pg_temp.incoming r
    left join item_costs c on c.item_id = r.id
    where r.cost is not null and (c.cost_cents is distinct from r.cost
      -- An amount from before the first file gets its source once a file confirms it.
      or not exists (select 1 from item_cost_history h where h.item_id = r.id));
  insert into item_costs (item_id, store_id, cost_cents)
    select item_id, store_id, cost_cents from item_cost_history where import_id = p_id
    on conflict (item_id) do update set cost_cents = excluded.cost_cents;
  return 'done';
end $$;
revoke execute on function save_item_import(uuid, uuid, text, text, jsonb, jsonb, jsonb, int, int, int, int, jsonb) from public;
grant execute on function save_item_import(uuid, uuid, text, text, jsonb, jsonb, jsonb, int, int, int, int, jsonb) to aislehive_app;
