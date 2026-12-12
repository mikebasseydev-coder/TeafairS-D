-- B8b (plan 2026-12-11 §1, privacy gaps 1 and 2; approved 2026-12-12).
--
-- Gap 2: the "class A" tables (Spec A §8: the 22 tenant-scoped tables, 21
-- under their A6 §15 names since fintech_advances was dropped, plus A6 §18.1's
-- stock_movements and stock_reservations) were readable by every ACTIVE
-- member of the tenant, shop owners and POS agents included. They now follow
-- my_staff_tenant_ids(): the tenant's staff only. A STOCKIST, a shop owner
-- and a POS agent read their work through SECURITY DEFINER reads, never these
-- tables. The app reads none of them directly.
--
-- Gap 1: retail_shops.contact_phone was readable through the shared registry
-- policy by any active member of any tenant. The column leaves the grant; the
-- phone reaches a deliverer only through get_active_delivery_contact (B8b
-- Addition 1), audited, while the delivery is live. otp_challenges loses
-- destination_phone the same way (the subject never needed it back).

-- ── 1. the tenant's staff ───────────────────────────────────────────────
create function public.my_staff_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.tenant_id from public.tenant_users tu
   where tu.profile_id = (select auth.uid())
     and tu.status = 'ACTIVE'
     and tu.role not in ('STOCKIST', 'RETAIL_SHOP_OWNER', 'POS_AGENT');
$$;
comment on function public.my_staff_tenant_ids() is
  'B8b: the tenants where the caller is ACTIVE staff (every role except STOCKIST, RETAIL_SHOP_OWNER and POS_AGENT); the class A read scope.';
revoke all on function public.my_staff_tenant_ids() from public, anon;
grant execute on function public.my_staff_tenant_ids() to authenticated;

-- ── 2. the class A policies move to it ──────────────────────────────────
do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('zones', 'zones_select_tenant_member'),
      ('territories', 'territories_select_tenant_member'),
      ('tenant_shop_coverage', 'tenant_shop_coverage_select_tenant_member'),
      ('routes', 'routes_select_tenant_member'),
      ('route_waypoints', 'route_waypoints_select_tenant_member'),
      ('field_check_ins', 'field_check_ins_select_tenant_member'),
      ('warehouses', 'warehouses_select_tenant_member'),
      ('brand_approval_policies', 'brand_approval_policies_select_tenant_member'),
      ('central_products', 'central_products_select_tenant_member'),
      ('inventory_batches', 'inventory_batches_select_tenant_member'),
      ('requisitions', 'requisitions_select_tenant_member'),
      ('requisition_items', 'requisition_items_select_tenant_member'),
      ('orders', 'orders_select_tenant_member'),
      ('order_items', 'order_items_select_tenant_member'),
      ('retail_stock_pickups', 'retail_stock_pickups_select_tenant_member'),
      ('retail_stock_pickup_items', 'retail_stock_pickup_items_select_tenant_member'),
      ('web_pos_partners', 'web_pos_partners_select_tenant_member'),
      ('web_pos_venues', 'web_pos_venues_select_tenant_member'),
      ('payments', 'payments_select_tenant_member'),
      ('web_commissions', 'web_commissions_select_tenant_member'),
      ('cash_audit_batches', 'cash_audit_batches_select_tenant_member'),
      ('stock_movements', 'stock_movements_select'),
      ('stock_reservations', 'stock_reservations_select')
    ) as v(tbl, pol)
  loop
    execute format('drop policy %I on public.%I', t.pol, t.tbl);
    execute format(
      'create policy %I on public.%I for select to authenticated
         using (tenant_id in (select public.my_staff_tenant_ids()))',
      t.pol, t.tbl);
  end loop;
end;
$$;

-- ── 3. the shop's phone and the challenge's destination leave the grants ──
revoke select on public.retail_shops from authenticated;
grant select (id, shop_name, owner_id, density_category, location, address_text,
              created_at, updated_at, shop_code, preferred_agent_id)
  on public.retail_shops to authenticated;
comment on column public.retail_shops.contact_phone is
  'B8b: not granted to authenticated. A deliverer reads it through get_active_delivery_contact (audited, live deliveries only).';

revoke select on public.otp_challenges from authenticated;
grant select (id, tenant_id, subject_id, purpose, issued_by,
              expires_at, consumed_at, failed_attempts, locked_until, created_at)
  on public.otp_challenges to authenticated;
