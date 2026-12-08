-- Owner ordering and Monvelo onboarding on demand (user rulings 2026-12-08,
-- after the Redmi pass of B6). They reverse two B7 rulings of 2026-12-06:
--
--   1. A shop owner (RETAIL_SHOP_OWNER) places their own trade order, for a
--      shop they own, in its coverage territory. The order's accountable agent
--      (agent_id, teafair_agent_id) is the ASA of the shop's Monvelo area, else
--      the territory's ACTIVE TM; with neither it is refused. orders.placed_by
--      records who actually placed it (every new trade order).
--   2. Monvelo is open to every shop: onboarding happens at checkout instead of
--      blocking it. Consent stays (NDPA, MV-SHARE-2026-10): the owner ticks it
--      in the app (consent_monvelo_for_my_shop), or a ZSA/ASA spends the
--      owner's emailed code inline (monvelo-shop-consent, unchanged). A shop
--      with no owner account cannot use Monvelo. get_monvelo_checkout reports
--      what onboarding needs (and the areas to choose from) instead of "the
--      shop is not enrolled". Tenant opt-in and brand room still apply.
--   3. An owner's own Monvelo request is raised by the owner (raised_by): their
--      own PAR30 bars them; the TM approves above the limit. The funding
--      payment's teafair_agent_id is the order's accountable agent, never the
--      owner (start_monvelo_funding).
--
-- Domain boundary (A6 §15): place_trade_order now calls one Monvelo helper,
-- monvelo_shop_area_asa, to find the accountable ASA; pgTAP 094 names it as
-- the one exception. No RTM function reads a monvelo_ table directly.

-- ── 1. who placed a trade order ──────────────────────────────────────────
alter table public.orders add column placed_by uuid references public.profiles(id) on delete restrict;
create index orders_placed_by_idx on public.orders (placed_by) where placed_by is not null;
comment on column public.orders.placed_by is
  'Who placed the trade order (a field agent, or the shop owner). The accountable agent stays teafair_agent_id.';

-- ── 2. the ASA of a shop's Monvelo area (internal) ──────────────────────
create function public.monvelo_shop_area_asa(p_tenant uuid, p_shop uuid)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.profile_id
    from public.monvelo_shop_enrolments e
    join public.tenant_users tu on tu.tenant_id = e.tenant_id and tu.area_id = e.area_id
   where e.tenant_id = p_tenant and e.shop_id = p_shop and e.status in ('ACTIVE', 'SUSPENDED')
     and tu.role = 'ASA' and tu.status = 'ACTIVE'
   order by tu.created_at, tu.id
   limit 1;
$$;
revoke all on function public.monvelo_shop_area_asa(uuid, uuid) from public, anon, authenticated, service_role;

-- ── 3. place_trade_order: the owner's branch, and placed_by ─────────────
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

  select w.id into v_wh from public.warehouses w
   where w.tenant_id = v_me.tenant_id and w.territory_id = v_terr and w.kind = 'REGIONAL'
   order by w.created_at, w.id
   limit 1;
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

-- ── 4. the catalogue: an owner with a covered shop may order ────────────
create or replace function public.get_trade_catalogue(p_shop_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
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
    'can_order', v_me.role in ('ZSA', 'ASA') or (v_me.role = 'RETAIL_SHOP_OWNER' and v_terr is not null),
    'stock_known', v_wh is not null,
    'territory', (select t.territory_name from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_terr),
    'items', v_items);
end;
$$;

-- ── 5. the shops an order can be for: the owner's own ───────────────────
create or replace function public.get_field_order_shops()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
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
              join public.retail_shops rs on rs.id = c.retail_shop_id
             where c.tenant_id = v_me.tenant_id
               and case v_me.role
                     when 'ASA' then c.territory_id = v_me.territory_id
                     when 'ZSA' then t.zone_id = v_me.zone_id
                     else rs.owner_id = v_me.profile_id end
             order by c.retail_shop_id
             limit 300) c
      join public.retail_shops s on s.id = c.retail_shop_id
      join public.territories t on t.tenant_id = v_me.tenant_id and t.id = c.territory_id
  ), '[]'::jsonb);
end;
$$;

