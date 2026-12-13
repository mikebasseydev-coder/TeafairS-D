-- B8c (user 2026-12-13): the Central/Regional warehouse workspace and the
-- Finance payment-clearance gate.
--
-- Rulings (2026-12-13):
--   * The Central/Regional warehouse is run by the existing LOGISTICS_MANAGER
--     (tenant-wide: every CENTRAL and REGIONAL warehouse of the tenant); no
--     new warehouse role.
--   * A new tenant role, FINANCE_OFFICER (tenant-wide, invited by the CSM),
--     with TENANT_ADMIN, clears bank transfers. One membership per person per
--     tenant (tenant_users unique (tenant_id, profile_id)), so nobody is both
--     the warehouse and Finance in one tenant.
--   * A new settlement, BANK_TRANSFER, is paid before dispatch. It is the
--     only cash-free way to buy from a Central/Regional warehouse: cash and
--     transfer on delivery stay with STOCKIST depots, and a territory with no
--     depot pays by bank transfer first (or Monvelo).
--   * Monvelo orders at the warehouse are shown read-only, from `orders`
--     only (no monvelo_ table is read here, pgTAP 045).
--
--   1. FINANCE_OFFICER is tenant-wide; BANK_TRANSFER joins the settlements.
--   2. trade_payment_clearances: Finance's record that the transfer arrived.
--      A transfer reference clears one order only, per tenant.
--   3. Routing: CASH and TRANSFER on delivery go to a depot with an ACTIVE
--      STOCKIST or are refused; BANK_TRANSFER goes to the territory's REGIONAL
--      warehouse, else the tenant's CENTRAL one; MONVELO as before.
--   4. The gate, on the table: a BANK_TRANSFER order's fulfilment cannot be
--      CONFIRMED or IN_TRANSIT before Finance clears it, and is never REFUSED
--      at the warehouse (the money is in; a refund is Finance's). Whoever
--      calls (LM, ZSM, a depot manager), the trigger decides.
--   5. A Central/Regional warehouse never fulfils an on-delivery order (the
--      warehouse collects no cash).
--   6. approve_trade_order_payment (FINANCE_OFFICER, TENANT_ADMIN; never
--      the order's placer or accountable agent) and its read.
--   7. The LM's reads: get_warehouse_today, get_warehouse_orders,
--      get_warehouse_stock. No phone, no email.
--   8. The delivery contact: the LM for a Central/Regional warehouse order.
--   9. Invitations: the CSM invites a FINANCE_OFFICER; a ZSM invites a
--      STOCKIST into a territory of their zone.
--  10. get_trade_catalogue: stock from the warehouse the order will use, and
--      the settlements that warehouse takes.

-- ── 1. the role and the settlement ──────────────────────────────────────
alter table public.tenant_users drop constraint tenant_users_tenant_wide_roles;
alter table public.tenant_users
  add constraint tenant_users_tenant_wide_roles check (
    role not in ('CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN', 'LOGISTICS_MANAGER', 'FINANCE_OFFICER')
    or (zone_id is null and territory_id is null and area_id is null));

alter table public.orders drop constraint orders_settlement_method;
alter table public.orders
  add constraint orders_settlement_method check (settlement_method is null
    or settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY', 'BANK_TRANSFER', 'MONVELO'));

-- ── 2. Finance's clearance ──────────────────────────────────────────────
create table public.trade_payment_clearances (
  order_id           uuid primary key,
  tenant_id          uuid not null references public.tenants (id) on delete restrict,
  transfer_reference text not null check (transfer_reference ~ '^[A-Z0-9][A-Z0-9 /._-]{3,59}$'),
  amount             numeric(15,2) not null check (amount > 0),
  cleared_by         uuid not null references public.profiles (id) on delete restrict,
  cleared_at         timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  unique (tenant_id, order_id),
  -- one bank transfer clears one order
  unique (tenant_id, transfer_reference),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict
);
create index trade_payment_clearances_cleared_by_idx on public.trade_payment_clearances (cleared_by);
alter table public.trade_payment_clearances enable row level security;
create policy trade_payment_clearances_select_staff on public.trade_payment_clearances
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()));
comment on table public.trade_payment_clearances is
  'B8c: Finance''s record that a BANK_TRANSFER trade order''s money arrived (insert-only; one transfer reference per order per tenant). Written only by approve_trade_order_payment.';

-- the order's money is in: Finance cleared it, or a Paystack payment settled (B10) (internal)
create function public.trade_payment_cleared(p_tenant uuid, p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.trade_payment_clearances c where c.tenant_id = p_tenant and c.order_id = p_order)
      or exists (select 1 from public.payments p
                  where p.tenant_id = p_tenant and p.order_id = p_order and p.payment_status = 'SUCCESS'
                    and not public.payment_for_monvelo(p));
$$;
revoke all on function public.trade_payment_cleared(uuid, uuid) from public, anon, authenticated, service_role;

-- ── 3. routing ──────────────────────────────────────────────────────────
-- the Central/Regional warehouse for a territory: its oldest REGIONAL, else the tenant's oldest CENTRAL (internal)
create function public.trade_central_warehouse(p_tenant uuid, p_territory uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(
    (select w.id from public.warehouses w
      where w.tenant_id = p_tenant and w.territory_id = p_territory and w.kind = 'REGIONAL'
      order by w.created_at, w.id limit 1),
    (select w.id from public.warehouses w
      where w.tenant_id = p_tenant and w.kind = 'CENTRAL'
      order by w.created_at, w.id limit 1));
$$;
revoke all on function public.trade_central_warehouse(uuid, uuid) from public, anon, authenticated, service_role;

-- where a trade order is fulfilled (internal). B8c: on-delivery orders only
-- at a depot (null when none serves the territory); BANK_TRANSFER at the
-- Central/Regional warehouse; MONVELO at the territory's REGIONAL (A6).
create or replace function public.trade_fulfilment_warehouse(p_tenant uuid, p_territory uuid, p_settlement text)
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
    return null;
  elsif p_settlement = 'BANK_TRANSFER' then
    return public.trade_central_warehouse(p_tenant, p_territory);
  end if;
  select w.id into v_wh from public.warehouses w
   where w.tenant_id = p_tenant and w.territory_id = p_territory and w.kind = 'REGIONAL'
   order by w.created_at, w.id
   limit 1;
  return v_wh;
end;
$$;

-- (the 20261215120200 body; the settlement list, the routing refusal and a
-- bank transfer's two supply days change)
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
  v_days      integer;
  i           integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'place_trade_order',
    jsonb_build_object('shop_id', p_shop_id, 'lines', p_lines, 'territory_id', p_territory_id,
                       'settlement', p_settlement));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_settlement is null
     or p_settlement not in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY', 'BANK_TRANSFER', 'MONVELO') then
    raise exception 'choose how the shop pays: cash or transfer on delivery, bank transfer first, or Monvelo'
      using errcode = 'P0001';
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

  -- B8c: on delivery only at a depot; a bank transfer at the Central/Regional
  -- warehouse; Monvelo at the territory's regional warehouse
  v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_terr, p_settlement);
  if v_wh is null then
    if p_settlement in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY') then
      raise exception 'no stockist delivers here on delivery terms: the shop pays by bank transfer first, or by Monvelo'
        using errcode = 'P0001';
    end if;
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

  -- A6 §18.1: reserved at placement. A cash order still PENDING at the end of
  -- its Lagos supply day is cancelled by the sweep; B8c: a bank transfer has
  -- until the end of the next day to be cleared (Finance's clearance then
  -- holds it until it is fulfilled)
  v_days := case when p_settlement = 'BANK_TRANSFER' then 2 else 1 end;
  perform public.stock_reserve_order(v_order,
    ((now() at time zone 'Africa/Lagos')::date + v_days)::timestamp at time zone 'Africa/Lagos');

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

-- ── 4. the gate, on the table ───────────────────────────────────────────
create function public.trade_fulfilments_payment_gate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_settlement text;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select o.settlement_method into v_settlement
    from public.orders o where o.tenant_id = new.tenant_id and o.id = new.order_id;
  if v_settlement is distinct from 'BANK_TRANSFER' then
    return new;
  end if;
  if new.status = 'REFUSED' then
    raise exception 'an order paid by bank transfer is not refused at the warehouse; Finance handles its refund'
      using errcode = 'P0001';
  end if;
  if new.status in ('CONFIRMED', 'IN_TRANSIT') and not public.trade_payment_cleared(new.tenant_id, new.order_id) then
    raise exception 'awaiting Finance: the bank transfer for this order has not been cleared' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.trade_fulfilments_payment_gate() from public, anon, authenticated, service_role;
create trigger trade_fulfilments_payment_gate
  before insert or update of status on public.trade_fulfilments
  for each row execute function public.trade_fulfilments_payment_gate();

-- ── 5. who fulfils: on-delivery never at a Central/Regional warehouse ──
create or replace function public.trade_can_fulfil(p_me public.tenant_users, p_order public.orders)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    p_order.channel = 'FIELD_SALES'
    and public.fulfilment_can_dispatch(p_me, p_order)
    and case (select w.kind from public.warehouses w
               where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id)
          when 'STOCKIST' then p_order.settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY')
          else p_order.settlement_method = 'BANK_TRANSFER'
        end, false);
