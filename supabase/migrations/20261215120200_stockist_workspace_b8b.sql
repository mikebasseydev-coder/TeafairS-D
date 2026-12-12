-- B8b: the stockist workspace (plan 2026-12-11 §3, approved by the user on
-- 2026-12-12 with Addition 1, the just-in-time delivery contact, and
-- Addition 2, the payout and KYC profile).
--
--   1. A STOCKIST runs a STOCKIST warehouse (a depot) in one territory. The
--      CSM appoints them (set_warehouse_stockist) and names each territory's
--      or zone's trade depot (set_trade_stockist), citing a DISTRIBUTION
--      decision (A6 §16.4).
--   2. Routing: a cash or transfer trade order goes to the territory's depot,
--      else the zone's, each only while an ACTIVE STOCKIST runs it, else the
--      territory's oldest REGIONAL warehouse. Monvelo orders always go
--      REGIONAL (their dispatch is dispatch_monvelo_financing).
--   3. Fulfilment of cash and transfer trade orders: confirm (the stock is
--      held; the midnight sweep skips it), refuse (cancelled and released),
--      dispatch (stock consumed; a 6-digit code to the shop owner's verified
--      email), resend, confirm delivery with the code (5 wrong codes lock it
--      for 30 minutes). Who: fulfilment_can_dispatch for the order's
--      warehouse (its manager, so the STOCKIST; the LM; the zone's ZSM).
--   4. The delivery contact (Addition 1): the shop's phone only to the depot's
--      STOCKIST, only while the delivery is live, audited on every call.
--   5. The payout profile (Addition 2): phone, BVN and settlement account in
--      a table no API role can read; the owner sees a masked summary.
--
-- No district geography (territory and zone only). No function here names a
-- monvelo_ or web_ table (A6 §15).

-- ── 1. the STOCKIST membership and the trade depots ─────────────────────
alter table public.tenant_users
  add constraint tenant_users_stockist_territory
  check (role <> 'STOCKIST' or (territory_id is not null and zone_id is null and area_id is null));

alter table public.territories add column trade_warehouse_id uuid;
alter table public.territories
  add constraint territories_trade_warehouse_fk
  foreign key (tenant_id, trade_warehouse_id) references public.warehouses (tenant_id, id) on delete restrict;
create index territories_trade_warehouse_idx on public.territories (tenant_id, trade_warehouse_id)
  where trade_warehouse_id is not null;
comment on column public.territories.trade_warehouse_id is
  'B8b: the STOCKIST depot that fulfils this territory''s cash and transfer trade orders (set_trade_stockist).';

alter table public.zones add column trade_warehouse_id uuid;
alter table public.zones
  add constraint zones_trade_warehouse_fk
  foreign key (tenant_id, trade_warehouse_id) references public.warehouses (tenant_id, id) on delete restrict;
create index zones_trade_warehouse_idx on public.zones (tenant_id, trade_warehouse_id)
  where trade_warehouse_id is not null;
comment on column public.zones.trade_warehouse_id is
  'B8b: the zone''s fallback STOCKIST depot for cash and transfer trade orders (set_trade_stockist).';

-- the depot's ACTIVE STOCKIST, if any (internal)
create function public.trade_depot_stockist(p_tenant uuid, p_warehouse uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.profile_id
    from public.warehouses w
    join public.tenant_users tu on tu.tenant_id = w.tenant_id and tu.profile_id = w.manager_id
   where w.tenant_id = p_tenant and w.id = p_warehouse and w.kind = 'STOCKIST'
     and tu.role = 'STOCKIST' and tu.status = 'ACTIVE';
$$;
revoke all on function public.trade_depot_stockist(uuid, uuid) from public, anon, authenticated, service_role;

-- where a trade order is fulfilled (internal)
create function public.trade_fulfilment_warehouse(p_tenant uuid, p_territory uuid, p_settlement text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_wh   uuid;
  v_zone uuid;
begin
  if p_settlement in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY') then
    select t.trade_warehouse_id, t.zone_id into v_wh, v_zone
      from public.territories t where t.tenant_id = p_tenant and t.id = p_territory;
    if v_wh is not null and public.trade_depot_stockist(p_tenant, v_wh) is not null then
      return v_wh;
    end if;
    select z.trade_warehouse_id into v_wh from public.zones z where z.tenant_id = p_tenant and z.id = v_zone;
    if v_wh is not null and public.trade_depot_stockist(p_tenant, v_wh) is not null then
      return v_wh;
    end if;
  end if;
  select w.id into v_wh from public.warehouses w
   where w.tenant_id = p_tenant and w.territory_id = p_territory and w.kind = 'REGIONAL'
   order by w.created_at, w.id
   limit 1;
  return v_wh;
end;
$$;
revoke all on function public.trade_fulfilment_warehouse(uuid, uuid, text) from public, anon, authenticated, service_role;

-- ── 2. the CSM appoints the depot's STOCKIST ─────────────────────────────
create function public.set_warehouse_stockist(p_idempotency_key uuid, p_decision_id uuid,
                                              p_warehouse_id uuid, p_profile_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['CLIENT_SERVICE_MANAGER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_wh    public.warehouses;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'set_warehouse_stockist',
    jsonb_build_object('decision_id', p_decision_id, 'warehouse_id', p_warehouse_id, 'profile_id', p_profile_id));
  if v_prior is not null then
    return v_prior;
  end if;
  perform public.assert_citable_decision(v_me.tenant_id, p_decision_id, 'DISTRIBUTION');

  select * into v_wh from public.warehouses w
   where w.tenant_id = v_me.tenant_id and w.id = p_warehouse_id
     for update;
  if not found then
    raise exception 'warehouse not found' using errcode = 'P0001';
  end if;
  if v_wh.kind <> 'STOCKIST' then
    raise exception 'only a stockist depot has a stockist' using errcode = 'P0001';
  end if;
  if p_profile_id is not null and not exists (
       select 1 from public.tenant_users tu
        where tu.tenant_id = v_me.tenant_id and tu.profile_id = p_profile_id
          and tu.role = 'STOCKIST' and tu.status = 'ACTIVE' and tu.territory_id = v_wh.territory_id) then
    raise exception 'choose an active stockist of the depot''s territory' using errcode = 'P0001';
  end if;

  update public.warehouses set manager_id = p_profile_id where id = v_wh.id;
  perform public.write_audit(v_me.tenant_id, 'set_warehouse_stockist', 'warehouses', v_wh.id::text,
    jsonb_build_object('manager_id', v_wh.manager_id),
    jsonb_build_object('manager_id', p_profile_id, 'decision_id', p_decision_id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key,
    jsonb_build_object('warehouse_id', v_wh.id, 'stockist_id', p_profile_id));
end;
$$;
revoke all on function public.set_warehouse_stockist(uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.set_warehouse_stockist(uuid, uuid, uuid, uuid) to authenticated;

-- ── 3. the CSM names a territory's or a zone's trade depot ──────────────
create function public.set_trade_stockist(p_idempotency_key uuid, p_decision_id uuid,
                                          p_territory_id uuid, p_zone_id uuid, p_warehouse_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(array['CLIENT_SERVICE_MANAGER']::public.tenant_role_enum[]);
  v_prior  jsonb;
  v_wh     public.warehouses;
  v_before uuid;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'set_trade_stockist',
    jsonb_build_object('decision_id', p_decision_id, 'territory_id', p_territory_id, 'zone_id', p_zone_id,
                       'warehouse_id', p_warehouse_id));
  if v_prior is not null then
    return v_prior;
  end if;
  perform public.assert_citable_decision(v_me.tenant_id, p_decision_id, 'DISTRIBUTION');
  if num_nulls(p_territory_id, p_zone_id) <> 1 then
    raise exception 'name either a territory or a zone' using errcode = 'P0001';
  end if;
  if p_warehouse_id is not null then
    select * into v_wh from public.warehouses w where w.tenant_id = v_me.tenant_id and w.id = p_warehouse_id;
    if not found or v_wh.kind <> 'STOCKIST' then
      raise exception 'choose a stockist depot' using errcode = 'P0001';
    end if;
  end if;

  if p_territory_id is not null then
    select t.trade_warehouse_id into v_before from public.territories t
     where t.tenant_id = v_me.tenant_id and t.id = p_territory_id
       for update;
    if not found then
      raise exception 'territory not found' using errcode = 'P0001';
    end if;
    if p_warehouse_id is not null and v_wh.territory_id is distinct from p_territory_id then
      raise exception 'the depot must be in that territory' using errcode = 'P0001';
    end if;
    update public.territories set trade_warehouse_id = p_warehouse_id
     where tenant_id = v_me.tenant_id and id = p_territory_id;
    perform public.write_audit(v_me.tenant_id, 'set_trade_stockist', 'territories', p_territory_id::text,
      jsonb_build_object('trade_warehouse_id', v_before),
      jsonb_build_object('trade_warehouse_id', p_warehouse_id, 'decision_id', p_decision_id),
      p_idempotency_key);
  else
    select z.trade_warehouse_id into v_before from public.zones z
     where z.tenant_id = v_me.tenant_id and z.id = p_zone_id
       for update;
    if not found then
      raise exception 'zone not found' using errcode = 'P0001';
    end if;
    if p_warehouse_id is not null and not exists (
         select 1 from public.territories t
          where t.tenant_id = v_me.tenant_id and t.id = v_wh.territory_id and t.zone_id = p_zone_id) then
      raise exception 'the depot must be in a territory of that zone' using errcode = 'P0001';
    end if;
    update public.zones set trade_warehouse_id = p_warehouse_id
     where tenant_id = v_me.tenant_id and id = p_zone_id;
    perform public.write_audit(v_me.tenant_id, 'set_trade_stockist', 'zones', p_zone_id::text,
      jsonb_build_object('trade_warehouse_id', v_before),
      jsonb_build_object('trade_warehouse_id', p_warehouse_id, 'decision_id', p_decision_id),
      p_idempotency_key);
  end if;
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'territory_id', p_territory_id, 'zone_id', p_zone_id, 'warehouse_id', p_warehouse_id));
end;
$$;
revoke all on function public.set_trade_stockist(uuid, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.set_trade_stockist(uuid, uuid, uuid, uuid, uuid) to authenticated;

-- ── 4. place_trade_order routes through trade_fulfilment_warehouse ──────
-- (the 20261211120000 body; only the warehouse lookup changes)
create or replace function public.place_trade_order(p_idempotency_key uuid, p_shop_id uuid, p_lines jsonb, p_territory_id uuid DEFAULT NULL::uuid, p_settlement text DEFAULT 'CASH_ON_DELIVERY'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_me        public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'TM', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_prior     jsonb;
  v_terr      uuid;
  v_zone      uuid;
  v_wh        uuid;
  v_el        jsonb;
  v_sku       text;
  v_qty       numeric;
  v_product   public.central_products;
  v_skus      text[] := '{}';
  v_prices    numeric[] := '{}';
  v_qtys      numeric[] := '{}';
  v_total     numeric(15,2) := 0;
  v_order     public.orders;
  v_agent     uuid;
  i           integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'place_trade_order',
    jsonb_build_object('shop_id', p_shop_id, 'lines', p_lines, 'territory_id', p_territory_id,
                       'settlement', p_settlement));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_settlement is null or p_settlement not in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY', 'MONVELO') then
    raise exception 'choose how the shop pays: cash or transfer on delivery, or Monvelo' using errcode = 'P0001';
  end if;

  -- territory: ASA and TM sell in their own; a ZSA names one in the zone; a
  -- shop owner orders for a shop they own, in its coverage territory
  v_agent := v_me.profile_id;
  if v_me.role = 'RETAIL_SHOP_OWNER' then
    select c.territory_id into v_terr
      from public.retail_shops s
      join public.tenant_shop_coverage c on c.retail_shop_id = s.id and c.tenant_id = v_me.tenant_id
     where s.id = p_shop_id and s.owner_id = v_me.profile_id
     order by c.assigned_at, c.territory_id
     limit 1;
    if v_terr is null then
      raise exception 'you order for your own shop' using errcode = '42501';
    end if;
    if p_territory_id is not null and p_territory_id is distinct from v_terr then
      raise exception 'your shop orders in its own territory' using errcode = '42501';
    end if;
    -- the accountable agent (user 2026-12-08): the ASA of the shop's Monvelo
    -- area, else the territory's ACTIVE TM
    v_agent := public.monvelo_shop_area_asa(v_me.tenant_id, p_shop_id);
    if v_agent is null then
      select tu.profile_id into v_agent
        from public.tenant_users tu
        join public.territories t on t.tenant_id = tu.tenant_id and t.id = tu.territory_id
       where tu.tenant_id = v_me.tenant_id and tu.territory_id = v_terr
         and tu.role = 'TM' and tu.status = 'ACTIVE'
       order by (tu.profile_id = t.tm_id) desc, tu.created_at, tu.id
       limit 1;
    end if;
    if v_agent is null then
      raise exception 'no Teafair field agent covers your shop yet; ask Teafair to assign one' using errcode = 'P0001';
    end if;
  elsif v_me.role = 'ZSA' then
    if p_territory_id is null then
      raise exception 'choose the territory for this order' using errcode = 'P0001';
    end if;
    select t.zone_id into v_zone from public.territories t
     where t.id = p_territory_id and t.tenant_id = v_me.tenant_id;
    if not found or v_zone is distinct from v_me.zone_id then
      raise exception 'that territory is outside your zone' using errcode = '42501';
    end if;
    v_terr := p_territory_id;
  else
    if p_territory_id is not null and p_territory_id is distinct from v_me.territory_id then
      raise exception 'you sell in your own territory' using errcode = '42501';
    end if;
    v_terr := v_me.territory_id;
  end if;

  -- a trade order is new app work (A6 §18.4): platform and brand must both be on
  perform public.assert_state_app_operational(v_me.tenant_id, v_terr);

  if not exists (select 1 from public.retail_shops s where s.id = p_shop_id) then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'an order has 1 to 50 lines' using errcode = 'P0001';
  end if;
  for v_el in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(v_el) <> 'object' or jsonb_typeof(v_el -> 'sku_code') is distinct from 'string'
       or jsonb_typeof(v_el -> 'qty') is distinct from 'number' then
      raise exception 'each line needs a sku_code and a numeric qty' using errcode = 'P0001';
    end if;
    v_sku := v_el ->> 'sku_code';
    v_qty := (v_el ->> 'qty')::numeric;
    if v_qty <= 0 or v_qty <> round(v_qty, 3) or v_qty >= 100000000000 then
      raise exception 'the quantity of % must be above 0, with at most 3 decimals', v_sku using errcode = 'P0001';
    end if;
    if v_sku = any (v_skus) then
      raise exception '% appears on more than one line', v_sku using errcode = 'P0001';
    end if;
    select * into v_product from public.central_products p
     where p.tenant_id = v_me.tenant_id and p.sku_code = v_sku and p.is_active;
    if not found then
      raise exception '% is not an active product', v_sku using errcode = 'P0001';
    end if;
    v_skus := v_skus || v_sku;
    v_qtys := v_qtys || v_qty;
    v_prices := v_prices || v_product.wholesale_price;
    v_total := v_total + round(v_qty * v_product.wholesale_price, 2);
  end loop;

  -- B8b: cash and transfer orders go to the territory's (else the zone's)
  -- stockist depot; Monvelo orders, and every order without a depot, REGIONAL
  v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_terr, p_settlement);
  if v_wh is null then
    raise exception 'the territory has no regional warehouse' using errcode = 'P0001';
  end if;

  insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id,
                             total_amount, status, territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
  values (v_me.tenant_id, 'FIELD_SALES', p_shop_id, v_agent, v_agent,
          v_total, 'PENDING', v_terr, v_wh, p_settlement, v_me.profile_id)
  returning * into v_order;

  -- the order_items_wholesale_pack trigger enforces whole packs and the price
  for i in 1 .. coalesce(array_length(v_skus, 1), 0) loop
    insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
    values (v_me.tenant_id, v_order.id, v_skus[i], v_qtys[i], v_prices[i]);
  end loop;

  -- A6 §18.1 (Task 6b): reserved at placement, financed or not (financing
  -- approval finds the reservation in place); a cash order still PENDING at the
  -- end of its Lagos supply day is cancelled and released by the sweep
  perform public.stock_reserve_order(v_order,
    ((now() at time zone 'Africa/Lagos')::date + 1)::timestamp at time zone 'Africa/Lagos');

  perform public.write_audit(v_me.tenant_id, 'place_trade_order', 'orders', v_order.id::text,
    null,
    to_jsonb(v_order) - 'customer_name' - 'customer_phone'
      || jsonb_build_object('lines', p_lines),
    p_idempotency_key);

  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'total_amount', v_order.total_amount,
    'territory_id', v_terr, 'warehouse_id', v_wh, 'settlement_method', p_settlement));
end;
$$;

-- ── 5. trade fulfilment and the delivery code ───────────────────────────
create table public.trade_fulfilments (
  order_id            uuid primary key,
  tenant_id           uuid not null references public.tenants (id) on delete restrict,
  warehouse_id        uuid not null,
  status              text not null check (status in ('CONFIRMED', 'IN_TRANSIT', 'DELIVERED', 'REFUSED')),
  confirmed_at        timestamptz,
  confirmed_by        uuid references public.profiles (id) on delete restrict,
  refused_at          timestamptz,
  refused_by          uuid references public.profiles (id) on delete restrict,
  refusal_reason      text check (refusal_reason is null or length(refusal_reason) between 5 and 300),
  dispatched_at       timestamptz,
  dispatched_by       uuid references public.profiles (id) on delete restrict,
  tracking_reference  text check (tracking_reference is null or length(tracking_reference) <= 100),
  code_sent_at        timestamptz,
  code_failed_attempts integer not null default 0 check (code_failed_attempts between 0 and 5),
  code_locked_until   timestamptz,
  delivered_at        timestamptz,
  delivered_by        uuid references public.profiles (id) on delete restrict,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (tenant_id, order_id),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  foreign key (tenant_id, warehouse_id) references public.warehouses (tenant_id, id) on delete restrict,
  constraint trade_fulfilments_refused_reason check ((status = 'REFUSED') = (refusal_reason is not null)),
  constraint trade_fulfilments_dispatched check (status not in ('IN_TRANSIT', 'DELIVERED') or dispatched_at is not null),
  constraint trade_fulfilments_delivered check ((status = 'DELIVERED') = (delivered_at is not null))
);
create index trade_fulfilments_warehouse_idx on public.trade_fulfilments (tenant_id, warehouse_id, status);
create index trade_fulfilments_confirmed_by_idx on public.trade_fulfilments (confirmed_by) where confirmed_by is not null;
create index trade_fulfilments_refused_by_idx on public.trade_fulfilments (refused_by) where refused_by is not null;
create index trade_fulfilments_dispatched_by_idx on public.trade_fulfilments (dispatched_by) where dispatched_by is not null;
create index trade_fulfilments_delivered_by_idx on public.trade_fulfilments (delivered_by) where delivered_by is not null;
create trigger trade_fulfilments_set_updated_at before update on public.trade_fulfilments
  for each row execute function public.set_updated_at();
alter table public.trade_fulfilments enable row level security;
create policy trade_fulfilments_select_staff on public.trade_fulfilments
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()));
comment on table public.trade_fulfilments is
  'B8b: a cash or transfer trade order''s fulfilment: CONFIRMED, IN_TRANSIT, DELIVERED or REFUSED. The code lock is per order, so a resend never lifts it.';