-- ── 6. Monvelo at checkout: onboarding on demand ────────────────────────
-- As before, it mirrors request_monvelo_financing's gates; a shop that has
-- not consented is no longer a refusal: the reply's onboarding says how to
-- consent (OWNER_CONSENT: the owner ticks it; OWNER_CODE: a ZSA/ASA spends the
-- owner's emailed code) and in which area. With several candidate areas the
-- caller passes the chosen one as p_area_id.
drop function public.get_monvelo_checkout(uuid);

create function public.get_monvelo_checkout(p_shop_id uuid, p_area_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  c_version  constant text := 'MV-SHARE-2026-10';
  v_me       public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_settings public.monvelo_tenant_settings;
  v_enrol    public.monvelo_shop_enrolments;
  v_area     public.areas;
  v_terr     uuid;
  v_owner    uuid;
  v_onboard  jsonb;
  v_areas    jsonb;
  v_count    integer := 0;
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
  -- a shop the tenant covers (an owner: one they own); anything else is not found
  select c.territory_id, s.owner_id into v_terr, v_owner
    from public.tenant_shop_coverage c
    join public.retail_shops s on s.id = c.retail_shop_id
   where c.tenant_id = v_me.tenant_id and c.retail_shop_id = p_shop_id
   order by c.assigned_at, c.territory_id
   limit 1;
  if v_terr is null or (v_me.role = 'RETAIL_SHOP_OWNER' and v_owner is distinct from v_me.profile_id) then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;

  select * into v_settings from public.monvelo_tenant_settings where tenant_id = v_me.tenant_id;
  select * into v_enrol from public.monvelo_shop_enrolments e
   where e.tenant_id = v_me.tenant_id and e.shop_id = p_shop_id;

  if v_enrol.shop_id is not null and v_enrol.status in ('ACTIVE', 'SUSPENDED') then
    select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = v_enrol.area_id;
  else
    -- onboarding: the areas of the shop's territory the caller may enrol it in
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.area_name) order by lower(a.area_name), a.id), '[]'::jsonb),
           count(*)::int
      into v_areas, v_count
      from public.areas a
      join public.territories t on t.tenant_id = a.tenant_id and t.id = a.territory_id
     where a.tenant_id = v_me.tenant_id and a.territory_id = v_terr
       and case v_me.role
             when 'ASA' then a.id = v_me.area_id
             when 'ZSA' then t.zone_id = v_me.zone_id
             else true end;
    if p_area_id is not null and exists (select 1 from jsonb_array_elements(v_areas) x where (x ->> 'id')::uuid = p_area_id) then
      select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = p_area_id;
    elsif v_count = 1 then
      select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = (v_areas -> 0 ->> 'id')::uuid;
    end if;
    v_onboard := jsonb_build_object(
      'mode', case when v_me.role = 'RETAIL_SHOP_OWNER' then 'OWNER_CONSENT' else 'OWNER_CODE' end,
      'consent_version', c_version,
      'area_id', v_area.id,
      'areas', v_areas);
  end if;

  select coalesce(sum(coalesce(f.outstanding, f.principal))
                    filter (where f.status = 'DEFAULTED_WITH_LATE_CHARGE' and f.due_at <= now() - interval '30 days'), 0),
         coalesce(sum(coalesce(f.outstanding, f.principal)), 0)
    into v_overdue, v_book
    from public.monvelo_financings f
   where f.raised_by = v_me.profile_id and f.status in ('DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE');

  v_reason := case
    when v_settings.tenant_id is null or not v_settings.enabled then 'Monvelo is not switched on for this tenant'
    when v_book > 0 and v_overdue * 10 > v_book then
      'more than 10% of the Monvelo credit you raised is over 30 days overdue'
    when v_enrol.status = 'SUSPENDED' then 'the shop''s Monvelo enrolment is suspended'
    when v_owner is null then 'the shop has no owner account, so it cannot use Monvelo'
    when v_onboard is not null and v_count = 0 then
      case v_me.role when 'ASA' then 'the shop is not in your area'
                     when 'ZSA' then 'the shop is not on your beat'
                     else 'Monvelo has no area in your shop''s territory yet' end
    when v_area.id is null then 'choose the shop''s Monvelo area'
    when v_me.role <> 'RETAIL_SHOP_OWNER' and not (case v_me.role
                when 'ASA' then v_me.area_id is not distinct from v_area.id
                else exists (select 1 from public.territories t
                              where t.tenant_id = v_me.tenant_id and t.id = v_area.territory_id
                                and t.zone_id = v_me.zone_id) end) then 'the shop is not on your beat'
    when v_me.role = 'RETAIL_SHOP_OWNER' and v_area.territory_id is distinct from v_terr then
      'your shop''s Monvelo area is in another territory'
    when not public.tenant_state_app_operational(v_me.tenant_id,
               public.territory_state_code(v_me.tenant_id, v_area.territory_id)) then
      'Teafair is not operating in this state yet'
    when public.monvelo_owner_code_email(v_owner) is null then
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
    'onboarding', v_onboard,
    'brands', v_brands);