$$;
revoke all on function public.trade_can_fulfil(public.tenant_users, public.orders) from public, anon, authenticated, service_role;

-- the stock sweep also leaves a cleared order alone (the money is in)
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
       -- B8c: Finance cleared its bank transfer
       and not exists (select 1 from public.trade_payment_clearances c
                        where c.tenant_id = o.tenant_id and c.order_id = o.id)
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

-- ── 6. Finance clears a bank transfer ───────────────────────────────────
create function public.approve_trade_order_payment(p_idempotency_key uuid, p_order_id uuid, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users :=
    public.assert_tenant_role(array['FINANCE_OFFICER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_ref   text := upper(regexp_replace(btrim(coalesce(p_reference, '')), '\s+', ' ', 'g'));
  v_order public.orders;
  v_row   public.trade_payment_clearances;
  v_to    uuid;
  v_tref  text;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'approve_trade_order_payment',
    jsonb_build_object('order_id', p_order_id, 'reference', v_ref));
  if v_prior is not null then
    return v_prior;
  end if;
  if v_ref !~ '^[A-Z0-9][A-Z0-9 /._-]{3,59}$' then
    raise exception 'enter the bank''s transfer reference (4 to 60 letters, digits, spaces, / . _ -)'
      using errcode = 'P0001';
  end if;

  select * into v_order from public.orders o
   where o.id = p_order_id and o.tenant_id = v_me.tenant_id
     for update;
  if not found or v_order.channel <> 'FIELD_SALES' or v_order.settlement_method is distinct from 'BANK_TRANSFER' then
    raise exception 'no bank transfer order to clear' using errcode = 'P0001';
  end if;
  -- separation of duties: who sold it never clears its money
  if v_me.profile_id in (v_order.placed_by, v_order.teafair_agent_id, v_order.agent_id) then
    raise exception 'you placed or sold this order, so someone else in Finance clears it' using errcode = '42501';
  end if;
  if exists (select 1 from public.trade_payment_clearances c where c.tenant_id = v_order.tenant_id and c.order_id = v_order.id) then
    raise exception 'this order''s transfer is already cleared' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PENDING' then
    raise exception 'this order is no longer waiting for payment' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trade_payment_clearances c where c.tenant_id = v_order.tenant_id and c.transfer_reference = v_ref) then
    raise exception 'that transfer reference already cleared another order' using errcode = '23505';
  end if;

  insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
  values (v_order.id, v_order.tenant_id, v_ref, v_order.total_amount, v_me.profile_id)
  returning * into v_row;
  -- the paid order keeps its stock until the warehouse fulfils it
  perform public.stock_hold_order(v_order.tenant_id, v_order.id, now() + interval '7 days');

  -- fixed copy and ids only: the tenant's logistics managers and the placer
  v_tref := public.trade_order_reference(v_order.id);
  for v_to in
    select tu.profile_id from public.tenant_users tu
     where tu.tenant_id = v_order.tenant_id and tu.role = 'LOGISTICS_MANAGER' and tu.status = 'ACTIVE'
    union
    select x from unnest(array[v_order.placed_by, v_order.teafair_agent_id]) x where x is not null
  loop
    insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
    values (v_order.tenant_id, v_to, 'TRADE_PAYMENT_CLEARED', 'A bank transfer was cleared',
            'Finance cleared the transfer for this order. The warehouse can confirm it.',
            jsonb_build_object('order_id', v_order.id, 'reference', v_tref));
  end loop;

  perform public.write_audit(v_order.tenant_id, 'approve_trade_order_payment', 'orders', v_order.id::text,
    jsonb_build_object('payment', 'AWAITING_FINANCE'),
    jsonb_build_object('payment', 'CLEARED', 'transfer_reference', v_ref, 'amount', v_order.total_amount),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', v_tref, 'transfer_reference', v_ref,
    'amount', v_order.total_amount, 'cleared_at', v_row.cleared_at));