create table public.trade_delivery_codes (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete restrict,
  order_id      uuid not null,
  code_hash     text not null,
  issued_by     uuid not null references public.profiles (id) on delete restrict,
  superseded_at timestamptz,
  consumed_at   timestamptz,
  created_at    timestamptz not null default now(),
  foreign key (tenant_id, order_id) references public.trade_fulfilments (tenant_id, order_id) on delete restrict
);
create index trade_delivery_codes_order_idx on public.trade_delivery_codes (tenant_id, order_id, created_at desc);
create index trade_delivery_codes_issued_by_idx on public.trade_delivery_codes (issued_by);
alter table public.trade_delivery_codes enable row level security;
-- no reader at all: the hash never leaves the database
revoke all on public.trade_delivery_codes from anon, authenticated;
comment on table public.trade_delivery_codes is
  'B8b: the shop owner''s 6-digit delivery codes (bcrypt). No API role reads them; a resend supersedes the live one.';

-- a trade order the caller may fulfil: cash or transfer, and fulfilment_can_dispatch (internal)
create function public.trade_can_fulfil(p_me public.tenant_users, p_order public.orders)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(p_order.channel = 'FIELD_SALES'
                  and p_order.settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY')
                  and public.fulfilment_can_dispatch(p_me, p_order), false);
