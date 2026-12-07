-- Slice B7 (2026-12-06): the trade catalogue and field checkout.
--
-- User rulings 2026-12-06: ordering is for field reps (ZSA, ASA) only; a shop
-- owner (RETAIL_SHOP_OWNER, or a POS_AGENT owning a shop) reads the catalogue
-- without ordering, as in B4d. The trade still buys whole packs: PureRigin
-- keeps its quarter carton (2026-10-24: 200ml packs of 3 in cartons of 12,
-- 100ml packs of 6 in cartons of 24), so the app sells Pack or Carton. Monvelo
-- at checkout is the ZSA/ASA's: the order first, then a financing request that
-- names the order by the key of its queued write.
--
--   1. central_products: size_label and image_key (a key the app maps to a
--      bundled picture; never a URL).
--   2. orders.settlement_method: cash or transfer on delivery, or Monvelo;
--      place_trade_order takes it (p_settlement, default cash on delivery).
--   3. get_trade_catalogue(p_shop_id): the active products with the trade
--      price, the pack sizes and stock at the territory's regional warehouse
--      (the one place_trade_order fulfils from), and whether the caller may
--      order. Stock is a status and a count, never a batch or a cost.
--   4. get_field_order_shops(): the shops the ZSA/ASA may order for, by name
--      and address through the tenant's own coverage; never a phone or owner.
--   5. get_monvelo_checkout(p_shop_id): whether a Monvelo request would pass
--      its gates today, and each brand's limit, exposure and remaining room.
--      Read only: it never opens a limit row (monvelo_shop_limit_for does).
--   6. request_monvelo_financing_for_order(p_idempotency_key, p_order_key):
--      the dependent queue entry. It finds the order through the caller's own
--      completed place_trade_order with that key, then requests as usual.
--
-- RTM functions (2-4) read no monvelo_* table (A6 §15, pgTAP 045); Monvelo
-- functions (5-6) may read RTM tables, as request_monvelo_financing does.

-- ── 1. product display ───────────────────────────────────────────────────
alter table public.central_products
  add column size_label text
    constraint central_products_size_label check (size_label is null or (size_label = btrim(size_label) and length(size_label) between 1 and 16)),
  add column image_key text
    constraint central_products_image_key check (image_key is null or image_key ~ '^[a-z0-9][a-z0-9-]{0,62}$');

-- PureRigin's pictures and sizes (the rows of 20261024120000). The keys name
-- pictures bundled in the app (assets/products/<key>.webp); the app shows the
-- 200ml carton's own photograph when Carton is chosen.
update public.central_products p
   set size_label = case p.sku_code when 'PURERIGIN-COCONUT-OIL-200ML' then '200ml' else '100ml' end,
       image_key  = case p.sku_code when 'PURERIGIN-COCONUT-OIL-200ML' then 'purerigin-coconut-oil-200ml'
                                    else 'purerigin-coconut-oil-100ml' end
  from public.tenants t
 where t.id = p.tenant_id and t.code = 'TEAFAIR'
   and p.sku_code in ('PURERIGIN-COCONUT-OIL-200ML', 'PURERIGIN-COCONUT-OIL-100ML');

-- ── 2. how the shop settles a trade order ────────────────────────────────
alter table public.orders
  add column settlement_method text
    constraint orders_settlement_method check (settlement_method is null
      or settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY', 'MONVELO'));

drop function public.place_trade_order(uuid, uuid, jsonb, uuid);

create function public.place_trade_order(
  p_idempotency_key uuid,
  p_shop_id         uuid,
  p_lines           jsonb,
  p_territory_id    uuid default null,
  p_settlement      text default 'CASH_ON_DELIVERY'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me        public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'TM']::public.tenant_role_enum[]);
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

  -- territory: ASA and TM sell in their own; a ZSA names one in the zone
  if v_me.role = 'ZSA' then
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

  select w.id into v_wh from public.warehouses w
   where w.tenant_id = v_me.tenant_id and w.territory_id = v_terr and w.kind = 'REGIONAL'
   order by w.created_at, w.id
   limit 1;
  if v_wh is null then
    raise exception 'the territory has no regional warehouse' using errcode = 'P0001';
  end if;

  insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id,
                             total_amount, status, territory_id, fulfilment_warehouse_id, settlement_method)
  values (v_me.tenant_id, 'FIELD_SALES', p_shop_id, v_me.profile_id, v_me.profile_id,
          v_total, 'PENDING', v_terr, v_wh, p_settlement)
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
revoke all on function public.place_trade_order(uuid, uuid, jsonb, uuid, text) from public, anon;
grant execute on function public.place_trade_order(uuid, uuid, jsonb, uuid, text) to authenticated;