end;
$$;
revoke all on function public.approve_trade_order_payment(uuid, uuid, text) from public, anon;
grant execute on function public.approve_trade_order_payment(uuid, uuid, text) to authenticated;

-- Finance's list: transfers to clear, and those cleared today. No phone.
create function public.get_trade_payments_to_clear()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users :=
    public.assert_tenant_role(array['FINANCE_OFFICER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  v_today date := (now() at time zone 'Africa/Lagos')::date;
begin
  return jsonb_build_object(
    'to_clear', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select jsonb_build_object(
                 'order_id', o.id,
                 'reference', public.trade_order_reference(o.id),
                 'shop_name', s.shop_name,
                 'territory', t.territory_name,
                 'warehouse', w.name,
                 'total_amount', o.total_amount,
                 'placed_at', o.created_at,
                 'placed_by', pr.full_name,
                 'can_clear', v_me.profile_id not in (coalesce(o.placed_by, o.agent_id), o.teafair_agent_id, o.agent_id),
                 'hold_until', (select min(r2.expires_at) from public.stock_reservations r2
                                 where r2.tenant_id = o.tenant_id and r2.order_id = o.id and r2.status = 'RESERVED'))
                 as row,
               o.created_at as at
          from public.orders o
          join public.retail_shops s on s.id = o.retail_shop_id
          left join public.territories t on t.tenant_id = o.tenant_id and t.id = o.territory_id
          left join public.warehouses w on w.tenant_id = o.tenant_id and w.id = o.fulfilment_warehouse_id
          left join public.profiles pr on pr.id = coalesce(o.placed_by, o.agent_id)
         where o.tenant_id = v_me.tenant_id and o.channel = 'FIELD_SALES'
           and o.settlement_method = 'BANK_TRANSFER' and o.status = 'PENDING'
           and not public.trade_payment_cleared(o.tenant_id, o.id)
         order by o.created_at limit 50) r), '[]'::jsonb),
    'cleared_today', coalesce((
      select jsonb_agg(r.row order by r.at desc) from (
        select jsonb_build_object(
                 'order_id', o.id,
                 'reference', public.trade_order_reference(o.id),
                 'shop_name', s.shop_name,
                 'total_amount', c.amount,
                 'transfer_reference', c.transfer_reference,
                 'cleared_at', c.cleared_at,
                 'cleared_by', pr.full_name) as row,
               c.cleared_at as at
          from public.trade_payment_clearances c
          join public.orders o on o.tenant_id = c.tenant_id and o.id = c.order_id
          join public.retail_shops s on s.id = o.retail_shop_id
          left join public.profiles pr on pr.id = c.cleared_by
         where c.tenant_id = v_me.tenant_id and (c.cleared_at at time zone 'Africa/Lagos')::date = v_today
         order by c.cleared_at desc limit 50) r), '[]'::jsonb));