$$;
revoke all on function public.trade_can_fulfil(public.tenant_users, public.orders) from public, anon, authenticated, service_role;

-- the shop owner's verified sign-in email (internal; as A6 §23.6)
create function public.trade_owner_code_email(p_order public.orders)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select lower(btrim(u.email))
    from public.retail_shops s
    join auth.users u on u.id = s.owner_id
   where s.id = p_order.retail_shop_id and u.email_confirmed_at is not null
     and u.email is not null and btrim(u.email) <> '';
$$;
revoke all on function public.trade_owner_code_email(public.orders) from public, anon, authenticated, service_role;

-- a uniform 6-digit code (as issue_otp): a 32-bit draw, rejection-sampled (internal)
create function public.trade_draw_code()
returns text
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_draw bigint;
begin
  loop
    v_draw := ('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint;
    exit when v_draw < 4294000000;
  end loop;
  return lpad((v_draw % 1000000)::text, 6, '0');
end;
$$;
revoke all on function public.trade_draw_code() from public, anon, authenticated, service_role;

-- the reference staff read out: trade orders carry no public_reference (internal)
create function public.trade_order_reference(p_order_id uuid)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select 'TR-' || upper(substr(replace(p_order_id::text, '-', ''), 1, 6));
$$;
revoke all on function public.trade_order_reference(uuid) from public, anon, authenticated, service_role;

-- 5a. confirm: the depot takes the order; its stock is held
create function public.confirm_trade_order(p_idempotency_key uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_prior jsonb;
  v_order public.orders;
  v_ful   public.trade_fulfilments;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'confirm_trade_order',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  select * into v_ful from public.trade_fulfilments f where f.order_id = v_order.id for update;
  if v_ful.status = 'CONFIRMED' then
    return public.idempotency_complete(p_idempotency_key,
      jsonb_build_object('order_id', v_order.id, 'status', 'CONFIRMED'));
  end if;
  if v_ful.order_id is not null or v_order.status <> 'PENDING' then
    raise exception 'this order is no longer waiting for confirmation' using errcode = 'P0001';
  end if;

  insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, confirmed_at, confirmed_by)
  values (v_order.id, v_order.tenant_id, v_order.fulfilment_warehouse_id, 'CONFIRMED', now(), v_me.profile_id);
  -- the stock stays reserved for this order; the sweep skips a confirmed order
  perform public.stock_hold_order(v_order.tenant_id, v_order.id, now() + interval '7 days');

  perform public.write_audit(v_order.tenant_id, 'confirm_trade_order', 'orders', v_order.id::text,
    jsonb_build_object('fulfilment', null),
    jsonb_build_object('fulfilment', 'CONFIRMED', 'warehouse_id', v_order.fulfilment_warehouse_id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key,
    jsonb_build_object('order_id', v_order.id, 'status', 'CONFIRMED'));
end;
$$;
revoke all on function public.confirm_trade_order(uuid, uuid) from public, anon;
grant execute on function public.confirm_trade_order(uuid, uuid) to authenticated;

-- 5b. refuse: before dispatch only; the order is cancelled and its stock released
create function public.refuse_trade_order(p_idempotency_key uuid, p_order_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(null);
  v_prior  jsonb;
  v_reason text := nullif(regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g'), '');
  v_order  public.orders;
  v_ful    public.trade_fulfilments;
  v_rel    integer;
  v_ref    text;
  v_to     uuid;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'refuse_trade_order',
    jsonb_build_object('order_id', p_order_id, 'reason', v_reason));
  if v_prior is not null then
    return v_prior;
  end if;
  if v_reason is null or length(v_reason) not between 5 and 300 then
    raise exception 'give a reason of 5 to 300 characters' using errcode = 'P0001';
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  select * into v_ful from public.trade_fulfilments f where f.order_id = v_order.id for update;
  if v_order.status <> 'PENDING' or (v_ful.order_id is not null and v_ful.status <> 'CONFIRMED') then
    raise exception 'only an order not yet dispatched can be refused' using errcode = 'P0001';
  end if;

  update public.orders set status = 'CANCELLED' where id = v_order.id;
  v_rel := public.stock_release_order(v_order.tenant_id, v_order.id, 'CANCELLED');
  insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, refused_at, refused_by, refusal_reason)
  values (v_order.id, v_order.tenant_id, v_order.fulfilment_warehouse_id, 'REFUSED', now(), v_me.profile_id, v_reason)
  on conflict (order_id) do update
    set status = 'REFUSED', refused_at = excluded.refused_at, refused_by = excluded.refused_by,
        refusal_reason = excluded.refusal_reason;

  -- fixed copy and ids only: the accountable agent, and whoever placed it
  v_ref := public.trade_order_reference(v_order.id);
  for v_to in
    select distinct x from unnest(array[v_order.teafair_agent_id, v_order.placed_by]) x where x is not null
  loop
    insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
    values (v_order.tenant_id, v_to, 'TRADE_ORDER_REFUSED', 'A trade order was refused',
            'The depot could not fulfil this order. Its stock has been released.',
            jsonb_build_object('order_id', v_order.id, 'reference', v_ref));
  end loop;

  perform public.write_audit(v_order.tenant_id, 'refuse_trade_order', 'orders', v_order.id::text,
    jsonb_build_object('status', v_order.status, 'fulfilment', v_ful.status),
    jsonb_build_object('status', 'CANCELLED', 'fulfilment', 'REFUSED', 'reason', v_reason,
                       'reservations_released', v_rel),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key,
    jsonb_build_object('order_id', v_order.id, 'status', 'REFUSED'));
end;
$$;
revoke all on function public.refuse_trade_order(uuid, uuid, text) from public, anon;
grant execute on function public.refuse_trade_order(uuid, uuid, text) to authenticated;

-- 5c. dispatch: the stock leaves the depot; the owner's code is drawn here,
-- returned to the gateway once (never stored), and emailed by it
create function public.dispatch_trade_order(p_idempotency_key uuid, p_order_id uuid,
                                            p_tracking_reference text, p_gateway_proof text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_prior jsonb;
  v_track text := nullif(btrim(coalesce(p_tracking_reference, '')), '');
  v_order public.orders;
  v_ful   public.trade_fulfilments;
  v_email text;
  v_stock jsonb;
  v_code  text;
  v_row   public.trade_delivery_codes;
  v_reply jsonb;
begin
  perform public.assert_gateway_proof(p_gateway_proof);
  -- neither the proof nor the code is part of the stored request
  v_prior := public.idempotency_begin(p_idempotency_key, 'dispatch_trade_order',
    jsonb_build_object('order_id', p_order_id, 'tracking_reference', v_track));
  if v_prior is not null then
    return v_prior || jsonb_build_object('replayed', true);
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  select * into v_ful from public.trade_fulfilments f where f.order_id = v_order.id for update;
  if v_ful.status is distinct from 'CONFIRMED' or v_order.status <> 'PENDING' then
    raise exception 'confirm the order before dispatching it' using errcode = 'P0001';
  end if;
  if length(v_track) > 100 then
    raise exception 'the tracking reference must be at most 100 characters' using errcode = 'P0001';
  end if;
  v_email := public.trade_owner_code_email(v_order);
  if v_email is null then
    raise exception 'the shop owner has no verified email, so no delivery code can be sent; ask Teafair to register the owner'
      using errcode = 'P0001';
  end if;

  v_stock := public.stock_consume_order(v_order, v_me.profile_id);
  update public.orders set status = 'IN_TRANSIT' where id = v_order.id;
  update public.trade_fulfilments
     set status = 'IN_TRANSIT', dispatched_at = now(), dispatched_by = v_me.profile_id,
         tracking_reference = v_track, code_sent_at = now()
   where order_id = v_order.id;

  v_code := public.trade_draw_code();
  insert into public.trade_delivery_codes (tenant_id, order_id, code_hash, issued_by)
  values (v_order.tenant_id, v_order.id, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), v_me.profile_id)
  returning * into v_row;

  perform public.write_audit(v_order.tenant_id, 'dispatch_trade_order', 'orders', v_order.id::text,
    jsonb_build_object('status', v_order.status, 'fulfilment', 'CONFIRMED'),
    jsonb_build_object('status', 'IN_TRANSIT', 'fulfilment', 'IN_TRANSIT', 'tracking_reference', v_track,
                       'stock', v_stock, 'code_id', v_row.id),
    p_idempotency_key);

  -- the stored reply has neither the code nor the owner's address
  v_reply := public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'status', 'IN_TRANSIT', 'reference', public.trade_order_reference(v_order.id),
    'code_id', v_row.id));
  return v_reply || jsonb_build_object('code', v_code, 'destination_email', v_email, 'replayed', false);