end;
$$;
revoke all on function public.get_monvelo_checkout(uuid, uuid) from public, anon;
grant execute on function public.get_monvelo_checkout(uuid, uuid) to authenticated;

-- ── 7. the owner's own consent, in the app ──────────────────────────────
-- The owner is signed in and is the data subject, so ticking the
-- MV-SHARE-2026-10 text is their consent; no code is drawn. The challenge row
-- is written consumed (code_hash IN-APP-OWNER-CONSENT, which no code matches)
-- because every enrolment cites one.
create function public.consent_monvelo_for_my_shop(
  p_idempotency_key uuid,
  p_shop_id         uuid,
  p_area_id         uuid,
  p_consent_version text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c_version constant text := 'MV-SHARE-2026-10';
  v_me      public.tenant_users := public.assert_tenant_role(array['RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_prior   jsonb;
  v_terr    uuid;
  v_before  public.monvelo_shop_enrolments;
  v_after   public.monvelo_shop_enrolments;
  v_ch      uuid;
  v_code    text;
begin
  if not exists (select 1 from public.monvelo_tenant_settings st where st.tenant_id = v_me.tenant_id and st.enabled) then
    raise exception 'Monvelo is not enabled for this tenant' using errcode = '42501';
  end if;
  v_prior := public.idempotency_begin(p_idempotency_key, 'consent_monvelo_for_my_shop',
    jsonb_build_object('shop_id', p_shop_id, 'area_id', p_area_id, 'consent_version', p_consent_version));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_consent_version is distinct from c_version then
    raise exception 'the consent wording has changed; read it again' using errcode = 'P0001';
  end if;
  select c.territory_id into v_terr
    from public.retail_shops s
    join public.tenant_shop_coverage c on c.retail_shop_id = s.id and c.tenant_id = v_me.tenant_id
   where s.id = p_shop_id and s.owner_id = v_me.profile_id
   order by c.assigned_at, c.territory_id
   limit 1;
  if v_terr is null then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.areas a
                  where a.tenant_id = v_me.tenant_id and a.id = p_area_id and a.territory_id = v_terr) then
    raise exception 'that area is not in your shop''s territory' using errcode = 'P0001';
  end if;
  perform public.assert_state_app_operational(v_me.tenant_id, v_terr);

  perform pg_advisory_xact_lock(hashtextextended('enrol_monvelo_shop:' || v_me.tenant_id || ':' || p_shop_id, 0));
  select * into v_before from public.monvelo_shop_enrolments e
   where e.tenant_id = v_me.tenant_id and e.shop_id = p_shop_id for update;
  if v_before.shop_id is not null and v_before.status in ('ACTIVE', 'SUSPENDED') then
    return public.idempotency_complete(p_idempotency_key,
      jsonb_build_object('enrolled', v_before.status = 'ACTIVE', 'status', v_before.status));
  end if;

  insert into public.monvelo_consent_challenges (tenant_id, shop_id, area_id, code_hash, expires_at, consumed_at,
                                                 issued_by, purpose)
  values (v_me.tenant_id, p_shop_id, p_area_id, 'IN-APP-OWNER-CONSENT', clock_timestamp(), clock_timestamp(),
          v_me.profile_id, 'ENROLMENT')
  returning id into v_ch;

  if v_before.shop_id is not null then
    update public.monvelo_shop_enrolments
       set status = 'ACTIVE', withdrawn_at = null, area_id = p_area_id, recruited_by = v_me.profile_id,
           consent_at = clock_timestamp(), consent_version = c_version, consent_challenge_id = v_ch
     where tenant_id = v_me.tenant_id and shop_id = p_shop_id
    returning * into v_after;
  else
    insert into public.monvelo_shop_enrolments (tenant_id, shop_id, area_id, recruited_by, consent_at,
                                                consent_version, consent_challenge_id, status)
    values (v_me.tenant_id, p_shop_id, p_area_id, v_me.profile_id, clock_timestamp(), c_version, v_ch, 'ACTIVE')
    returning * into v_after;
  end if;
  v_code := public.monvelo_assign_shop_code(p_shop_id);

  perform public.write_audit(v_me.tenant_id, 'consent_monvelo_for_my_shop', 'monvelo_shop_enrolments', p_shop_id::text,
                             case when v_before.shop_id is null then null else to_jsonb(v_before) end,
                             to_jsonb(v_after) || jsonb_build_object('shop_code', v_code, 'consent', 'IN_APP_OWNER'),
                             p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key,
    jsonb_build_object('enrolled', true, 'status', 'ACTIVE', 'shop_code', v_code));
end;
$$;
revoke all on function public.consent_monvelo_for_my_shop(uuid, uuid, uuid, text) from public, anon;
grant execute on function public.consent_monvelo_for_my_shop(uuid, uuid, uuid, text) to authenticated;

-- ── 8. the request: an owner raises for their own order ─────────────────
create or replace function public.request_monvelo_financing(p_idempotency_key uuid, p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_me        public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'TM', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_prior     jsonb;
  v_settings  public.monvelo_tenant_settings;
  v_overdue   numeric(15,2);
  v_book      numeric(15,2);
  v_order     public.orders;
  v_enrol     public.monvelo_shop_enrolments;
  v_area      public.areas;
  v_on_beat   boolean;
  v_today     date := public.monvelo_today();
  v_supply    date := public.monvelo_request_supply_date();
  v_cleared   timestamptz;
  v_resume    date;
  v_brand     record;
  v_terms     public.monvelo_brand_terms;
  v_limit     public.monvelo_shop_limits;
  v_reset     numeric(15,2);
  v_approval  boolean := false;
  v_brands    text[] := '{}';
  v_keys      text[] := '{}';
  v_amounts   numeric[] := '{}';
  v_ref       text;
  v_fin       public.monvelo_financings;
  i           integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'request_monvelo_financing',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;

  -- 1. the tenant lends through Monvelo
  select * into v_settings from public.monvelo_tenant_settings where tenant_id = v_me.tenant_id;
  if not found or not v_settings.enabled then
    raise exception 'Monvelo is not switched on for this tenant' using errcode = 'P0001';
  end if;

  -- 2. a PENDING trade order of the tenant; 3. raised by the caller
  select * into v_order from public.orders o
   where o.tenant_id = v_me.tenant_id and o.id = p_order_id
     for update;
  if not found or v_order.channel <> 'FIELD_SALES' or v_order.status <> 'PENDING' then
    raise exception 'only a pending trade order can be financed' using errcode = 'P0001';
  end if;
  -- 2026-12-08: a shop owner raises for an order they placed for their own
  -- shop; a field agent for an order on which they are the accountable agent
  if (case when v_me.role = 'RETAIL_SHOP_OWNER'
           then v_order.placed_by is distinct from v_me.profile_id
                or not exists (select 1 from public.retail_shops s
                                where s.id = v_order.retail_shop_id and s.owner_id = v_me.profile_id)
           else v_order.teafair_agent_id is distinct from v_me.profile_id end) then
    raise exception 'only the order''s raiser requests its financing' using errcode = '42501';
  end if;

  -- §7.3: a raiser whose PAR30 (outstanding over 30 days past due, over the
  -- outstanding of everything they raised that has been delivered) passes 10%
  -- raises nothing new, with any tenant, until it drops
  select coalesce(sum(coalesce(f.outstanding, f.principal))
                    filter (where f.status = 'DEFAULTED_WITH_LATE_CHARGE' and f.due_at <= now() - interval '30 days'), 0),
         coalesce(sum(coalesce(f.outstanding, f.principal)), 0)
    into v_overdue, v_book
    from public.monvelo_financings f
   where f.raised_by = v_me.profile_id and f.status in ('DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE');
  if v_book > 0 and v_overdue * 10 > v_book then
    raise exception 'more than 10%% of the Monvelo credit you raised is over 30 days overdue; you can raise new requests once it drops'
      using errcode = 'P0001';
  end if;

  -- new app work (A6 §18.4): the order's state must be on for the app, platform and brand
  perform public.assert_state_app_operational(v_me.tenant_id, v_order.territory_id);

  -- 4. one live financing per order
  if exists (select 1 from public.monvelo_financings f
              where f.tenant_id = v_me.tenant_id and f.order_id = v_order.id
                and f.status not in ('CANCELLED', 'EXPIRED')) then
    raise exception 'this order already has a Monvelo financing' using errcode = 'P0001';
  end if;

  -- 5. the shop is enrolled with the owner's consent
  select * into v_enrol from public.monvelo_shop_enrolments e
   where e.tenant_id = v_me.tenant_id and e.shop_id = v_order.retail_shop_id;
  if not found or v_enrol.status <> 'ACTIVE' then
    raise exception 'the shop owner has not consented to Monvelo yet' using errcode = 'P0001';
  end if;

  -- 6. on the caller's beat: the ASA's own area, the ZSA's zone, the TM's territory
  select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = v_enrol.area_id;
  v_on_beat := case v_me.role
    when 'RETAIL_SHOP_OWNER' then true  -- their own shop, proven above
    when 'ASA' then v_me.area_id is not distinct from v_area.id
    when 'ZSA' then exists (select 1 from public.territories t
                             where t.tenant_id = v_me.tenant_id and t.id = v_area.territory_id
                               and t.zone_id = v_me.zone_id)
    else v_me.territory_id is not distinct from v_area.territory_id
  end;
  if not v_on_beat then
    raise exception 'the shop is not on your beat' using errcode = '42501';
  end if;

  -- 7. the order belongs to the area's territory
  if v_order.territory_id is distinct from v_area.territory_id then
    raise exception 'the order was placed in another territory' using errcode = 'P0001';
  end if;

  -- 8. A6 §23.6: the owner's own email is verified (the codes go there)
  if public.monvelo_owner_code_email((select s.owner_id from public.retail_shops s
                                       where s.id = v_order.retail_shop_id)) is null then
    raise exception 'the shop owner has no verified email' using errcode = 'P0001';
  end if;

  -- 9. A6 §23.5: the request is for the next supply date (supply_lead_days
  -- after today, Lagos), it is raised before that date's consolidation cutoff,
  -- and that date is a supply day for the area
  if now() >= public.monvelo_order_cutoff_at(v_supply) then
    raise exception 'today''s Monvelo order cutoff (% Lagos) has passed; raise the request tomorrow before the cutoff',
      left((select ps.order_cutoff_local from public.monvelo_platform_settings ps)::text, 5)
      using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.monvelo_supply_days d
                  where d.tenant_id = v_me.tenant_id and d.area_id = v_area.id
                    and d.day_of_week = extract(isodow from v_supply)::int and d.active) then
    raise exception '% is not a supply day for this area',
      case v_supply - v_today when 0 then 'today' when 1 then 'tomorrow' else to_char(v_supply, 'YYYY-MM-DD') end
      using errcode = 'P0001';
  end if;

  -- the shop's last cleared default, with any tenant (A6 §18.2): each tenant
  -- applies its own cure days and restart limit to it
  select max(coalesce(f.closed_at, f.updated_at)) into v_cleared
    from public.monvelo_financings f
   where f.shop_id = v_order.retail_shop_id and f.status = 'REPAID_LATE';

  -- 10. every brand of the order, or none of it
  for v_brand in
    select min(p.brand) as brand, lower(btrim(p.brand)) as brand_key, sum(i2.line_total) as amount
      from public.order_items i2
      join public.central_products p on p.tenant_id = i2.tenant_id and p.sku_code = i2.sku_code
     where i2.tenant_id = v_me.tenant_id and i2.order_id = v_order.id
     group by lower(btrim(p.brand))
     order by lower(btrim(p.brand))
  loop
    v_terms := public.monvelo_terms_at(v_me.tenant_id, v_brand.brand, v_today);
    if v_terms.id is null then
      raise exception '% has no approved Monvelo terms', v_brand.brand using errcode = 'P0001';
    end if;

    -- the platform hard freeze: read across tenants, named to none
    if exists (select 1 from public.monvelo_financings f
                where f.shop_id = v_order.retail_shop_id and f.status = 'DEFAULTED_WITH_LATE_CHARGE') then
      raise exception 'the shop has an overdue Monvelo financing; no new credit on the platform until it is cleared'
        using errcode = 'P0001';
    end if;

    -- the brand's cure rule
    if v_cleared is not null then
      v_resume := (v_cleared at time zone 'Africa/Lagos')::date + v_settings.default_cure_days;
      if v_today < v_resume then
        raise exception '% credit resumes on %', v_brand.brand, to_char(v_resume, 'YYYY-MM-DD') using errcode = 'P0001';
      end if;
    end if;

    v_limit := public.monvelo_shop_limit_for(v_me.tenant_id, v_order.retail_shop_id, v_brand.brand_key);
    -- after a cure the limit restarts at post_default_limit_bps of the opening
    -- limit, once per cleared default
    if v_cleared is not null and not exists (
         select 1 from public.monvelo_shop_limit_events e
          where e.tenant_id = v_me.tenant_id and e.shop_id = v_order.retail_shop_id
            and e.brand_key = v_brand.brand_key and e.kind = 'RESET' and e.created_at >= v_cleared) then
      v_reset := round(v_settings.opening_limit * v_settings.post_default_limit_bps / 10000.0, 2);
      insert into public.monvelo_shop_limit_events (tenant_id, shop_id, brand_key, kind, old_limit, new_limit)
      values (v_me.tenant_id, v_order.retail_shop_id, v_brand.brand_key, 'RESET', v_limit.limit_amount, v_reset);
      update public.monvelo_shop_limits
         set limit_amount = v_reset, status = 'ACTIVE'
       where tenant_id = v_me.tenant_id and shop_id = v_order.retail_shop_id and brand_key = v_brand.brand_key
      returning * into v_limit;
    end if;

    -- above the limit: the TM approves (§7.2)
    if public.monvelo_brand_exposure(v_me.tenant_id, v_order.retail_shop_id, v_brand.brand_key, null)
       + v_brand.amount > v_limit.limit_amount then
      v_approval := true;
    end if;

    v_brands := v_brands || v_brand.brand;
    v_keys := v_keys || v_brand.brand_key;
    v_amounts := v_amounts || v_brand.amount;
  end loop;

  if coalesce(array_length(v_keys, 1), 0) = 0 then
    raise exception 'only a pending trade order can be financed' using errcode = 'P0001';
  end if;

  -- a fresh reference: a collision is about one in 10^12, so three draws suffice
  for i in 1 .. 3 loop
    v_ref := public.monvelo_draw_reference();
    exit when not exists (select 1 from public.monvelo_financings f where f.reference = v_ref);
  end loop;

  insert into public.monvelo_financings (tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by,
                                         principal, supply_date, status, approval_required)
  values (v_me.tenant_id, v_ref, v_order.retail_shop_id, v_order.id, v_area.id, v_area.territory_id, v_me.profile_id,
          v_order.total_amount, v_supply, 'REQUESTED', v_approval)
  returning * into v_fin;

  for i in 1 .. array_length(v_keys, 1) loop
    insert into public.monvelo_financing_lines (tenant_id, financing_id, brand, brand_key, amount)
    values (v_me.tenant_id, v_fin.id, v_brands[i], v_keys[i], v_amounts[i]);
  end loop;

  -- A8 §6.4: a brand whose rebate is below the storage premium is refused up
  -- front, by name (the quote raises), unless the shop's own cover exempts it
  -- A6 §23.5: the trade order's stock was reserved to the end of the day it
  -- was placed; a financed order is held through its supply date instead, so
  -- the stock sweep does not cancel it overnight
  perform public.stock_hold_order(v_me.tenant_id, v_order.id, ((v_supply + 1)::timestamp at time zone 'Africa/Lagos'));
  perform public.monvelo_quote_agent_yield(v_fin.id);
  if v_approval then
    update public.monvelo_financings set status = 'AWAITING_APPROVAL' where id = v_fin.id returning * into v_fin;
  else
    v_fin := public.monvelo_offer(v_fin.id);
  end if;

  perform public.write_audit(v_me.tenant_id, 'request_monvelo_financing', 'monvelo_financings', v_fin.id::text,
    null,
    jsonb_build_object('reference', v_fin.reference, 'order_id', v_fin.order_id, 'shop_id', v_fin.shop_id,
                       'principal', v_fin.principal, 'status', v_fin.status, 'approval_required', v_approval,

                       'lines', (select jsonb_agg(jsonb_build_object('brand', b, 'amount', a))
                                   from unnest(v_brands, v_amounts) as x (b, a))),
    p_idempotency_key);

  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'financing_id', v_fin.id, 'reference', v_fin.reference, 'status', v_fin.status,
    'principal', v_fin.principal, 'approval_required', v_approval));