end;
$$;
revoke all on function public.get_trade_payments_to_clear() from public, anon;
grant execute on function public.get_trade_payments_to_clear() to authenticated;

-- ── 7. the LM's warehouse reads ─────────────────────────────────────────
-- the Central/Regional warehouses the caller runs: every one of the tenant's, for an ACTIVE LM (internal)
create function public.warehouse_desk_ids(p_me public.tenant_users)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select w.id from public.warehouses w
   where w.tenant_id = p_me.tenant_id and w.kind in ('CENTRAL', 'REGIONAL')
     and p_me.role = 'LOGISTICS_MANAGER' and p_me.status = 'ACTIVE';
$$;
revoke all on function public.warehouse_desk_ids(public.tenant_users) from public, anon, authenticated, service_role;

-- one order as the warehouse sees it: the stockist's row plus the payment (internal)
create function public.warehouse_order_row(p_order public.orders, p_ful public.trade_fulfilments)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.stockist_order_row(p_order, p_ful)
         || jsonb_build_object(
              'warehouse', (select w.name from public.warehouses w
                             where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id),
              'payment_cleared', public.trade_payment_cleared(p_order.tenant_id, p_order.id),
              'cleared_at', (select c.cleared_at from public.trade_payment_clearances c
                              where c.tenant_id = p_order.tenant_id and c.order_id = p_order.id),
              'transfer_reference', (select c.transfer_reference from public.trade_payment_clearances c
                                      where c.tenant_id = p_order.tenant_id and c.order_id = p_order.id))
         || case when p_ful.order_id is null and not public.trade_payment_cleared(p_order.tenant_id, p_order.id)
                 then jsonb_build_object('status', 'AWAITING_FINANCE') else '{}'::jsonb end;
$$;
revoke all on function public.warehouse_order_row(public.orders, public.trade_fulfilments) from public, anon, authenticated, service_role;