end;
$$;
revoke all on function public.dispatch_trade_order(uuid, uuid, text, text) from public, anon;
grant execute on function public.dispatch_trade_order(uuid, uuid, text, text) to authenticated;

-- 5d. a new code (at most 3 an hour); the old one stops working; a lock stays
create function public.resend_trade_delivery_code(p_idempotency_key uuid, p_order_id uuid, p_gateway_proof text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_in_hour constant integer := 3;
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_prior jsonb;
  v_order public.orders;
  v_ful   public.trade_fulfilments;
  v_email text;
  v_code  text;
  v_row   public.trade_delivery_codes;
  v_reply jsonb;
begin
  perform public.assert_gateway_proof(p_gateway_proof);
  v_prior := public.idempotency_begin(p_idempotency_key, 'resend_trade_delivery_code',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior || jsonb_build_object('replayed', true);
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  select * into v_ful from public.trade_fulfilments f where f.order_id = v_order.id for update;
  if v_ful.status is distinct from 'IN_TRANSIT' then
    raise exception 'only an order out for delivery takes a new code' using errcode = 'P0001';
  end if;
  if (select count(*) from public.trade_delivery_codes c
       where c.tenant_id = v_order.tenant_id and c.order_id = v_order.id
         and c.created_at > now() - interval '1 hour') >= c_max_in_hour then
    raise exception 'too many codes for this delivery; try again within the hour' using errcode = 'P0001';
  end if;
  v_email := public.trade_owner_code_email(v_order);
  if v_email is null then
    raise exception 'the shop owner has no verified email, so no delivery code can be sent; ask Teafair to register the owner'
      using errcode = 'P0001';
  end if;

  update public.trade_delivery_codes set superseded_at = now()
   where tenant_id = v_order.tenant_id and order_id = v_order.id
     and superseded_at is null and consumed_at is null;
  v_code := public.trade_draw_code();
  insert into public.trade_delivery_codes (tenant_id, order_id, code_hash, issued_by)
  values (v_order.tenant_id, v_order.id, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), v_me.profile_id)
  returning * into v_row;
  update public.trade_fulfilments set code_sent_at = now() where order_id = v_order.id;

  perform public.write_audit(v_order.tenant_id, 'resend_trade_delivery_code', 'orders', v_order.id::text,
    null, jsonb_build_object('code_id', v_row.id), p_idempotency_key);
  v_reply := public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', public.trade_order_reference(v_order.id), 'code_id', v_row.id));
  return v_reply || jsonb_build_object('code', v_code, 'destination_email', v_email, 'replayed', false);
end;
$$;
revoke all on function public.resend_trade_delivery_code(uuid, uuid, text) from public, anon;
grant execute on function public.resend_trade_delivery_code(uuid, uuid, text) to authenticated;

-- 5e. the deliverer types the code the owner reads out. A wrong or locked
-- code is data (A5 R5), so the counter commits; the gateway makes it a 422.
create function public.confirm_trade_delivery(p_idempotency_key uuid, p_order_id uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_max_attempts constant integer := 5;
  c_lock         constant interval := interval '30 minutes';
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_prior jsonb;
  v_order public.orders;
  v_ful   public.trade_fulfilments;
  v_code  public.trade_delivery_codes;
  v_fails integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'confirm_trade_delivery',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  if p_code is null or p_code !~ '^[0-9]{6}$' then
    raise exception 'the delivery code must be 6 digits' using errcode = 'P0001';
  end if;
  select * into v_ful from public.trade_fulfilments f where f.order_id = v_order.id for update;
  if v_ful.status = 'DELIVERED' then
    return public.idempotency_complete(p_idempotency_key, jsonb_build_object('confirmed', true));
  end if;
  if v_ful.status is distinct from 'IN_TRANSIT' then
    raise exception 'this order is not out for delivery' using errcode = 'P0001';
  end if;
  if v_ful.code_locked_until > now() then
    return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
      'confirmed', false, 'reason', 'LOCKED', 'locked_until', v_ful.code_locked_until));
  end if;

  select * into v_code from public.trade_delivery_codes c
   where c.tenant_id = v_order.tenant_id and c.order_id = v_order.id
     and c.superseded_at is null and c.consumed_at is null
   order by c.created_at desc
   limit 1
     for update;
  if v_code.id is null then
    raise exception 'this delivery has no live code; send a new one' using errcode = 'P0001';
  end if;

  if v_code.code_hash <> extensions.crypt(p_code, v_code.code_hash) then
    v_fails := v_ful.code_failed_attempts + 1;
    if v_fails >= c_max_attempts then
      update public.trade_fulfilments set code_failed_attempts = 0, code_locked_until = now() + c_lock
       where order_id = v_order.id returning * into v_ful;
    else
      update public.trade_fulfilments set code_failed_attempts = v_fails
       where order_id = v_order.id returning * into v_ful;
    end if;
    perform public.write_audit(v_order.tenant_id, 'TRADE_DELIVERY_CODE_FAILED', 'orders', v_order.id::text,
      null, jsonb_build_object('failed_attempts', v_fails, 'locked_until', v_ful.code_locked_until),
      p_idempotency_key);
    return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
      'confirmed', false,
      'reason', case when v_fails >= c_max_attempts then 'LOCKED' else 'INVALID' end,
      'attempts_remaining', greatest(c_max_attempts - v_fails, 0),
      'locked_until', v_ful.code_locked_until));
  end if;

  update public.trade_delivery_codes set consumed_at = now() where id = v_code.id;
  update public.orders set status = 'DELIVERED' where id = v_order.id;
  update public.trade_fulfilments
     set status = 'DELIVERED', delivered_at = now(), delivered_by = v_me.profile_id,
         code_failed_attempts = 0, code_locked_until = null
   where order_id = v_order.id;
  perform public.write_audit(v_order.tenant_id, 'confirm_trade_delivery', 'orders', v_order.id::text,
    jsonb_build_object('status', 'IN_TRANSIT'),
    jsonb_build_object('status', 'DELIVERED', 'code_id', v_code.id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object('confirmed', true));
end;
$$;
revoke all on function public.confirm_trade_delivery(uuid, uuid, text) from public, anon;
grant execute on function public.confirm_trade_delivery(uuid, uuid, text) to authenticated;

-- 5f. the midnight sweep leaves a confirmed trade order alone
create or replace function public.stock_reservation_sweep()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_rel   integer;
  v_count integer := 0;
begin
  for v_order in
    select o.* from public.orders o
     where o.status = 'PENDING'
       and exists (select 1 from public.stock_reservations r
                    where r.tenant_id = o.tenant_id and r.order_id = o.id
                      and r.status = 'RESERVED' and r.expires_at <= now())
       and not exists (select 1 from public.payments p
                        where p.tenant_id = o.tenant_id and p.order_id = o.id and p.payment_status = 'SUCCESS'
                          -- R16: an unfunded Monvelo payment holds no stock
                          and not public.payment_for_monvelo(p))
       -- B8b: a depot has confirmed it; only a refusal or a delivery ends it
       and not exists (select 1 from public.trade_fulfilments f
                        where f.tenant_id = o.tenant_id and f.order_id = o.id and f.status = 'CONFIRMED')
     order by o.id
       for update of o skip locked
  loop
    update public.orders set status = 'CANCELLED' where id = v_order.id;
    v_rel := public.stock_release_order(v_order.tenant_id, v_order.id, 'CANCELLED');
    perform public.write_audit(v_order.tenant_id, 'stock_reservation_sweep', 'orders', v_order.id::text,
      jsonb_build_object('status', v_order.status),
      jsonb_build_object('status', 'CANCELLED', 'reason', 'RESERVATION_EXPIRED', 'channel', v_order.channel,
                         'reservations_released', v_rel),
      null, 'CRON', v_order.teafair_agent_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- 5g. trade notices sit with deliveries in the Action Inbox
create or replace function public.notification_category(p_kind text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
           when p_kind like 'MONVELO_%' then 'monvelo'
           when p_kind in ('DELIVERY_LOCKED', 'WEB_ORDER_PAID', 'PICKUP_ESCALATED')
             or p_kind like 'TRADE_%' then 'delivery'
           when p_kind in ('SUPPORT_TICKET_ACTIVITY', 'TENANT_TICKET_ACTIVITY', 'TENANT_TICKET_UPDATE') then 'support'
           when p_kind = 'CHAT_MESSAGE' then 'chat'
           when p_kind = 'TENANT_INVITE' then 'team'
           else 'other'
         end;
$$;

-- ── 6. the delivery contact, just in time (Addition 1) ──────────────────
-- Who may read a trade order's shop phone, and as what (internal). B8b: the
-- STOCKIST who runs the order's depot. B9 adds the DSA here.
create function public.trade_contact_role(p_me public.tenant_users, p_order public.orders)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
           when coalesce(p_me.status = 'ACTIVE' and p_me.tenant_id = p_order.tenant_id, false)
                and p_me.role = 'STOCKIST'
                and exists (select 1 from public.warehouses w
                             where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
                               and w.kind = 'STOCKIST' and w.manager_id = p_me.profile_id)
             then 'STOCKIST'
         end;
$$;
revoke all on function public.trade_contact_role(public.tenant_users, public.orders) from public, anon, authenticated, service_role;

-- VOLATILE: it writes an audit row (as get_order_dispute_evidence, A5 R8).
-- A read, so no idempotency key; every call that returns a number is audited.
create function public.get_active_delivery_contact(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_order public.orders;
  v_role  text;
  v_ful   text;
  v_shop  public.retail_shops;
begin
  select o.* into v_order from public.orders o where o.id = p_order_id and o.tenant_id = v_me.tenant_id;
  if v_order.id is null then
    raise exception 'not permitted to read this delivery''s contact' using errcode = '42501';
  end if;
  v_role := public.trade_contact_role(v_me, v_order);
  if v_role is null then
    raise exception 'not permitted to read this delivery''s contact' using errcode = '42501';
  end if;
  select f.status into v_ful from public.trade_fulfilments f
   where f.tenant_id = v_order.tenant_id and f.order_id = v_order.id;
  if v_ful is null or v_ful not in ('CONFIRMED', 'IN_TRANSIT') or v_order.status not in ('PENDING', 'IN_TRANSIT') then
    raise exception 'the shop''s contact is available only while its delivery is live' using errcode = '42501';
  end if;
  select * into v_shop from public.retail_shops s where s.id = v_order.retail_shop_id;

  -- the order and the shop, never the number
  perform public.write_audit(v_order.tenant_id, 'TRADE_DELIVERY_CONTACT_VIEWED', 'retail_shops', v_shop.id::text,
    null, jsonb_build_object('order_id', v_order.id, 'as', v_role, 'fulfilment', v_ful,
                             'phone_on_file', v_shop.contact_phone is not null),
    null);
  return jsonb_build_object('order_id', v_order.id, 'shop_name', v_shop.shop_name,
                            'contact_phone', v_shop.contact_phone);
end;
$$;
revoke all on function public.get_active_delivery_contact(uuid) from public, anon;
grant execute on function public.get_active_delivery_contact(uuid) to authenticated;

-- ── 7. the stockist's reads (no phone, no email) ─────────────────────────
-- the depots the caller runs in the active tenant (internal)
create function public.stockist_depot_ids(p_me public.tenant_users)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select w.id from public.warehouses w
   where w.tenant_id = p_me.tenant_id and w.kind = 'STOCKIST' and w.manager_id = p_me.profile_id
     and p_me.role = 'STOCKIST' and p_me.status = 'ACTIVE';
$$;
revoke all on function public.stockist_depot_ids(public.tenant_users) from public, anon, authenticated, service_role;

-- one order as the stockist sees it (internal)
create function public.stockist_order_row(p_order public.orders, p_ful public.trade_fulfilments)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_id', p_order.id,
    'reference', public.trade_order_reference(p_order.id),
    'shop_name', s.shop_name,
    'address', s.address_text,
    'territory', t.territory_name,
    'settlement_method', p_order.settlement_method,
    'total_amount', p_order.total_amount,
    'placed_at', p_order.created_at,
    'owner_email_on_file', public.trade_owner_code_email(p_order) is not null,
    'lines', coalesce((select jsonb_agg(jsonb_build_object('sku_code', i.sku_code, 'product_name', p.product_name,
                                                           'size_label', p.size_label, 'qty', i.qty)
                                        order by p.product_name, i.sku_code)
                         from public.order_items i
                         left join public.central_products p on p.tenant_id = i.tenant_id and p.sku_code = i.sku_code
                        where i.tenant_id = p_order.tenant_id and i.order_id = p_order.id), '[]'::jsonb),
    'status', coalesce(p_ful.status, 'NEW'),
    'confirmed_at', p_ful.confirmed_at,
    'dispatched_at', p_ful.dispatched_at,
    'tracking_reference', p_ful.tracking_reference,
    'code_sent_at', p_ful.code_sent_at,
    'code_attempts_remaining', 5 - coalesce(p_ful.code_failed_attempts, 0),
    'code_locked_until', case when p_ful.code_locked_until > now() then p_ful.code_locked_until end,
    'closed_at', coalesce(p_ful.delivered_at, p_ful.refused_at),
    'refusal_reason', p_ful.refusal_reason)
  from public.retail_shops s
  left join public.territories t on t.tenant_id = p_order.tenant_id and t.id = p_order.territory_id
  where s.id = p_order.retail_shop_id;
$$;
revoke all on function public.stockist_order_row(public.orders, public.trade_fulfilments) from public, anon, authenticated, service_role;

create function public.get_stockist_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(array['STOCKIST']::public.tenant_role_enum[]);
  v_today  date := (now() at time zone 'Africa/Lagos')::date;
  v_depots jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'territory', t.territory_name)
                            order by w.name), '[]'::jsonb)
    into v_depots
    from public.warehouses w
    left join public.territories t on t.tenant_id = w.tenant_id and t.id = w.territory_id
   where w.id in (select public.stockist_depot_ids(v_me));

  return jsonb_build_object(
    'depots', v_depots,
    'to_confirm', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.stockist_order_row(o, f) as row, o.created_at as at
          from public.orders o
          left join public.trade_fulfilments f on f.order_id = o.id
         where o.tenant_id = v_me.tenant_id
           and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
           and o.channel = 'FIELD_SALES' and o.settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY')
           and o.status = 'PENDING' and f.order_id is null
         order by o.created_at limit 50) r), '[]'::jsonb),
    'to_dispatch', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.stockist_order_row(o, f) as row, f.confirmed_at as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status = 'CONFIRMED'
           and f.warehouse_id in (select public.stockist_depot_ids(v_me))
         order by f.confirmed_at limit 50) r), '[]'::jsonb),
    'in_transit', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.stockist_order_row(o, f) as row, f.dispatched_at as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT'
           and f.warehouse_id in (select public.stockist_depot_ids(v_me))
         order by f.dispatched_at limit 50) r), '[]'::jsonb),
    'closed_today', coalesce((
      select jsonb_agg(r.row order by r.at desc) from (
        select public.stockist_order_row(o, f) as row, coalesce(f.delivered_at, f.refused_at) as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status in ('DELIVERED', 'REFUSED')
           and f.warehouse_id in (select public.stockist_depot_ids(v_me))
           and (coalesce(f.delivered_at, f.refused_at) at time zone 'Africa/Lagos')::date = v_today
         order by coalesce(f.delivered_at, f.refused_at) desc limit 20) r), '[]'::jsonb));
