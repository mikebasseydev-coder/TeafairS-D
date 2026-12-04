-- Slice B4d (user go-ahead and rulings 2026-12-04): the shop owner's restock
-- home. Three reads, each for the owner of a registered shop only:
--
--   get_buyer_active_orders()   live, uncached: the orders of the caller's own
--                               shops that are still on their way
--   get_buyer_restock()         through the 60 s restock-read cache: buy again
--                               (the products last ordered) and recent invoices
--   get_monvelo_owner_codes()   live, uncached, Monvelo's own (A6 §15): whether
--                               a delivery code is waiting in the owner's email
--
-- Who: RETAIL_SHOP_OWNER, and a POS_AGENT who also owns a registered shop
-- (retail_shops.owner_id); a POS_AGENT with no shop reads an empty home. The
-- membership is read live (assert_tenant_role), the tenant comes from the JWT,
-- and only the caller's own shops in that tenant count (my_owned_shop_ids).
--
-- Data minimisation (NDPA): counts, money, stages, dates, product names and a
-- short order reference. Never a buyer name or phone (orders.customer_*),
-- never the shop's contact, never a code or its hash. Delivery codes are stored
-- only as bcrypt hashes (A5, A6 §19), so the app can say a code is waiting,
-- never show it (ruling 2026-12-04).

-- ── internal: the owner's shops in the active tenant's scope ─────────────
-- The registry is shared; the tenant scope is the order's tenant_id.
create function public.buyer_owned_shops()
returns uuid[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(s order by s), '{}') from public.my_owned_shop_ids() s;
$$;
revoke all on function public.buyer_owned_shops() from public, anon, authenticated, service_role;

-- short, non-secret order reference shown to the owner: 8 hex characters
create function public.buyer_order_ref(p_id uuid)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$ select upper(left(replace(p_id::text, '-', ''), 8)); $$;
revoke all on function public.buyer_order_ref(uuid) from public, anon, authenticated, service_role;

-- ── get_buyer_active_orders ──────────────────────────────────────────────
create function public.get_buyer_active_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users :=
    public.assert_tenant_role(array['RETAIL_SHOP_OWNER', 'POS_AGENT']::public.tenant_role_enum[]);
  v_shops uuid[] := public.buyer_owned_shops();
  v_count integer;
  v_list  jsonb;
begin
  select count(*) into v_count
    from public.orders o
   where o.tenant_id = v_me.tenant_id and o.retail_shop_id = any (v_shops)
     and o.status in ('PENDING', 'PAID', 'IN_TRANSIT');

  select coalesce(jsonb_agg(x.j order by x.created_at desc), '[]'::jsonb) into v_list
    from (
      select o.created_at,
             jsonb_build_object(
               'ref', public.buyer_order_ref(o.id),
               'stage', o.status,
               'placed_at', o.created_at,
               'total', o.total_amount::numeric(15,2)::text,
               'items', (select count(*) from public.order_items i
                          where i.tenant_id = o.tenant_id and i.order_id = o.id)) as j
        from public.orders o
       where o.tenant_id = v_me.tenant_id and o.retail_shop_id = any (v_shops)
         and o.status in ('PENDING', 'PAID', 'IN_TRANSIT')
       order by o.created_at desc
       limit 3
    ) x;

  return jsonb_build_object(
    'role', v_me.role,
    'shops', cardinality(v_shops),
    'active', jsonb_build_object('count', v_count, 'orders', v_list));
end;
$$;
revoke all on function public.get_buyer_active_orders() from public, anon, authenticated, service_role;
grant execute on function public.get_buyer_active_orders() to authenticated;
comment on function public.get_buyer_active_orders() is
  'B4d: the caller''s own shops'' orders still on their way (stage, total, items, a short reference); read live.';

-- ── get_buyer_restock ────────────────────────────────────────────────────
-- Read through the restock-read gateway (assert_live_membership first, then a
-- 60 s Redis entry per tenant, person and role).
create function public.get_buyer_restock()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me       public.tenant_users :=
    public.assert_tenant_role(array['RETAIL_SHOP_OWNER', 'POS_AGENT']::public.tenant_role_enum[]);
  v_shops    uuid[] := public.buyer_owned_shops();
  v_again    jsonb;
  v_invoices jsonb;