-- stock per product in a set of warehouses (internal; the stockist's rule)
create function public.warehouse_stock_rows(p_tenant uuid, p_ids uuid[])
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
   where b.tenant_id = p_tenant and b.warehouse_id = any (p_ids)
     and (b.expires_at is null or b.expires_at > now())
   group by b.warehouse_id, b.sku_code, p.product_name, p.size_label, p.carton_units;
$$;
revoke all on function public.warehouse_stock_rows(uuid, uuid[]) from public, anon, authenticated, service_role;

create function public.get_warehouse_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_ids   uuid[];
begin
  v_ids := array(select public.warehouse_desk_ids(v_me));
  return jsonb_build_object(
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'territory', t.territory_name)
                                             order by w.name)
                              from public.warehouses w
                              left join public.territories t on t.tenant_id = w.tenant_id and t.id = w.territory_id
                             where w.id = any (v_ids)), '[]'::jsonb),
    'awaiting_finance', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.warehouse_order_row(o, null::public.trade_fulfilments) as row, o.created_at as at
          from public.orders o
         where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
           and o.channel = 'FIELD_SALES' and o.settlement_method = 'BANK_TRANSFER' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
           and not public.trade_payment_cleared(o.tenant_id, o.id)
         order by o.created_at limit 50) r), '[]'::jsonb),
    'to_confirm', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.warehouse_order_row(o, null::public.trade_fulfilments) as row, o.created_at as at
          from public.orders o
         where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
           and o.channel = 'FIELD_SALES' and o.settlement_method = 'BANK_TRANSFER' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
           and public.trade_payment_cleared(o.tenant_id, o.id)
         order by o.created_at limit 50) r), '[]'::jsonb),
    'to_dispatch', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.warehouse_order_row(o, f) as row, f.confirmed_at as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status = 'CONFIRMED' and f.warehouse_id = any (v_ids)
         order by f.confirmed_at limit 50) r), '[]'::jsonb),
    'in_transit', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.warehouse_order_row(o, f) as row, f.dispatched_at as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT' and f.warehouse_id = any (v_ids)
         order by f.dispatched_at limit 50) r), '[]'::jsonb),
    'closed_today', coalesce((
      select jsonb_agg(r.row order by r.at desc) from (
        select public.warehouse_order_row(o, f) as row, coalesce(f.delivered_at, f.refused_at) as at
          from public.trade_fulfilments f
          join public.orders o on o.id = f.order_id
         where f.tenant_id = v_me.tenant_id and f.status in ('DELIVERED', 'REFUSED') and f.warehouse_id = any (v_ids)
           and (coalesce(f.delivered_at, f.refused_at) at time zone 'Africa/Lagos')::date = v_today
         order by coalesce(f.delivered_at, f.refused_at) desc limit 20) r), '[]'::jsonb),
    -- read-only: Monvelo dispatches through its own flow (A6); orders columns only
    'monvelo', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select jsonb_build_object(
                 'order_id', o.id,
                 'reference', public.trade_order_reference(o.id),
                 'shop_name', s.shop_name,
                 'territory', t.territory_name,
                 'warehouse', w.name,
                 'total_amount', o.total_amount,
                 'placed_at', o.created_at,
                 'status', o.status) as row,
               o.created_at as at
          from public.orders o
          join public.retail_shops s on s.id = o.retail_shop_id
          left join public.territories t on t.tenant_id = o.tenant_id and t.id = o.territory_id
          left join public.warehouses w on w.tenant_id = o.tenant_id and w.id = o.fulfilment_warehouse_id
         where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
           and o.channel = 'FIELD_SALES' and o.settlement_method = 'MONVELO'
           and (o.status in ('PENDING', 'PAID', 'IN_TRANSIT')
                or (o.status = 'DELIVERED' and (o.updated_at at time zone 'Africa/Lagos')::date = v_today))
         order by o.created_at limit 50) r), '[]'::jsonb));
end;
$$;
revoke all on function public.get_warehouse_orders() from public, anon;
grant execute on function public.get_warehouse_orders() to authenticated;

create function public.get_warehouse_stock()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me  public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_ids uuid[];
begin
  v_ids := array(select public.warehouse_desk_ids(v_me));
  return jsonb_build_object(
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name)
                              from public.warehouses w where w.id = any (v_ids)), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'warehouse_id', r.warehouse_id, 'sku_code', r.sku_code, 'product_name', r.product_name,
               'size_label', r.size_label, 'carton_units', r.carton_units, 'on_hand', r.on_hand,
               'reserved', r.reserved, 'available', r.available, 'nearest_expiry', r.nearest_expiry,
               'state', r.state)
             order by case r.state when 'out' then 0 when 'low' then 1 else 2 end, r.product_name, r.sku_code)
        from public.warehouse_stock_rows(v_me.tenant_id, v_ids) r), '[]'::jsonb));
end;
$$;
revoke all on function public.get_warehouse_stock() from public, anon;
grant execute on function public.get_warehouse_stock() to authenticated;