end;
$$;
revoke all on function public.get_stockist_orders() from public, anon;
grant execute on function public.get_stockist_orders() to authenticated;

-- the depot's stock per product (internal)
create function public.stockist_stock_rows(p_me public.tenant_users)
returns table (warehouse_id uuid, sku_code text, product_name text, size_label text, carton_units integer,
               on_hand numeric, reserved numeric, available numeric, nearest_expiry timestamptz, state text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.warehouse_id, b.sku_code, p.product_name, p.size_label, p.carton_units,
         sum(b.quantity), sum(b.quantity_reserved), sum(b.quantity - b.quantity_reserved),
         min(b.expires_at),
         case when sum(b.quantity - b.quantity_reserved) <= 0 then 'out'
              when p.carton_units is not null and sum(b.quantity - b.quantity_reserved) < p.carton_units then 'low'
              else 'in_stock' end
    from public.inventory_batches b
    join public.central_products p on p.tenant_id = b.tenant_id and p.sku_code = b.sku_code
   where b.tenant_id = p_me.tenant_id
     and b.warehouse_id in (select public.stockist_depot_ids(p_me))
     and (b.expires_at is null or b.expires_at > now())
   group by b.warehouse_id, b.sku_code, p.product_name, p.size_label, p.carton_units;
$$;
revoke all on function public.stockist_stock_rows(public.tenant_users) from public, anon, authenticated, service_role;

create function public.get_stockist_stock()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(array['STOCKIST']::public.tenant_role_enum[]);
begin
  return jsonb_build_object('items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'warehouse_id', r.warehouse_id, 'sku_code', r.sku_code, 'product_name', r.product_name,
             'size_label', r.size_label, 'carton_units', r.carton_units, 'on_hand', r.on_hand,
             'reserved', r.reserved, 'available', r.available, 'nearest_expiry', r.nearest_expiry,
             'state', r.state)
           order by case r.state when 'out' then 0 when 'low' then 1 else 2 end, r.product_name, r.sku_code)
      from public.stockist_stock_rows(v_me) r), '[]'::jsonb));