begin
  -- buy again: the six products ordered most recently, each with its last
  -- quantity and today's wholesale price (cancelled and refunded orders left out)
  select coalesce(jsonb_agg(x.j order by x.last_at desc, x.sku_code), '[]'::jsonb) into v_again
    from (
      select distinct on (i.sku_code)
             i.sku_code, o.created_at as last_at,
             jsonb_build_object(
               'sku', i.sku_code,
               'name', p.product_name,
               'last_qty', trim_scale(i.qty)::text,
               'last_ordered_on', (o.created_at at time zone 'Africa/Lagos')::date,
               'price', p.wholesale_price::numeric(15,2)::text) as j
        from public.order_items i
        join public.orders o on o.tenant_id = i.tenant_id and o.id = i.order_id
        join public.central_products p on p.tenant_id = i.tenant_id and p.sku_code = i.sku_code
       where o.tenant_id = v_me.tenant_id and o.retail_shop_id = any (v_shops)
         and o.status not in ('CANCELLED', 'REFUNDED')
       order by i.sku_code, o.created_at desc
    ) x
   where x.sku_code in (
      select y.sku_code from (
        select distinct on (i2.sku_code) i2.sku_code, o2.created_at
          from public.order_items i2
          join public.orders o2 on o2.tenant_id = i2.tenant_id and o2.id = i2.order_id
         where o2.tenant_id = v_me.tenant_id and o2.retail_shop_id = any (v_shops)
           and o2.status not in ('CANCELLED', 'REFUNDED')
         order by i2.sku_code, o2.created_at desc) y
      order by y.created_at desc, y.sku_code
      limit 6);

  -- recent invoices: the five orders delivered most recently
  select coalesce(jsonb_agg(x.j order by x.done_at desc), '[]'::jsonb) into v_invoices
    from (
      select o.updated_at as done_at,
             jsonb_build_object(
               'ref', public.buyer_order_ref(o.id),
               'delivered_on', (o.updated_at at time zone 'Africa/Lagos')::date,
               'total', o.total_amount::numeric(15,2)::text,
               'items', (select count(*) from public.order_items i
                          where i.tenant_id = o.tenant_id and i.order_id = o.id),
               'paid', exists (select 1 from public.payments pay
                                where pay.tenant_id = o.tenant_id and pay.order_id = o.id
                                  and pay.payment_status = 'SUCCESS')) as j
        from public.orders o
       where o.tenant_id = v_me.tenant_id and o.retail_shop_id = any (v_shops)
         and o.status = 'DELIVERED'
       order by o.updated_at desc
       limit 5
    ) x;

  return jsonb_build_object(
    'role', v_me.role,
    'shops', cardinality(v_shops),
    'buy_again', v_again,
    'invoices', v_invoices,
    'generated_at', now());
end;
$$;
revoke all on function public.get_buyer_restock() from public, anon, authenticated, service_role;
grant execute on function public.get_buyer_restock() to authenticated;
comment on function public.get_buyer_restock() is
  'B4d: buy again (the products last ordered, last quantity, today''s wholesale price) and the last five delivered orders; read through restock-read.';

-- ── get_monvelo_owner_codes ──────────────────────────────────────────────
-- Monvelo's own read (A6 §15): the owner's live delivery codes, counted. A
-- code is live while it is neither used nor expired; start_monvelo_delivery
-- emails it to the owner's verified address (A6 §23.6). Never the code.
create function public.get_monvelo_owner_codes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users :=
    public.assert_tenant_role(array['RETAIL_SHOP_OWNER', 'POS_AGENT']::public.tenant_role_enum[]);
  v_shops   uuid[] := public.buyer_owned_shops();
  v_enabled boolean;
  v_live    integer;
  v_next    timestamptz;
begin
  select coalesce(s.enabled, false) into v_enabled
    from public.monvelo_tenant_settings s where s.tenant_id = v_me.tenant_id;

  select count(*), min(c.expires_at) into v_live, v_next
    from public.monvelo_owner_challenges c
    join public.monvelo_financings f on f.tenant_id = c.tenant_id and f.id = c.financing_id
   where c.tenant_id = v_me.tenant_id and f.shop_id = any (v_shops)
     and c.purpose = 'DELIVERY' and c.consumed_at is null and c.expires_at > now();

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, false),
    'delivery_codes', jsonb_build_object('live', v_live, 'next_expires_at', v_next));
end;
$$;
revoke all on function public.get_monvelo_owner_codes() from public, anon, authenticated, service_role;
grant execute on function public.get_monvelo_owner_codes() to authenticated;
comment on function public.get_monvelo_owner_codes() is
  'B4d: how many Monvelo delivery codes are waiting in the shop owner''s email; never a code. Read live.';