create function public.get_warehouse_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_ids   uuid[];
begin
  v_ids := array(select public.warehouse_desk_ids(v_me));
  return jsonb_build_object(
    'warehouses', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'territory', t.territory_name)
                                             order by w.name)
                              from public.warehouses w
                              left join public.territories t on t.tenant_id = w.tenant_id and t.id = w.territory_id
                             where w.id = any (v_ids)), '[]'::jsonb),
    'awaiting_finance', (select count(*) from public.orders o
                          where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
                            and o.channel = 'FIELD_SALES' and o.settlement_method = 'BANK_TRANSFER'
                            and o.status = 'PENDING'
                            and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
                            and not public.trade_payment_cleared(o.tenant_id, o.id)),
    'to_confirm', (select count(*) from public.orders o
                    where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
                      and o.channel = 'FIELD_SALES' and o.settlement_method = 'BANK_TRANSFER'
                      and o.status = 'PENDING'
                      and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
                      and public.trade_payment_cleared(o.tenant_id, o.id)),
    'to_dispatch', (select count(*) from public.trade_fulfilments f
                     where f.tenant_id = v_me.tenant_id and f.status = 'CONFIRMED' and f.warehouse_id = any (v_ids)),
    'in_transit', (select count(*) from public.trade_fulfilments f
                    where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT' and f.warehouse_id = any (v_ids)),
    'in_transit_value', (select coalesce(sum(o.total_amount), 0) from public.trade_fulfilments f
                          join public.orders o on o.id = f.order_id
                         where f.tenant_id = v_me.tenant_id and f.status = 'IN_TRANSIT' and f.warehouse_id = any (v_ids)),
    'dispatched_today', (select count(*) from public.trade_fulfilments f
                          where f.tenant_id = v_me.tenant_id and f.warehouse_id = any (v_ids)
                            and f.dispatched_at is not null
                            and (f.dispatched_at at time zone 'Africa/Lagos')::date = v_today),
    'delivered_today', (select count(*) from public.trade_fulfilments f
                         where f.tenant_id = v_me.tenant_id and f.status = 'DELIVERED' and f.warehouse_id = any (v_ids)
                           and (f.delivered_at at time zone 'Africa/Lagos')::date = v_today),
    'open_monvelo', (select count(*) from public.orders o
                      where o.tenant_id = v_me.tenant_id and o.fulfilment_warehouse_id = any (v_ids)
                        and o.channel = 'FIELD_SALES' and o.settlement_method = 'MONVELO'
                        and o.status in ('PENDING', 'PAID', 'IN_TRANSIT')),
    'stock', (select jsonb_build_object('products', count(*),
                                        'low', count(*) filter (where r.state = 'low'),
                                        'out', count(*) filter (where r.state = 'out'))
                from public.warehouse_stock_rows(v_me.tenant_id, v_ids) r));
end;
$$;
revoke all on function public.get_warehouse_today() from public, anon;
grant execute on function public.get_warehouse_today() to authenticated;

-- ── 8. the delivery contact: the depot's STOCKIST, or the LM for a Central/Regional order ──
create or replace function public.trade_contact_role(p_me public.tenant_users, p_order public.orders)
returns text
language sql
stable
set search_path = public, pg_temp
as $$
  select case
           when not coalesce(p_me.status = 'ACTIVE' and p_me.tenant_id = p_order.tenant_id, false) then null
           when p_me.role = 'STOCKIST'
                and exists (select 1 from public.warehouses w
                             where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
                               and w.kind = 'STOCKIST' and w.manager_id = p_me.profile_id)
             then 'STOCKIST'
           when p_me.role = 'LOGISTICS_MANAGER'
                and p_order.settlement_method = 'BANK_TRANSFER'
                and exists (select 1 from public.warehouses w
                             where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
                               and w.kind in ('CENTRAL', 'REGIONAL'))
             then 'LOGISTICS_MANAGER'
         end;
$$;
revoke all on function public.trade_contact_role(public.tenant_users, public.orders) from public, anon, authenticated, service_role;