end;
$$;
revoke all on function public.get_stockist_stock() from public, anon;
grant execute on function public.get_stockist_stock() to authenticated;

create function public.get_stockist_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['STOCKIST']::public.tenant_role_enum[]);
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_out   jsonb;
begin
  select jsonb_build_object(
    'depots', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'territory', t.territory_name)
                                         order by w.name)
                          from public.warehouses w
                          left join public.territories t on t.tenant_id = w.tenant_id and t.id = w.territory_id
                         where w.id in (select public.stockist_depot_ids(v_me))), '[]'::jsonb),
    'to_confirm', (select count(*) from public.orders o
                    where o.tenant_id = v_me.tenant_id
                      and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
                      and o.channel = 'FIELD_SALES'
                      and o.settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY')
                      and o.status = 'PENDING'
                      and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)),
    'to_dispatch', (select count(*) from public.trade_fulfilments f
                     where f.tenant_id = v_me.tenant_id and f.status = 'CONFIRMED'
                       and f.warehouse_id in (select public.stockist_depot_ids(v_me))),
    'in_transit', (select count(*) from public.trade_fulfilments f
                    where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT'
                      and f.warehouse_id in (select public.stockist_depot_ids(v_me))),
    'in_transit_value', (select coalesce(sum(o.total_amount), 0) from public.trade_fulfilments f
                          join public.orders o on o.id = f.order_id
                         where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT'
                           and f.warehouse_id in (select public.stockist_depot_ids(v_me))),
    'delivered_today', (select count(*) from public.trade_fulfilments f
                         where f.tenant_id = v_me.tenant_id and f.status = 'DELIVERED'
                           and f.warehouse_id in (select public.stockist_depot_ids(v_me))
                           and (f.delivered_at at time zone 'Africa/Lagos')::date = v_today),
    'delivered_today_value', (select coalesce(sum(o.total_amount), 0) from public.trade_fulfilments f
                               join public.orders o on o.id = f.order_id
                              where f.tenant_id = v_me.tenant_id and f.status = 'DELIVERED'
                                and f.warehouse_id in (select public.stockist_depot_ids(v_me))
                                and (f.delivered_at at time zone 'Africa/Lagos')::date = v_today),
    'refused_today', (select count(*) from public.trade_fulfilments f
                       where f.tenant_id = v_me.tenant_id and f.status = 'REFUSED'
                         and f.warehouse_id in (select public.stockist_depot_ids(v_me))
                         and (f.refused_at at time zone 'Africa/Lagos')::date = v_today),
    'stock', (select jsonb_build_object('products', count(*),
                                        'low', count(*) filter (where r.state = 'low'),
                                        'out', count(*) filter (where r.state = 'out'))
                from public.stockist_stock_rows(v_me) r))
  into v_out;
  return v_out;