-- ── 3. the catalogue ─────────────────────────────────────────────────────
create function public.get_trade_catalogue(p_shop_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(
    array['ZSA', 'ASA', 'TM', 'RETAIL_SHOP_OWNER', 'POS_AGENT']::public.tenant_role_enum[]);
  v_terr  uuid;
  v_wh    uuid;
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

  if v_terr is not null then
    select w.id into v_wh from public.warehouses w
     where w.tenant_id = v_me.tenant_id and w.territory_id = v_terr and w.kind = 'REGIONAL'
     order by w.created_at, w.id
     limit 1;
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
    'can_order', v_me.role in ('ZSA', 'ASA'),
    'stock_known', v_wh is not null,
    'territory', (select t.territory_name from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_terr),
    'items', v_items);
end;
$$;
revoke all on function public.get_trade_catalogue(uuid) from public, anon;
grant execute on function public.get_trade_catalogue(uuid) to authenticated;

-- ── 4. the shops a field rep orders for ──────────────────────────────────
create function public.get_field_order_shops()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(array['ZSA', 'ASA']::public.tenant_role_enum[]);
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', s.id,
             'name', s.shop_name,
             'address', s.address_text,
             'territory_id', t.id,
             'territory', t.territory_name)
           order by lower(s.shop_name), s.id)
      from (select c.retail_shop_id, c.territory_id
              from public.tenant_shop_coverage c
              join public.territories t on t.tenant_id = c.tenant_id and t.id = c.territory_id
             where c.tenant_id = v_me.tenant_id
               and case when v_me.role = 'ASA' then c.territory_id = v_me.territory_id
                        else t.zone_id = v_me.zone_id end
             order by c.retail_shop_id
             limit 300) c
      join public.retail_shops s on s.id = c.retail_shop_id
      join public.territories t on t.tenant_id = v_me.tenant_id and t.id = c.territory_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.get_field_order_shops() from public, anon;
grant execute on function public.get_field_order_shops() to authenticated;