-- ── 9. invitations: FINANCE_OFFICER (CSM) and STOCKIST (ZSM) ────────────
create or replace function public.invite_tenant_user(p_idempotency_key uuid, p_contact text, p_role tenant_role_enum, p_territory_id uuid, p_reports_to_id uuid, p_area_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_me      public.tenant_users := public.assert_tenant_role(array['ZSM', 'CLIENT_SERVICE_MANAGER']::public.tenant_role_enum[]);
  v_prior   jsonb;
  v_profile uuid;
  v_member  public.tenant_users;
  v_zone    uuid;
  v_area    uuid;
  v_reports uuid := p_reports_to_id;
begin
  if v_me.role = 'CLIENT_SERVICE_MANAGER' then
    if p_role not in ('LOGISTICS_MANAGER', 'TENANT_ADMIN', 'FINANCE_OFFICER') then
      raise exception 'a client service manager invites tenant admins, logistics managers and finance officers only'
        using errcode = '42501';
    end if;
    if p_territory_id is not null or p_area_id is not null then
      raise exception 'tenant-wide roles have no territory or area' using errcode = 'P0001';
    end if;
    if p_role = 'LOGISTICS_MANAGER' then
      if p_reports_to_id is not null and p_reports_to_id <> v_me.id then
        raise exception 'a logistics manager reports to the inviting client service manager'
          using errcode = 'P0001';
      end if;
      v_reports := v_me.id;
    else
      v_reports := null;
    end if;
  else
    if p_role = 'CLIENT_SERVICE_MANAGER' then
      raise exception 'only a platform administrator appoints a client service manager' using errcode = '42501';
    end if;
    if p_role in ('TENANT_ADMIN', 'LOGISTICS_MANAGER', 'FINANCE_OFFICER') then
      raise exception 'the client service manager invites tenant admins, logistics managers and finance officers'
        using errcode = '42501';
    end if;
    if p_role = 'ZSM' then
      raise exception 'only a platform administrator appoints a ZSM' using errcode = '42501';
    end if;
    if p_territory_id is not null and not exists (
      select 1 from public.territories t
      where t.id = p_territory_id and t.tenant_id = v_me.tenant_id
        and t.zone_id in (select public.zsm_reach_zone_ids(v_me.tenant_id, v_me.profile_id))
    ) then
      raise exception 'a ZSM invites into territories of their own zone only' using errcode = '42501';
    end if;
    if p_role = 'ASA' and p_territory_id is null then
      raise exception 'ASA requires a territory' using errcode = 'P0001';
    end if;
    if p_role = 'ASA' and p_area_id is not null and not exists (
      select 1 from public.areas a
      where a.id = p_area_id and a.tenant_id = v_me.tenant_id and a.territory_id = p_territory_id
    ) then
      raise exception 'the area is not inside the territory' using errcode = '42501';
    end if;
    -- B8c: a STOCKIST runs a depot in one territory of the ZSM's zone
    if p_role = 'STOCKIST' then
      if p_territory_id is null then
        raise exception 'a stockist needs the territory of their depot' using errcode = 'P0001';
      end if;
      if p_area_id is not null then
        raise exception 'a stockist has a territory, not an area' using errcode = 'P0001';
      end if;
      v_reports := null;
    end if;
  end if;

  v_prior := public.idempotency_begin(p_idempotency_key, 'invite_tenant_user',
    public.auth_contact_request(p_contact) || jsonb_build_object('role', p_role,
                       'territory_id', p_territory_id, 'reports_to_id', v_reports,
                       'area_id', p_area_id));
  if v_prior is not null then
    return v_prior;
  end if;

  v_profile := public.resolve_verified_account(p_contact);
  if p_role in ('TM', 'ASM', 'DSM', 'DSA', 'POS_AGENT', 'ASA') and p_territory_id is null then
    raise exception '% requires a territory', p_role using errcode = 'P0001';
  end if;
  if p_role in ('ASM', 'DSM', 'DSA', 'ZSA', 'ASA') and v_reports is null then
    raise exception '% must report to someone', p_role using errcode = 'P0001';
  end if;
  if v_reports is not null and not exists (
    select 1 from public.tenant_users tu
    where tu.id = v_reports and tu.tenant_id = v_me.tenant_id and tu.status = 'ACTIVE'
  ) then
    raise exception 'reports_to must be an active member of this tenant' using errcode = 'P0001';
  end if;

  if p_role = 'ZSA' then
    if p_territory_id is not null then
      select t.zone_id into v_zone from public.territories t
       where t.id = p_territory_id and t.tenant_id = v_me.tenant_id;
    else
      select case when count(*) = 1 then (array_agg(z.zone_id))[1] end into v_zone
        from public.zsm_zone_ids(v_me.tenant_id, v_me.profile_id) as z(zone_id);
      if v_zone is null then
        raise exception 'a ZSM covering several zones names a territory of the ZSA''s zone' using errcode = 'P0001';
      end if;
    end if;
    if not exists (
      select 1 from public.tenant_users tu
      where tu.id = v_reports and tu.tenant_id = v_me.tenant_id
        and tu.role = 'ZSM'
        and v_zone in (select public.zsm_reach_zone_ids(tu.tenant_id, tu.profile_id))
    ) then
      raise exception 'a ZSA reports to a ZSM of the zone' using errcode = 'P0001';
    end if;
  elsif p_role = 'ASA' then
    if p_area_id is null then
      raise exception 'ASA requires an area' using errcode = 'P0001';
    end if;
    v_area := p_area_id;
    if not exists (
      select 1 from public.tenant_users tu
      where tu.id = v_reports and tu.tenant_id = v_me.tenant_id
        and tu.role in ('ASM', 'TM') and tu.territory_id = p_territory_id
    ) then
      raise exception 'an ASA reports to an ASM or TM of the territory' using errcode = 'P0001';
    end if;
  end if;

  insert into public.tenant_users (tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status)
  values (v_me.tenant_id, v_profile, p_role, v_zone, p_territory_id, v_area, v_reports, 'INVITED')
  returning * into v_member;

  insert into public.notifications (tenant_id, user_id, kind, title, payload)
  values (v_me.tenant_id, v_profile, 'TENANT_INVITE', 'You have been invited to join a team',
          jsonb_build_object('tenant_user_id', v_member.id, 'role', p_role));

  perform public.write_audit(v_me.tenant_id, 'invite_tenant_user', 'tenant_users', v_member.id::text,
                             null, to_jsonb(v_member) - 'pin_hash', p_idempotency_key);

  return public.idempotency_complete(p_idempotency_key,
    jsonb_build_object('tenant_user_id', v_member.id, 'status', v_member.status));
end;
$function$;

-- ── 10. the catalogue shows the stock the order will use ────────────────
create or replace function public.get_trade_catalogue(p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_me    public.tenant_users := public.assert_tenant_role(
    array['ZSA', 'ASA', 'TM', 'RETAIL_SHOP_OWNER', 'POS_AGENT']::public.tenant_role_enum[]);
  v_terr  uuid;
  v_wh    uuid;
  v_kind  text;
  v_items jsonb;
begin
  if v_me.role in ('ASA', 'TM') then
    v_terr := v_me.territory_id;
  elsif v_me.role = 'ZSA' then
    if p_shop_id is not null then
      select c.territory_id into v_terr
        from public.tenant_shop_coverage c
        join public.territories t on t.tenant_id = c.tenant_id and t.id = c.territory_id
       where c.tenant_id = v_me.tenant_id and c.retail_shop_id = p_shop_id and t.zone_id = v_me.zone_id;
      if v_terr is null then
        raise exception 'that shop is outside your zone' using errcode = '42501';
      end if;
    end if;
  else
    -- a shop owner: the territory of a shop they own, covered in this tenant
    select c.territory_id into v_terr
      from public.retail_shops s
      join public.tenant_shop_coverage c on c.retail_shop_id = s.id and c.tenant_id = v_me.tenant_id
     where s.owner_id = v_me.profile_id
     order by c.assigned_at, s.id
     limit 1;
  end if;

  -- B8c: the depot when a stockist delivers here on delivery terms, else the
  -- Central/Regional warehouse a bank transfer goes to
  if v_terr is not null then
    v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_terr, 'CASH_ON_DELIVERY');
    if v_wh is not null then
      v_kind := 'DEPOT';
    else
      v_wh := public.trade_central_warehouse(v_me.tenant_id, v_terr);
      v_kind := case when v_wh is not null then 'WAREHOUSE' end;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'sku_code', p.sku_code,
           'product_name', p.product_name,
           'brand', p.brand,
           'category', p.category,
           'size_label', p.size_label,
           'image_key', p.image_key,
           'nafdac_number', p.nafdac_number,
           'unit_price', p.wholesale_price,
           'carton_units', p.carton_units,
           'pack_units', coalesce(p.break_bulk_units, p.carton_units, 1),
           'carton_price', p.carton_wholesale_price,
           'stock', jsonb_build_object(
             'status', case when v_wh is null then 'unknown'
                            when st.available <= 0 then 'out'
                            when st.available < coalesce(p.carton_units, 12) then 'low'
                            else 'in_stock' end,
             'available', case when v_wh is null then null else greatest(st.available, 0) end))
         order by lower(p.brand), lower(p.product_name), p.sku_code), '[]'::jsonb)
    into v_items
    from public.central_products p
    left join lateral (
      select coalesce(sum(b.quantity - b.quantity_reserved), 0) as available
        from public.inventory_batches b
       where b.tenant_id = p.tenant_id and b.warehouse_id = v_wh and b.sku_code = p.sku_code
    ) st on true
   where p.tenant_id = v_me.tenant_id and p.is_active;

  return jsonb_build_object(
    'can_order', v_me.role in ('ZSA', 'ASA') or (v_me.role = 'RETAIL_SHOP_OWNER' and v_terr is not null),
    'stock_known', v_wh is not null,
    'territory', (select t.territory_name from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_terr),
    'fulfilment', v_kind,
    'settlements', case v_kind
                     when 'DEPOT' then '["CASH_ON_DELIVERY","TRANSFER_ON_DELIVERY","MONVELO"]'::jsonb
                     when 'WAREHOUSE' then '["BANK_TRANSFER","MONVELO"]'::jsonb
                     else '["MONVELO"]'::jsonb
                   end,
    'items', v_items);
end;
$function$;