end;
$$;
revoke all on function public.get_stockist_today() from public, anon;
grant execute on function public.get_stockist_today() to authenticated;

-- ── 8. the payout and KYC profile (Addition 2) ──────────────────────────
create table public.agent_payout_profiles (
  profile_id     uuid primary key references public.profiles (id) on delete restrict,
  phone_number   text not null check (phone_number ~ '^\+234[789][01][0-9]{8}$'),
  bvn            text not null check (bvn ~ '^[0-9]{11}$'),
  bank_code      text not null check (bank_code ~ '^[0-9]{3,6}$'),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger agent_payout_profiles_set_updated_at before update on public.agent_payout_profiles
  for each row execute function public.set_updated_at();
alter table public.agent_payout_profiles enable row level security;
-- no policy and no grant: no API role reads or writes a row. The owner sees a
-- masked summary through get_my_payout_profile; finance reads it as
-- service_role (B10 settlement).
revoke all on public.agent_payout_profiles from anon, authenticated, service_role;
grant select on public.agent_payout_profiles to service_role;
comment on table public.agent_payout_profiles is
  'B8b Addition 2: a field or fulfilment person''s payout phone, BVN and settlement account (NUBAN + bank code). No grant to anon or authenticated; service_role SELECT only. Never in an audit or idempotency row.';

-- +234XXXXXXXXXX from 0…, 234… or +234… (spaces, dots and dashes ignored), else null (internal)
create function public.normalise_ng_mobile(p_phone text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
           when d ~ '^0[789][01][0-9]{8}$' then '+234' || substr(d, 2)
           when d ~ '^234[789][01][0-9]{8}$' then '+' || d
           when d ~ '^\+234[789][01][0-9]{8}$' then d
         end
    from (select regexp_replace(coalesce(p_phone, ''), '[\s.()-]', '', 'g') as d) x;
$$;
revoke all on function public.normalise_ng_mobile(text) from public, anon, authenticated, service_role;

-- the masked summary (internal)
create function public.payout_profile_summary(p_profile uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce((
    select jsonb_build_object(
             'on_file', true,
             'phone', a.phone_number,
             'bvn_on_file', true,
             'bvn_last4', right(a.bvn, 4),
             'bank_code', a.bank_code,
             'account_last4', right(a.account_number, 4),
             'updated_at', a.updated_at)
      from public.agent_payout_profiles a where a.profile_id = p_profile),
    jsonb_build_object('on_file', false, 'phone', null, 'bvn_on_file', false, 'bvn_last4', null,
                       'bank_code', null, 'account_last4', null, 'updated_at', null));
$$;
revoke all on function public.payout_profile_summary(uuid) from public, anon, authenticated, service_role;

create function public.upsert_agent_payout_profile(p_idempotency_key uuid, p_phone text, p_bvn text,
                                                   p_bank_code text, p_account_number text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(
              array['ASA', 'DSA', 'ZSA', 'DSM', 'TM', 'ZSM', 'STOCKIST']::public.tenant_role_enum[]);
  v_prior   jsonb;
  v_phone   text := nullif(btrim(coalesce(p_phone, '')), '');
  v_bvn     text := nullif(btrim(coalesce(p_bvn, '')), '');
  v_bank    text := nullif(btrim(coalesce(p_bank_code, '')), '');
  v_account text := nullif(btrim(coalesce(p_account_number, '')), '');
  v_before  public.agent_payout_profiles;
  v_after   public.agent_payout_profiles;
  -- the stored request carries salted digests, never the values (Addition 2)
  v_salt    text := p_idempotency_key::text || ':';
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'upsert_agent_payout_profile', jsonb_build_object(
    'phone', case when v_phone is not null then encode(extensions.digest(v_salt || v_phone, 'sha256'), 'hex') end,
    'bvn', case when v_bvn is not null then encode(extensions.digest(v_salt || v_bvn, 'sha256'), 'hex') end,
    'bank_code', v_bank,
    'account', case when v_account is not null then encode(extensions.digest(v_salt || v_account, 'sha256'), 'hex') end));
  if v_prior is not null then
    return v_prior;
  end if;

  if v_phone is not null then
    v_phone := public.normalise_ng_mobile(v_phone);
    if v_phone is null then
      raise exception 'enter a Nigerian mobile number, such as 0803 123 4567' using errcode = 'P0001';
    end if;
  end if;
  if v_bvn is not null and v_bvn !~ '^[0-9]{11}$' then
    raise exception 'a BVN is 11 digits' using errcode = 'P0001';
  end if;
  if v_bank is not null and v_bank !~ '^[0-9]{3,6}$' then
    raise exception 'a bank code is 3 to 6 digits' using errcode = 'P0001';
  end if;
  if v_account is not null and v_account !~ '^[0-9]{10}$' then
    raise exception 'an account number (NUBAN) is 10 digits' using errcode = 'P0001';
  end if;

  select * into v_before from public.agent_payout_profiles a where a.profile_id = v_me.profile_id for update;
  if v_before.profile_id is null then
    if num_nulls(v_phone, v_bvn, v_bank, v_account) > 0 then
      raise exception 'the first save needs your phone, BVN, bank and account number' using errcode = 'P0001';
    end if;
    insert into public.agent_payout_profiles (profile_id, phone_number, bvn, bank_code, account_number)
    values (v_me.profile_id, v_phone, v_bvn, v_bank, v_account)
    returning * into v_after;
  else
    if num_nulls(v_phone, v_bvn, v_bank, v_account) = 4 then
      raise exception 'nothing to change' using errcode = 'P0001';
    end if;
    update public.agent_payout_profiles
       set phone_number = coalesce(v_phone, phone_number), bvn = coalesce(v_bvn, bvn),
           bank_code = coalesce(v_bank, bank_code), account_number = coalesce(v_account, account_number)
     where profile_id = v_me.profile_id
    returning * into v_after;
  end if;

  -- a masked record only: no phone, BVN or full account number
  perform public.write_audit(v_me.tenant_id, 'upsert_agent_payout_profile', 'agent_payout_profiles',
    v_me.profile_id::text,
    case when v_before.profile_id is null then null
         else jsonb_build_object('bank_code', v_before.bank_code, 'account_last4', right(v_before.account_number, 4)) end,
    jsonb_build_object('bvn_on_file', true, 'bvn_changed', v_before.bvn is distinct from v_after.bvn,
                       'phone_changed', v_before.phone_number is distinct from v_after.phone_number,
                       'bank_code', v_after.bank_code, 'account_last4', right(v_after.account_number, 4)),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, public.payout_profile_summary(v_me.profile_id));
end;
$$;
revoke all on function public.upsert_agent_payout_profile(uuid, text, text, text, text) from public, anon;
grant execute on function public.upsert_agent_payout_profile(uuid, text, text, text, text) to authenticated;

create function public.get_my_payout_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(
         array['ASA', 'DSA', 'ZSA', 'DSM', 'TM', 'ZSM', 'STOCKIST']::public.tenant_role_enum[]);
begin
  return public.payout_profile_summary(v_me.profile_id);
end;
$$;
revoke all on function public.get_my_payout_profile() from public, anon;
grant execute on function public.get_my_payout_profile() to authenticated;
