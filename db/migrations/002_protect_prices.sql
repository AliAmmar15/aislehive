-- Team members receive no dollar amounts, so prices get their own table and rule,
-- as costs already have.

create table item_prices (
  item_id uuid primary key,
  store_id uuid not null,
  price_cents int not null check (price_cents >= 0),
  foreign key (store_id, item_id) references items (store_id, id)
);
insert into item_prices (item_id, store_id, price_cents) select id, store_id, price_cents from items;
alter table items drop column price_cents;

create function can_see_prices() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select role in ('admin', 'manager', 'accounting') from current_session()
  ), false)
$$;
revoke execute on function can_see_prices() from public;
grant execute on function can_see_prices() to aislehive_app;

alter table item_prices enable row level security;
create policy prices_need_office_role on item_prices for select
  using (store_id = (select my_store_id()) and (select can_see_prices()));
grant select on item_prices to aislehive_app;