-- ── 5. Monvelo at checkout: would a request pass today, and the room left ──
-- Mirrors request_monvelo_financing's gates in its order (as of A6 §23): the
-- tenant's switch, the raiser's PAR30, the enrolment, the beat, the state, the
-- owner's verified email, the cutoff and the next supply day, the platform
-- freeze; then per brand the terms and the cure. Over the limit is not a
-- refusal (the TM approves), so a brand reports its room, never a block for it.
create function public.get_monvelo_checkout(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me       public.tenant_users := public.assert_tenant_role(array['ZSA', 'ASA']::public.tenant_role_enum[]);
  v_settings public.monvelo_tenant_settings;
  v_enrol    public.monvelo_shop_enrolments;
  v_area     public.areas;
  v_today    date := public.monvelo_today();
  v_supply   date := public.monvelo_request_supply_date();
  v_cutoff   timestamptz := public.monvelo_order_cutoff_at(public.monvelo_request_supply_date());
  v_overdue  numeric(15,2);
  v_book     numeric(15,2);
  v_cleared  timestamptz;
  v_resume   date;
  v_reason   text;
  v_brands   jsonb := '[]'::jsonb;
  v_brand    record;
  v_terms    public.monvelo_brand_terms;
  v_limit    numeric(15,2);
  v_exposure numeric(15,2);
  v_blocked  text;
begin
  -- a shop the tenant covers; anything else is not found (never a registry probe)
  if not exists (select 1 from public.tenant_shop_coverage c
                  where c.tenant_id = v_me.tenant_id and c.retail_shop_id = p_shop_id) then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;

  select * into v_settings from public.monvelo_tenant_settings where tenant_id = v_me.tenant_id;
  select * into v_enrol from public.monvelo_shop_enrolments e
   where e.tenant_id = v_me.tenant_id and e.shop_id = p_shop_id;
  if found then
    select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = v_enrol.area_id;
  end if;

  select coalesce(sum(coalesce(f.outstanding, f.principal))
                    filter (where f.status = 'DEFAULTED_WITH_LATE_CHARGE' and f.due_at <= now() - interval '30 days'), 0),
         coalesce(sum(coalesce(f.outstanding, f.principal)), 0)
    into v_overdue, v_book
    from public.monvelo_financings f
   where f.raised_by = v_me.profile_id and f.status in ('DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE');

  -- the request's own gates, in its order (request_monvelo_financing)
  v_reason := case
    when v_settings.tenant_id is null or not v_settings.enabled then 'Monvelo is not switched on for this tenant'
    when v_book > 0 and v_overdue * 10 > v_book then
      'more than 10% of the Monvelo credit you raised is over 30 days overdue'
    when v_enrol.shop_id is null or v_enrol.status <> 'ACTIVE' then 'the shop is not enrolled in Monvelo'
    when not (case v_me.role
                when 'ASA' then v_me.area_id is not distinct from v_area.id
                else exists (select 1 from public.territories t
                              where t.tenant_id = v_me.tenant_id and t.id = v_area.territory_id
                                and t.zone_id = v_me.zone_id) end) then 'the shop is not on your beat'
    when not public.tenant_state_app_operational(v_me.tenant_id,
               public.territory_state_code(v_me.tenant_id, v_area.territory_id)) then
      'Teafair is not operating in this state yet'
    when public.monvelo_owner_code_email((select s.owner_id from public.retail_shops s where s.id = p_shop_id)) is null then
      'the shop owner has no verified email'
    when now() >= v_cutoff then 'today''s Monvelo order cutoff has passed'
    when not exists (select 1 from public.monvelo_supply_days d
                      where d.tenant_id = v_me.tenant_id and d.area_id = v_area.id
                        and d.day_of_week = extract(isodow from v_supply)::int and d.active) then
      'the next supply date is not a supply day for this area'
    when exists (select 1 from public.monvelo_financings f
                  where f.shop_id = p_shop_id and f.status = 'DEFAULTED_WITH_LATE_CHARGE') then
      'the shop has an overdue Monvelo financing; no new credit until it is cleared'
    else null
  end;

  if v_reason is null then
    select max(coalesce(f.closed_at, f.updated_at)) into v_cleared
      from public.monvelo_financings f
     where f.shop_id = p_shop_id and f.status = 'REPAID_LATE';

    for v_brand in
      select min(p.brand) as brand, lower(btrim(p.brand)) as brand_key
        from public.central_products p
       where p.tenant_id = v_me.tenant_id and p.is_active
       group by lower(btrim(p.brand))
       order by lower(btrim(p.brand))
    loop
      v_terms := public.monvelo_terms_at(v_me.tenant_id, v_brand.brand, v_today);
      v_blocked := null;
      if v_terms.id is null then
        v_blocked := 'no approved Monvelo terms';
      elsif v_cleared is not null then
        v_resume := (v_cleared at time zone 'Africa/Lagos')::date + v_settings.default_cure_days;
        if v_today < v_resume then
          v_blocked := 'credit resumes on ' || to_char(v_resume, 'YYYY-MM-DD');
        end if;
      end if;
      -- the limit the request would use; an unopened one starts at the opening
      -- limit (a cure restart is applied by the request itself)
      v_limit := null;
      select l.limit_amount into v_limit from public.monvelo_shop_limits l
       where l.tenant_id = v_me.tenant_id and l.shop_id = p_shop_id and l.brand_key = v_brand.brand_key;
      v_limit := coalesce(v_limit, v_settings.opening_limit);
      v_exposure := public.monvelo_brand_exposure(v_me.tenant_id, p_shop_id, v_brand.brand_key, null);
      v_brands := v_brands || jsonb_build_object(
        'brand', v_brand.brand,
        'blocked', v_blocked,
        'limit', v_limit,
        'exposure', v_exposure,
        'remaining', greatest(v_limit - v_exposure, 0));
    end loop;
  end if;

  return jsonb_build_object(
    'available', v_reason is null,
    'reason', v_reason,
    'supply_date', v_supply,
    'cutoff_at', v_cutoff,
    'brands', v_brands);
end;
$$;
revoke all on function public.get_monvelo_checkout(uuid) from public, anon;
grant execute on function public.get_monvelo_checkout(uuid) to authenticated;

-- ── 6. the dependent request: the order named by its queued write's key ──
create function public.request_monvelo_financing_for_order(p_idempotency_key uuid, p_order_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'TM']::public.tenant_role_enum[]);
  v_order uuid;
begin
  -- only the caller's own completed placement in this tenant names an order
  select (l.response ->> 'order_id')::uuid into v_order
    from public.idempotency_logs l
   where l.key = p_order_key and l.operation = 'place_trade_order' and l.status = 'COMPLETED'
     and l.actor_id = (select auth.uid()) and l.tenant_id = v_me.tenant_id;
  if v_order is null then
    raise exception 'the order this Monvelo request waits for has not been placed' using errcode = 'P0001';
  end if;
  -- request_monvelo_financing keeps this key's idempotency
  return public.request_monvelo_financing(p_idempotency_key, v_order);
end;
$$;
revoke all on function public.request_monvelo_financing_for_order(uuid, uuid) from public, anon;
grant execute on function public.request_monvelo_financing_for_order(uuid, uuid) to authenticated;