end;
$$;

-- ── 9. the dependent request, for the owner too ─────────────────────────
create or replace function public.request_monvelo_financing_for_order(p_idempotency_key uuid, p_order_key uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'TM', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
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
  return public.request_monvelo_financing(p_idempotency_key, v_order);
end;
$$;

-- ── 10. the funding payment names the order's accountable agent ─────────
create or replace function public.start_monvelo_funding(p_idempotency_key uuid, p_financing_id uuid, p_agent_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $$
declare
  v_uid      uuid := (select auth.uid());
  v_prior    jsonb;
  v_fin      public.monvelo_financings;
  v_n        integer;
  v_ref      text;
  v_currency text;
  v_payment  public.payments;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.monvelo_agent_members m
                  where m.agent_id = p_agent_id and m.profile_id = v_uid and m.status = 'ACTIVE') then
    raise exception 'not an active member of this agent' using errcode = '42501';
  end if;
  -- R57: a suspended agent starts no funding (the claim checks refuse it the same way)
  if not exists (select 1 from public.monvelo_agents a where a.id = p_agent_id and a.status = 'ACTIVE') then
    raise exception 'the agent is not active' using errcode = '42501';
  end if;

  v_prior := public.idempotency_begin(p_idempotency_key, 'start_monvelo_funding',
    jsonb_build_object('financing_id', p_financing_id, 'agent_id', p_agent_id));
  if v_prior is not null then
    -- R53: a replay hands back the checkout the gateway stored, if it stored one
    return v_prior || jsonb_build_object('replayed', true)
        || coalesce((select jsonb_strip_nulls(jsonb_build_object('authorization_url', p.monvelo_authorization_url,
                                                                 'access_code', p.monvelo_access_code))
                       from public.payments p
                      where p.id = (v_prior ->> 'payment_id')::uuid and p.monvelo_started_by = v_uid),
                    '{}'::jsonb);
  end if;

  select * into v_fin from public.monvelo_financings f where f.id = p_financing_id for update;
  if v_fin.id is null or v_fin.status <> 'CLAIMED' or v_fin.claimed_by_agent_id is distinct from p_agent_id then
    raise exception 'fund only a request your agent holds the claim on' using errcode = 'P0001';
  end if;
  if v_fin.claim_expires_at <= now() + interval '60 seconds' then
    raise exception 'your claim ends in under a minute; it cannot be funded now' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders o
                  where o.tenant_id = v_fin.tenant_id and o.id = v_fin.order_id and o.status = 'PENDING') then
    raise exception 'this request is no longer open' using errcode = 'P0001';
  end if;

  -- the financing row is locked, so n is drawn once
  select count(*) + 1 into v_n from public.payments p
   where p.tenant_id = v_fin.tenant_id and p.monvelo_financing_id = v_fin.id;
  v_ref := v_fin.reference || '-' || v_n;
  v_currency := coalesce((select s.currency from public.tenant_settings s where s.tenant_id = v_fin.tenant_id), 'NGN');

  insert into public.payments (tenant_id, order_id, customer_id, teafair_agent_id, amount, payment_status,
                               paystack_reference, monvelo_financing_id, monvelo_agent_id, monvelo_started_by)
  -- 2026-12-08: the order's accountable Teafair agent, never a shop owner who raised it
  values (v_fin.tenant_id, v_fin.order_id, null,
          (select o.teafair_agent_id from public.orders o where o.tenant_id = v_fin.tenant_id and o.id = v_fin.order_id),
          v_fin.principal, 'INITIATED',
          v_ref, v_fin.id, p_agent_id, v_uid)
  returning * into v_payment;

  -- tenant null: the actor is the agent's member, and tenants never see lenders (§16.2.2)
  perform public.write_audit(null, 'start_monvelo_funding', 'payments', v_payment.id::text, null,
    jsonb_build_object('financing_id', v_fin.id, 'reference', v_ref, 'amount', v_payment.amount),
    p_idempotency_key);

  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'payment_id', v_payment.id, 'reference', v_ref, 'amount_minor', (v_fin.principal * 100)::bigint,
    'currency', v_currency, 'claim_expires_at', v_fin.claim_expires_at)) || jsonb_build_object('replayed', false);
end;
$$;
