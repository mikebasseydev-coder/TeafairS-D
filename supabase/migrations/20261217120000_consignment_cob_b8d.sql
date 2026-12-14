-- B8d (user 2026-12-14): the consignment fulfilment centre. Stockists hold
-- Teafair's consignment stock under an SLA; customers pay Teafair directly;
-- a depot releases stock only once Finance AND the logistics manager have
-- approved the order; the logistics manager sees every depot's stock live and
-- reconciles each depot at the close of the Lagos business day.
--
-- Rulings (user 2026-12-14, "Consignment Fulfillment Center Model"):
--   * Stockists do not buy the stock they hold. Teafair places it under a
--     stockist SLA (custody terms, shrinkage tolerance, a handling fee earned
--     on each verified delivery).
--   * Customers pay Teafair directly: a trade order is paid by BANK_TRANSFER
--     (Finance clears it) or Monvelo. Cash and transfer on delivery are no
--     longer taken for new trade orders (they stay in the CHECK for history).
--   * Dual gate: a depot confirms, dispatches or delivers only an order
--     Finance cleared (or Paystack settled, B10) AND the LM released. The
--     table trigger decides, whoever calls.
--   * Segregation of duties: Finance clears money, the LM releases stock and
--     reconciles; the LM never clears and reads Finance's clearances only.
--
--   1. trade_fulfilment_warehouse: a bank transfer goes to the territory's
--      (else the zone's) depot while an ACTIVE STOCKIST runs it, else the
--      Central/Regional warehouse; Monvelo as before.
--   2. orders: a FIELD_SALES order on delivery terms is refused (trigger).
--   3. stockist_slas and set_stockist_sla (the CSM, citing DISTRIBUTION).
--   4. trade_stock_releases and approve_trade_stock_release (LM only).
--   5. The gate trigger, and trade_can_fulfil (a depot's own STOCKIST only).
--   6. stockist_handling_fees, accrued when a depot delivery is verified.
--   7. The stockist's reads know the two gates.
--   8. get_trade_catalogue: bank transfer and Monvelo only.
--   9. trade_live_signals: a data-free realtime nudge.
--  10. get_stockist_inventory (LM, TENANT_ADMIN).
--  11. The daily close-of-business reconciliation: tables, the compute,
--      run_daily_stockist_cob_reconciliation, sign_off_stockist_cob,
--      get_stockist_cob, and a nightly cron.

-- ── 1. routing ──────────────────────────────────────────────────────────
-- the depot that serves a territory: its own, else its zone's, while an ACTIVE STOCKIST runs it (internal)
create function public.trade_depot_for_territory(p_tenant uuid, p_territory uuid)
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
end;
$$;
revoke all on function public.trade_depot_for_territory(uuid, uuid) from public, anon, authenticated, service_role;

-- B8d: every paid-first trade order goes to the depot when one serves the
-- territory, else to the Central/Regional warehouse. On-delivery settlements
-- route like a bank transfer only so that place_trade_order reaches the
-- orders trigger below, which refuses them with the B8d words.
create or replace function public.trade_fulfilment_warehouse(p_tenant uuid, p_territory uuid, p_settlement text)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_wh uuid;
begin
  if p_settlement in ('BANK_TRANSFER', 'CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY') then
    return coalesce(public.trade_depot_for_territory(p_tenant, p_territory),
                    public.trade_central_warehouse(p_tenant, p_territory));
  end if;
  select w.id into v_wh from public.warehouses w
   where w.tenant_id = p_tenant and w.territory_id = p_territory and w.kind = 'REGIONAL'
   order by w.created_at, w.id
   limit 1;
  return v_wh;
end;
$$;

-- ── 2. customers pay Teafair directly ───────────────────────────────────
create function public.orders_trade_paid_first()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.channel = 'FIELD_SALES' and new.settlement_method in ('CASH_ON_DELIVERY', 'TRANSFER_ON_DELIVERY') then
    raise exception 'customers pay Teafair directly: by bank transfer, cleared by Finance, or by Monvelo'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_trade_paid_first() from public, anon, authenticated, service_role;
create trigger orders_trade_paid_first
  before insert on public.orders
  for each row execute function public.orders_trade_paid_first();

-- ── 3. the stockist SLA ─────────────────────────────────────────────────
create table public.stockist_slas (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants (id) on delete restrict,
  warehouse_id             uuid not null,
  stockist_id              uuid not null references public.profiles (id) on delete restrict,
  status                   text not null default 'ACTIVE' check (status in ('ACTIVE', 'ENDED')),
  starts_on                date not null,
  custody_terms            text not null check (length(btrim(custody_terms)) between 10 and 2000),
  shrinkage_tolerance_bps  integer not null check (shrinkage_tolerance_bps between 0 and 10000),
  handling_fee_kind        text not null check (handling_fee_kind in ('PER_UNIT', 'PERCENT')),
  -- PER_UNIT: naira per unit delivered; PERCENT: basis points of the goods value delivered
  handling_fee_per_unit    numeric(15,2) check (handling_fee_per_unit >= 0),
  handling_fee_bps         integer check (handling_fee_bps between 0 and 10000),
  decision_id              uuid not null,
  recorded_by              uuid not null references public.profiles (id) on delete restrict,
  ended_at                 timestamptz,
  ended_by                 uuid references public.profiles (id) on delete restrict,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, warehouse_id) references public.warehouses (tenant_id, id) on delete restrict,
  foreign key (tenant_id, decision_id) references public.contact_report_decisions (tenant_id, id) on delete restrict,
  constraint stockist_slas_fee_shape check (
    (handling_fee_kind = 'PER_UNIT' and handling_fee_per_unit is not null and handling_fee_bps is null)
    or (handling_fee_kind = 'PERCENT' and handling_fee_bps is not null and handling_fee_per_unit is null)),
  constraint stockist_slas_ended check ((status = 'ENDED') = (ended_at is not null))
);
create unique index stockist_slas_one_active on public.stockist_slas (tenant_id, warehouse_id) where status = 'ACTIVE';
create index stockist_slas_warehouse_idx on public.stockist_slas (tenant_id, warehouse_id, created_at desc);
create index stockist_slas_stockist_idx on public.stockist_slas (stockist_id);
create index stockist_slas_decision_idx on public.stockist_slas (tenant_id, decision_id);
create index stockist_slas_recorded_by_idx on public.stockist_slas (recorded_by);
create index stockist_slas_ended_by_idx on public.stockist_slas (ended_by) where ended_by is not null;
create trigger stockist_slas_set_updated_at before update on public.stockist_slas
  for each row execute function public.set_updated_at();
alter table public.stockist_slas enable row level security;
create policy stockist_slas_select_staff on public.stockist_slas
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()));
comment on table public.stockist_slas is
  'B8d: the consignment SLA of a STOCKIST depot: custody terms, shrinkage tolerance and the handling fee earned per verified delivery. One ACTIVE per depot; written only by set_stockist_sla (the CSM, citing a DISTRIBUTION decision).';

-- the depot's ACTIVE SLA (internal)
create function public.stockist_active_sla(p_tenant uuid, p_warehouse uuid)
returns public.stockist_slas
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.* from public.stockist_slas s
   where s.tenant_id = p_tenant and s.warehouse_id = p_warehouse and s.status = 'ACTIVE';
$$;
revoke all on function public.stockist_active_sla(uuid, uuid) from public, anon, authenticated, service_role;

create function public.set_stockist_sla(p_idempotency_key uuid, p_decision_id uuid, p_warehouse_id uuid,
                                        p_custody_terms text, p_shrinkage_tolerance_bps integer,
                                        p_fee_kind text, p_fee_value numeric)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['CLIENT_SERVICE_MANAGER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_wh    public.warehouses;
  v_old   public.stockist_slas;
  v_row   public.stockist_slas;
  v_terms text := btrim(coalesce(p_custody_terms, ''));
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'set_stockist_sla', jsonb_build_object(
    'decision_id', p_decision_id, 'warehouse_id', p_warehouse_id, 'custody_terms', v_terms,
    'shrinkage_tolerance_bps', p_shrinkage_tolerance_bps, 'fee_kind', p_fee_kind, 'fee_value', p_fee_value));
  if v_prior is not null then
    return v_prior;
  end if;
  perform public.assert_citable_decision(v_me.tenant_id, p_decision_id, 'DISTRIBUTION');

  select * into v_wh from public.warehouses w
   where w.tenant_id = v_me.tenant_id and w.id = p_warehouse_id
     for update;
  if not found or v_wh.kind <> 'STOCKIST' then
    raise exception 'that is not one of your stockist depots' using errcode = 'P0001';
  end if;
  if public.trade_depot_stockist(v_me.tenant_id, v_wh.id) is null then
    raise exception 'name the depot''s stockist before agreeing its SLA' using errcode = 'P0001';
  end if;
  if length(v_terms) not between 10 and 2000 then
    raise exception 'the custody terms are 10 to 2000 characters' using errcode = 'P0001';
  end if;
  if p_shrinkage_tolerance_bps is null or p_shrinkage_tolerance_bps not between 0 and 10000 then
    raise exception 'the shrinkage tolerance is 0 to 10000 basis points' using errcode = 'P0001';
  end if;
  if p_fee_kind is null or p_fee_kind not in ('PER_UNIT', 'PERCENT') or p_fee_value is null or p_fee_value < 0
     or (p_fee_kind = 'PERCENT' and (p_fee_value > 10000 or p_fee_value <> trunc(p_fee_value))) then
    raise exception 'the handling fee is PER_UNIT (naira a unit) or PERCENT (whole basis points, 0 to 10000)'
      using errcode = 'P0001';
  end if;

  update public.stockist_slas
     set status = 'ENDED', ended_at = now(), ended_by = v_me.profile_id
   where tenant_id = v_me.tenant_id and warehouse_id = v_wh.id and status = 'ACTIVE'
  returning * into v_old;
  insert into public.stockist_slas (tenant_id, warehouse_id, stockist_id, starts_on, custody_terms,
                                    shrinkage_tolerance_bps, handling_fee_kind, handling_fee_per_unit,
                                    handling_fee_bps, decision_id, recorded_by)
  values (v_me.tenant_id, v_wh.id, v_wh.manager_id, (now() at time zone 'Africa/Lagos')::date, v_terms,
          p_shrinkage_tolerance_bps, p_fee_kind,
          case when p_fee_kind = 'PER_UNIT' then round(p_fee_value, 2) end,
          case when p_fee_kind = 'PERCENT' then p_fee_value::integer end,
          p_decision_id, v_me.profile_id)
  returning * into v_row;

  perform public.write_audit(v_me.tenant_id, 'set_stockist_sla', 'stockist_slas', v_row.id::text,
    case when v_old.id is null then null else jsonb_build_object('sla_id', v_old.id, 'status', 'ENDED') end,
    jsonb_build_object('warehouse_id', v_wh.id, 'shrinkage_tolerance_bps', v_row.shrinkage_tolerance_bps,
                       'handling_fee_kind', v_row.handling_fee_kind, 'handling_fee_per_unit', v_row.handling_fee_per_unit,
                       'handling_fee_bps', v_row.handling_fee_bps, 'decision_id', p_decision_id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'sla_id', v_row.id, 'warehouse_id', v_wh.id, 'replaced_sla_id', v_old.id));
end;
$$;
revoke all on function public.set_stockist_sla(uuid, uuid, uuid, text, integer, text, numeric) from public, anon;
grant execute on function public.set_stockist_sla(uuid, uuid, uuid, text, integer, text, numeric) to authenticated;

-- ── 4. the logistics release ────────────────────────────────────────────
create table public.trade_stock_releases (
  order_id               uuid primary key,
  tenant_id              uuid not null references public.tenants (id) on delete restrict,
  warehouse_id           uuid not null,
  logistics_approved_by  uuid not null references public.profiles (id) on delete restrict,
  logistics_approved_at  timestamptz not null default now(),
  created_at             timestamptz not null default now(),
  unique (tenant_id, order_id),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  foreign key (tenant_id, warehouse_id) references public.warehouses (tenant_id, id) on delete restrict
);
create index trade_stock_releases_warehouse_idx on public.trade_stock_releases (tenant_id, warehouse_id, logistics_approved_at);
create index trade_stock_releases_approved_by_idx on public.trade_stock_releases (logistics_approved_by);
alter table public.trade_stock_releases enable row level security;
create policy trade_stock_releases_select_staff on public.trade_stock_releases
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()));
comment on table public.trade_stock_releases is
  'B8d: the logistics manager''s release of a depot order''s consignment stock (insert-only; one per order). Written only by approve_trade_stock_release.';

-- the order's stock was released by the LM (internal)
create function public.trade_stock_released(p_tenant uuid, p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.trade_stock_releases r where r.tenant_id = p_tenant and r.order_id = p_order);
$$;
revoke all on function public.trade_stock_released(uuid, uuid) from public, anon, authenticated, service_role;

create function public.approve_trade_stock_release(p_idempotency_key uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_order public.orders;
  v_wh    public.warehouses;
  v_row   public.trade_stock_releases;
  v_tref  text;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'approve_trade_stock_release',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;

  select * into v_order from public.orders o
   where o.id = p_order_id and o.tenant_id = v_me.tenant_id
     for update;
  if not found or v_order.channel <> 'FIELD_SALES' then
    raise exception 'no depot order to release' using errcode = 'P0001';
  end if;
  select * into v_wh from public.warehouses w
   where w.tenant_id = v_order.tenant_id and w.id = v_order.fulfilment_warehouse_id;
  if v_wh.kind is distinct from 'STOCKIST' then
    raise exception 'no depot order to release' using errcode = 'P0001';
  end if;
  if v_me.profile_id in (v_order.placed_by, v_order.teafair_agent_id, v_order.agent_id) then
    raise exception 'you placed or sold this order, so another logistics manager releases it' using errcode = '42501';
  end if;
  if public.trade_stock_released(v_order.tenant_id, v_order.id) then
    raise exception 'this order''s stock is already released' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PENDING' then
    raise exception 'this order is no longer waiting for release' using errcode = 'P0001';
  end if;
  if not public.trade_payment_cleared(v_order.tenant_id, v_order.id) then
    raise exception 'awaiting Finance: the bank transfer for this order has not been cleared' using errcode = 'P0001';
  end if;
  if public.trade_depot_stockist(v_order.tenant_id, v_wh.id) is null then
    raise exception 'this depot has no active stockist' using errcode = 'P0001';
  end if;
  if (public.stockist_active_sla(v_order.tenant_id, v_wh.id)).id is null then
    raise exception 'this depot has no active stockist SLA, so no consignment stock is released' using errcode = 'P0001';
  end if;

  insert into public.trade_stock_releases (order_id, tenant_id, warehouse_id, logistics_approved_by)
  values (v_order.id, v_order.tenant_id, v_wh.id, v_me.profile_id)
  returning * into v_row;

  v_tref := public.trade_order_reference(v_order.id);
  insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
  values (v_order.tenant_id, v_wh.manager_id, 'TRADE_STOCK_RELEASED', 'An order is released to your depot',
          'Finance cleared the payment and logistics released the stock. You can confirm it.',
          jsonb_build_object('order_id', v_order.id, 'reference', v_tref));

  perform public.write_audit(v_order.tenant_id, 'approve_trade_stock_release', 'orders', v_order.id::text,
    jsonb_build_object('release', 'AWAITING_RELEASE'),
    jsonb_build_object('release', 'RELEASED', 'warehouse_id', v_wh.id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', v_tref, 'warehouse_id', v_wh.id,
    'logistics_approved_at', v_row.logistics_approved_at));
end;
$$;
revoke all on function public.approve_trade_stock_release(uuid, uuid) from public, anon;
grant execute on function public.approve_trade_stock_release(uuid, uuid) to authenticated;

-- ── 5. the gate, on the table ───────────────────────────────────────────
-- B8c's payment gate, plus the depot's dual gate: a depot order is never
-- CONFIRMED, IN_TRANSIT or DELIVERED before Finance cleared it AND the LM
-- released it, whatever its settlement.
create or replace function public.trade_fulfilments_payment_gate()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_settlement text;
  v_kind       text;
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return new;
  end if;
  select o.settlement_method into v_settlement
    from public.orders o where o.tenant_id = new.tenant_id and o.id = new.order_id;
  select w.kind::text into v_kind
    from public.warehouses w where w.tenant_id = new.tenant_id and w.id = new.warehouse_id;
  if v_settlement = 'BANK_TRANSFER' and new.status = 'REFUSED' then
    raise exception 'an order paid by bank transfer is not refused at the warehouse; Finance handles its refund'
      using errcode = 'P0001';
  end if;
  if new.status in ('CONFIRMED', 'IN_TRANSIT', 'DELIVERED')
     and (v_settlement = 'BANK_TRANSFER' or v_kind = 'STOCKIST')
     and not public.trade_payment_cleared(new.tenant_id, new.order_id) then
    raise exception 'awaiting Finance: the bank transfer for this order has not been cleared' using errcode = 'P0001';
  end if;
  if new.status in ('CONFIRMED', 'IN_TRANSIT', 'DELIVERED') and v_kind = 'STOCKIST'
     and not public.trade_stock_released(new.tenant_id, new.order_id) then
    raise exception 'awaiting logistics: the logistics manager has not released this order''s stock' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger trade_fulfilments_payment_gate on public.trade_fulfilments;
create trigger trade_fulfilments_payment_gate
  before insert or update of status on public.trade_fulfilments
  for each row execute function public.trade_fulfilments_payment_gate();

-- who fulfils: a bank transfer order, at a depot by its own STOCKIST only (the
-- LM releases, so it does not also ship from a depot), at a Central/Regional
-- warehouse by its LM (A5's fulfilment_can_dispatch)
create or replace function public.trade_can_fulfil(p_me public.tenant_users, p_order public.orders)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(
    p_order.channel = 'FIELD_SALES'
    and p_order.settlement_method = 'BANK_TRANSFER'
    and public.fulfilment_can_dispatch(p_me, p_order)
    and case (select w.kind from public.warehouses w
               where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id)
          when 'STOCKIST' then p_me.role = 'STOCKIST'
          else true
        end, false);
$$;

-- ── 6. the stockist's handling fee ──────────────────────────────────────
create table public.stockist_handling_fees (
  order_id      uuid primary key,
  tenant_id     uuid not null references public.tenants (id) on delete restrict,
  warehouse_id  uuid not null,
  stockist_id   uuid not null references public.profiles (id) on delete restrict,
  sla_id        uuid not null,
  units         numeric(14,3) not null check (units >= 0),
  goods_value   numeric(15,2) not null check (goods_value >= 0),
  fee_amount    numeric(15,2) not null check (fee_amount >= 0),
  status        text not null default 'ACCRUED' check (status in ('ACCRUED')),
  earned_at     timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (tenant_id, order_id),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  foreign key (tenant_id, warehouse_id) references public.warehouses (tenant_id, id) on delete restrict,
  foreign key (tenant_id, sla_id) references public.stockist_slas (tenant_id, id) on delete restrict
);
create index stockist_handling_fees_warehouse_idx on public.stockist_handling_fees (tenant_id, warehouse_id, earned_at);
create index stockist_handling_fees_stockist_idx on public.stockist_handling_fees (stockist_id);
create index stockist_handling_fees_sla_idx on public.stockist_handling_fees (tenant_id, sla_id);
alter table public.stockist_handling_fees enable row level security;
create policy stockist_handling_fees_select_staff on public.stockist_handling_fees
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()));
comment on table public.stockist_handling_fees is
  'B8d: the handling fee a depot''s stockist earns on a verified delivery, by the SLA active at that moment (insert-only; one per order; ACCRUED until a payout slice pays it).';

-- on a verified depot delivery, accrue the SLA's fee (internal trigger)
create function public.trade_fulfilments_accrue_fee()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sla   public.stockist_slas;
  v_units numeric(14,3);
  v_value numeric(15,2);
begin
  if new.status <> 'DELIVERED' or old.status = 'DELIVERED' then
    return new;
  end if;
  v_sla := public.stockist_active_sla(new.tenant_id, new.warehouse_id);
  if v_sla.id is null then
    return new;
  end if;
  select coalesce(sum(i.qty), 0), coalesce(sum(round(i.qty * i.unit_price, 2)), 0) into v_units, v_value
    from public.order_items i where i.tenant_id = new.tenant_id and i.order_id = new.order_id;
  insert into public.stockist_handling_fees (order_id, tenant_id, warehouse_id, stockist_id, sla_id, units,
                                             goods_value, fee_amount)
  values (new.order_id, new.tenant_id, new.warehouse_id, v_sla.stockist_id, v_sla.id, v_units, v_value,
          case v_sla.handling_fee_kind
            when 'PER_UNIT' then round(v_units * v_sla.handling_fee_per_unit, 2)
            else round(v_value * v_sla.handling_fee_bps / 10000.0, 2)
          end)
  on conflict (order_id) do nothing;
  return new;
end;
$$;
revoke all on function public.trade_fulfilments_accrue_fee() from public, anon, authenticated, service_role;
create trigger trade_fulfilments_accrue_fee
  after update of status on public.trade_fulfilments
  for each row execute function public.trade_fulfilments_accrue_fee();

-- ── 7. the stockist's reads know the two gates ──────────────────────────
-- a trade order's stage before its desk acts: AWAITING_FINANCE, AWAITING_RELEASE (depots only) or NEW (internal)
create function public.trade_depot_stage(p_order public.orders)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when not public.trade_payment_cleared(p_order.tenant_id, p_order.id) then 'AWAITING_FINANCE'
           -- the release is the depot's gate only; a Central/Regional warehouse is the LM's own
           when (select w.kind from public.warehouses w
                  where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id) = 'STOCKIST'
                and not public.trade_stock_released(p_order.tenant_id, p_order.id) then 'AWAITING_RELEASE'
           else 'NEW'
         end;
$$;
revoke all on function public.trade_depot_stage(public.orders) from public, anon, authenticated, service_role;

create or replace function public.stockist_order_row(p_order public.orders, p_ful public.trade_fulfilments)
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
    'status', coalesce(p_ful.status, public.trade_depot_stage(p_order)),
    'payment_cleared', public.trade_payment_cleared(p_order.tenant_id, p_order.id),
    'stock_released', public.trade_stock_released(p_order.tenant_id, p_order.id),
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

create or replace function public.get_stockist_orders()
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
    -- B8d: waiting for Finance or for the logistics release, read-only
    'awaiting_finance', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.stockist_order_row(o, null) as row, o.created_at as at
          from public.orders o
         where o.tenant_id = v_me.tenant_id
           and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
           and o.channel = 'FIELD_SALES' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
           and public.trade_depot_stage(o) <> 'NEW'
         order by o.created_at limit 50) r), '[]'::jsonb),
    'to_confirm', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.stockist_order_row(o, null) as row, o.created_at as at
          from public.orders o
         where o.tenant_id = v_me.tenant_id
           and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
           and o.channel = 'FIELD_SALES' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
           and public.trade_depot_stage(o) = 'NEW'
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

create or replace function public.get_stockist_today()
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
    'awaiting_finance', (select count(*) from public.orders o
                          where o.tenant_id = v_me.tenant_id
                            and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
                            and o.channel = 'FIELD_SALES' and o.status = 'PENDING'
                            and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
                            and public.trade_depot_stage(o) <> 'NEW'),
    'to_confirm', (select count(*) from public.orders o
                    where o.tenant_id = v_me.tenant_id
                      and o.fulfilment_warehouse_id in (select public.stockist_depot_ids(v_me))
                      and o.channel = 'FIELD_SALES' and o.status = 'PENDING'
                      and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
                      and public.trade_depot_stage(o) = 'NEW'),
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
    -- B8d: the SLA's handling fees earned today
    'fees_today', (select coalesce(sum(h.fee_amount), 0) from public.stockist_handling_fees h
                    where h.tenant_id = v_me.tenant_id
                      and h.warehouse_id in (select public.stockist_depot_ids(v_me))
                      and (h.earned_at at time zone 'Africa/Lagos')::date = v_today),
    'stock', (select jsonb_build_object('products', count(*),
                                        'low', count(*) filter (where r.state = 'low'),
                                        'out', count(*) filter (where r.state = 'out'))
                from public.stockist_stock_rows(v_me) r))
  into v_out;
  return v_out;
end;
$$;

-- ── 8. the catalogue: paid first ────────────────────────────────────────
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

  -- B8d: a bank transfer ships from the depot that serves the territory, else
  -- from the Central/Regional warehouse
  if v_terr is not null then
    v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_terr, 'BANK_TRANSFER');
    v_kind := case when v_wh is null then null
                   when (select w.kind::text from public.warehouses w
                          where w.tenant_id = v_me.tenant_id and w.id = v_wh) = 'STOCKIST' then 'DEPOT'
                   else 'WAREHOUSE'
              end;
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
    'settlements', case when v_kind is not null then '["BANK_TRANSFER","MONVELO"]'::jsonb else '["MONVELO"]'::jsonb end,
    'items', v_items);
end;
$function$;

-- ── 9. the realtime nudge ───────────────────────────────────────────────
-- A row here says only "a trade order, a payment, a release or the stock
-- changed in this tenant": the app reads again through its RPCs. No order,
-- person, amount or phone is carried. Pruned after a day.
create table public.trade_live_signals (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete restrict,
  source      text not null check (source in ('ORDER', 'PAYMENT', 'RELEASE', 'FULFILMENT', 'STOCK', 'COB')),
  created_at  timestamptz not null default now(),
  unique (tenant_id, id)
);
create index trade_live_signals_tenant_idx on public.trade_live_signals (tenant_id, created_at);
create index trade_live_signals_created_idx on public.trade_live_signals (created_at);
alter table public.trade_live_signals enable row level security;

-- the tenants whose trade desks the caller may hear: ACTIVE staff and STOCKISTs, never shop owners or POS agents
create function public.my_trade_desk_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.tenant_id from public.tenant_users tu
   where tu.profile_id = (select auth.uid())
     and tu.status = 'ACTIVE'
     and tu.role not in ('RETAIL_SHOP_OWNER', 'POS_AGENT');
$$;
revoke all on function public.my_trade_desk_tenant_ids() from public, anon;
grant execute on function public.my_trade_desk_tenant_ids() to authenticated;

create policy trade_live_signals_select_desk on public.trade_live_signals
  for select to authenticated
  using (tenant_id in (select public.my_trade_desk_tenant_ids()));
comment on table public.trade_live_signals is
  'B8d: data-free realtime nudges for the trade desks (Finance, the LM, the STOCKIST): only the tenant and the kind of change. Written by triggers; pruned daily.';
alter publication supabase_realtime add table public.trade_live_signals;

create function public.trade_live_signal()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tenant uuid := new.tenant_id;
begin
  if tg_table_name = 'orders' then
    if new.channel <> 'FIELD_SALES' or (tg_op = 'UPDATE' and new.status = old.status) then
      return null;
    end if;
  elsif tg_table_name = 'trade_fulfilments' and tg_op = 'UPDATE' then
    -- nested: new.status exists only on these two tables
    if new.status = old.status then
      return null;
    end if;
  end if;
  insert into public.trade_live_signals (tenant_id, source)
  values (v_tenant, case tg_table_name
                      when 'orders' then 'ORDER'
                      when 'trade_payment_clearances' then 'PAYMENT'
                      when 'trade_stock_releases' then 'RELEASE'
                      when 'trade_fulfilments' then 'FULFILMENT'
                      when 'stock_movements' then 'STOCK'
                      else 'COB'
                    end);
  return null;
end;
$$;
revoke all on function public.trade_live_signal() from public, anon, authenticated, service_role;
create trigger orders_trade_live_signal after insert or update of status on public.orders
  for each row execute function public.trade_live_signal();
create trigger trade_payment_clearances_live_signal after insert on public.trade_payment_clearances
  for each row execute function public.trade_live_signal();
create trigger trade_stock_releases_live_signal after insert on public.trade_stock_releases
  for each row execute function public.trade_live_signal();
create trigger trade_fulfilments_live_signal after insert or update of status on public.trade_fulfilments
  for each row execute function public.trade_live_signal();
create trigger stock_movements_live_signal after insert on public.stock_movements
  for each row execute function public.trade_live_signal();

create function public.prune_trade_live_signals()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with d as (delete from public.trade_live_signals where created_at < now() - interval '1 day' returning 1)
  select count(*)::integer from d;
$$;
revoke all on function public.prune_trade_live_signals() from public, anon, authenticated, service_role;
select cron.schedule('prune-trade-live-signals', '40 0 * * *', $$select public.prune_trade_live_signals()$$);

-- ── 10. the LM's live stockist inventory ────────────────────────────────
-- one order as the LM's release list shows it (internal); never a phone
create function public.depot_release_row(p_order public.orders, p_me public.tenant_users)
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
    'territory', t.territory_name,
    'depot', w.name,
    'warehouse_id', w.id,
    'total_amount', p_order.total_amount,
    'units', (select coalesce(sum(i.qty), 0) from public.order_items i
               where i.tenant_id = p_order.tenant_id and i.order_id = p_order.id),
    'placed_at', p_order.created_at,
    'stage', public.trade_depot_stage(p_order),
    'cleared_at', c.cleared_at,
    'transfer_reference', c.transfer_reference,
    'can_release', coalesce(p_me.role = 'LOGISTICS_MANAGER'
                   and public.trade_depot_stage(p_order) = 'AWAITING_RELEASE'
                   and p_me.profile_id is distinct from p_order.placed_by
                   and p_me.profile_id is distinct from p_order.teafair_agent_id
                   and p_me.profile_id is distinct from p_order.agent_id
                   and (public.stockist_active_sla(p_order.tenant_id, w.id)).id is not null, false))
  from public.retail_shops s
  join public.warehouses w on w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
  left join public.territories t on t.tenant_id = p_order.tenant_id and t.id = p_order.territory_id
  left join public.trade_payment_clearances c on c.tenant_id = p_order.tenant_id and c.order_id = p_order.id
  where s.id = p_order.retail_shop_id;
$$;
revoke all on function public.depot_release_row(public.orders, public.tenant_users) from public, anon, authenticated, service_role;

create function public.get_stockist_inventory()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users :=
    public.assert_tenant_role(array['LOGISTICS_MANAGER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
begin
  return jsonb_build_object(
    'can_release', v_me.role = 'LOGISTICS_MANAGER',
    'to_release', coalesce((
      select jsonb_agg(r.row order by r.at) from (
        select public.depot_release_row(o, v_me) as row, o.created_at as at
          from public.orders o
          join public.warehouses w on w.tenant_id = o.tenant_id and w.id = o.fulfilment_warehouse_id
         where o.tenant_id = v_me.tenant_id and w.kind = 'STOCKIST'
           and o.channel = 'FIELD_SALES' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)
           and public.trade_depot_stage(o) <> 'NEW'
         order by o.created_at limit 50) r), '[]'::jsonb),
    'depots', coalesce((
      select jsonb_agg(d.row order by d.name) from (
        select w.name, jsonb_build_object(
                 'warehouse_id', w.id,
                 'name', w.name,
                 'territory', t.territory_name,
                 'stockist', pr.full_name,
                 'stockist_active', public.trade_depot_stockist(w.tenant_id, w.id) is not null,
                 'sla', (select jsonb_build_object('sla_id', s.id, 'starts_on', s.starts_on,
                                                   'shrinkage_tolerance_bps', s.shrinkage_tolerance_bps,
                                                   'handling_fee_kind', s.handling_fee_kind,
                                                   'handling_fee_per_unit', s.handling_fee_per_unit,
                                                   'handling_fee_bps', s.handling_fee_bps)
                           from public.stockist_slas s
                          where s.tenant_id = w.tenant_id and s.warehouse_id = w.id and s.status = 'ACTIVE'),
                 'items', coalesce((
                   select jsonb_agg(jsonb_build_object(
                            'sku_code', x.sku_code, 'product_name', x.product_name, 'size_label', x.size_label,
                            'on_hand', x.on_hand, 'reserved', x.reserved, 'available', x.on_hand - x.reserved,
                            'in_transit', x.in_transit, 'unit_value', x.unit_value,
                            'stock_value', round(x.on_hand * x.unit_value, 2),
                            'last_movement_at', x.last_movement_at)
                          order by x.product_name, x.sku_code)
                     from (
                       select b.sku_code, p.product_name, p.size_label, p.wholesale_price as unit_value,
                              sum(b.quantity) as on_hand, sum(b.quantity_reserved) as reserved,
                              (select coalesce(sum(m.quantity), 0) from public.stock_movements m
                                 join public.trade_fulfilments f on f.order_id = m.order_id and f.status = 'IN_TRANSIT'
                                where m.tenant_id = w.tenant_id and m.warehouse_id = w.id
                                  and m.sku_code = b.sku_code and m.kind = 'SALE_DISPATCH') as in_transit,
                              (select max(m.created_at) from public.stock_movements m
                                where m.tenant_id = w.tenant_id and m.sku_code = b.sku_code
                                  and (m.warehouse_id = w.id or m.to_warehouse_id = w.id)) as last_movement_at
                         from public.inventory_batches b
                         join public.central_products p on p.tenant_id = b.tenant_id and p.sku_code = b.sku_code
                        where b.tenant_id = w.tenant_id and b.warehouse_id = w.id
                        group by b.sku_code, p.product_name, p.size_label, p.wholesale_price) x), '[]'::jsonb)
               ) as row
          from public.warehouses w
          left join public.territories t on t.tenant_id = w.tenant_id and t.id = w.territory_id
          left join public.profiles pr on pr.id = w.manager_id
         where w.tenant_id = v_me.tenant_id and w.kind = 'STOCKIST') d), '[]'::jsonb));
end;
$$;
revoke all on function public.get_stockist_inventory() from public, anon;
grant execute on function public.get_stockist_inventory() to authenticated;

-- ── 11. the daily close-of-business reconciliation ──────────────────────
create table public.daily_stock_reconciliations (
  id                       uuid primary key default gen_random_uuid(),
  tenant_id                uuid not null references public.tenants (id) on delete restrict,
  warehouse_id             uuid not null,
  business_date            date not null,
  sla_id                   uuid,
  status                   text not null check (status in ('MATCHED', 'VARIANCE_DETECTED')),
  provisional              boolean not null,
  opening_units            numeric(14,3) not null,
  inbound_units            numeric(14,3) not null,
  closing_units            numeric(14,3) not null,
  net_outbound_units       numeric(14,3) not null,
  dispatched_units         numeric(14,3) not null,
  delivered_units          numeric(14,3) not null,
  in_transit_units         numeric(14,3) not null,
  reserved_units           numeric(14,3) not null,
  transfers_out_units      numeric(14,3) not null,
  shrinkage_units          numeric(14,3) not null,
  shrinkage_value          numeric(15,2) not null,
  shrinkage_tolerance_units numeric(14,3) not null,
  unapproved_units         numeric(14,3) not null,
  released_units           numeric(14,3) not null,
  dispatched_value         numeric(15,2) not null,
  cleared_credit           numeric(15,2) not null,
  credit_variance          numeric(15,2) not null,
  cleared_credits_today    numeric(15,2) not null,
  awaiting_dispatch_value  numeric(15,2) not null,
  handling_fees            numeric(15,2) not null,
  variances                text[] not null default '{}',
  computed_at              timestamptz not null default now(),
  computed_by              uuid references public.profiles (id) on delete restrict,
  signed_off_by            uuid references public.profiles (id) on delete restrict,
  signed_off_at            timestamptz,
  sign_off_note            text check (sign_off_note is null or length(sign_off_note) <= 1000),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, warehouse_id, business_date),
  foreign key (tenant_id, warehouse_id) references public.warehouses (tenant_id, id) on delete restrict,
  foreign key (tenant_id, sla_id) references public.stockist_slas (tenant_id, id) on delete restrict,
  constraint daily_stock_reconciliations_status check ((status = 'MATCHED') = (cardinality(variances) = 0)),
  constraint daily_stock_reconciliations_signed check ((signed_off_at is null) = (signed_off_by is null))
);
create index daily_stock_reconciliations_date_idx on public.daily_stock_reconciliations (tenant_id, business_date desc);
create index daily_stock_reconciliations_sla_idx on public.daily_stock_reconciliations (tenant_id, sla_id);
create index daily_stock_reconciliations_computed_by_idx on public.daily_stock_reconciliations (computed_by) where computed_by is not null;
create index daily_stock_reconciliations_signed_off_by_idx on public.daily_stock_reconciliations (signed_off_by) where signed_off_by is not null;
create trigger daily_stock_reconciliations_set_updated_at before update on public.daily_stock_reconciliations
  for each row execute function public.set_updated_at();
alter table public.daily_stock_reconciliations enable row level security;

create table public.daily_stock_reconciliation_lines (
  reconciliation_id   uuid not null,
  tenant_id           uuid not null references public.tenants (id) on delete restrict,
  sku_code            text not null,
  unit_value          numeric(15,2) not null,
  opening_units       numeric(14,3) not null,
  inbound_units       numeric(14,3) not null,
  closing_units       numeric(14,3) not null,
  net_outbound_units  numeric(14,3) not null,
  dispatched_units    numeric(14,3) not null,
  delivered_units     numeric(14,3) not null,
  in_transit_units    numeric(14,3) not null,
  reserved_units      numeric(14,3) not null,
  transfers_out_units numeric(14,3) not null,
  shrinkage_units     numeric(14,3) not null,
  unapproved_units    numeric(14,3) not null,
  primary key (reconciliation_id, sku_code),
  foreign key (tenant_id, reconciliation_id) references public.daily_stock_reconciliations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, sku_code) references public.central_products (tenant_id, sku_code) on delete restrict
);
create index daily_stock_reconciliation_lines_tenant_idx on public.daily_stock_reconciliation_lines (tenant_id, reconciliation_id);
create index daily_stock_reconciliation_lines_sku_idx on public.daily_stock_reconciliation_lines (tenant_id, sku_code);
alter table public.daily_stock_reconciliation_lines enable row level security;

-- the tenants where the caller reads the reconciliation: ACTIVE LM, FINANCE_OFFICER or TENANT_ADMIN
create function public.my_cob_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.tenant_id from public.tenant_users tu
   where tu.profile_id = (select auth.uid())
     and tu.status = 'ACTIVE'
     and tu.role in ('LOGISTICS_MANAGER', 'FINANCE_OFFICER', 'TENANT_ADMIN');
$$;
revoke all on function public.my_cob_tenant_ids() from public, anon;
grant execute on function public.my_cob_tenant_ids() to authenticated;

create policy daily_stock_reconciliations_select_cob on public.daily_stock_reconciliations
  for select to authenticated
  using (tenant_id in (select public.my_cob_tenant_ids()));
create policy daily_stock_reconciliation_lines_select_cob on public.daily_stock_reconciliation_lines
  for select to authenticated
  using (tenant_id in (select public.my_cob_tenant_ids()));
comment on table public.daily_stock_reconciliations is
  'B8d: one depot''s close-of-business reconciliation for a Lagos business day: consignment stock movement against the LM''s releases and Finance''s cleared credits. Recomputed until signed off by the LM; read by the LM, Finance and the TENANT_ADMIN.';

-- a movement's signed effect on one warehouse's on-hand stock (internal)
create function public.stock_movement_effect(p_m public.stock_movements, p_warehouse uuid)
returns numeric
language sql
immutable
set search_path = public, pg_temp
as $$
  select case p_m.kind
           when 'RECEIPT' then case when p_m.warehouse_id = p_warehouse then p_m.quantity else 0 end
           when 'ORDER_RETURN' then case when p_m.warehouse_id = p_warehouse then p_m.quantity else 0 end
           when 'ADJUSTMENT' then case when p_m.warehouse_id = p_warehouse then p_m.quantity else 0 end
           when 'SALE_DISPATCH' then case when p_m.warehouse_id = p_warehouse then -p_m.quantity else 0 end
           when 'TRANSFER' then (case when p_m.to_warehouse_id = p_warehouse then p_m.quantity else 0 end)
                                - (case when p_m.warehouse_id = p_warehouse then p_m.quantity else 0 end)
           else 0
         end;
$$;
revoke all on function public.stock_movement_effect(public.stock_movements, uuid) from public, anon, authenticated, service_role;

-- compute (or recompute) one depot's day; a signed-off day is kept as it is (internal)
create function public.stockist_cob_compute(p_tenant uuid, p_warehouse uuid, p_date date, p_actor uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_start   timestamptz := p_date::timestamp at time zone 'Africa/Lagos';
  v_end     timestamptz := (p_date + 1)::timestamp at time zone 'Africa/Lagos';
  v_cut     timestamptz;
  v_prov    boolean;
  v_sla     public.stockist_slas;
  v_row     public.daily_stock_reconciliations;
  v_id      uuid;
  v_t       record;
  v_money   record;
  v_vars    text[] := '{}';
  v_tol     numeric(14,3);
begin
  select * into v_row from public.daily_stock_reconciliations r
   where r.tenant_id = p_tenant and r.warehouse_id = p_warehouse and r.business_date = p_date
     for update;
  if v_row.signed_off_at is not null then
    return v_row.id;
  end if;
  v_prov := now() < v_end;
  -- the wall clock, not the transaction start: a movement written earlier in this transaction is in the day
  v_cut := least(v_end, clock_timestamp());
  v_sla := public.stockist_active_sla(p_tenant, p_warehouse);

  create temp table if not exists cob_lines (
    sku_code text primary key, unit_value numeric, opening numeric, inbound numeric, closing numeric,
    net_out numeric, dispatched numeric, delivered numeric, in_transit numeric, reserved numeric,
    transfers_out numeric, shrinkage numeric, unapproved numeric) on commit drop;
  truncate cob_lines;

  insert into cob_lines
  select k.sku_code, p.wholesale_price,
         0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
    from (select b.sku_code from public.inventory_batches b where b.tenant_id = p_tenant and b.warehouse_id = p_warehouse
          union
          select m.sku_code from public.stock_movements m
           where m.tenant_id = p_tenant and (m.warehouse_id = p_warehouse or m.to_warehouse_id = p_warehouse)
             and m.created_at >= v_start) k
    join public.central_products p on p.tenant_id = p_tenant and p.sku_code = k.sku_code;

  -- closing: today's on-hand less every movement after the cut; opening: closing less the day's movements
  update cob_lines l set
    closing = coalesce((select sum(b.quantity) from public.inventory_batches b
                         where b.tenant_id = p_tenant and b.warehouse_id = p_warehouse and b.sku_code = l.sku_code), 0)
              - coalesce((select sum(public.stock_movement_effect(m, p_warehouse)) from public.stock_movements m
                           where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.created_at >= v_cut
                             and (m.warehouse_id = p_warehouse or m.to_warehouse_id = p_warehouse)), 0)
   where true;  -- pg-safeupdate (PostgREST) refuses an UPDATE without WHERE
  update cob_lines l set
    inbound = coalesce((select sum(case
                                     when m.kind in ('RECEIPT', 'ORDER_RETURN') then m.quantity
                                     when m.kind = 'TRANSFER' and m.to_warehouse_id = p_warehouse then m.quantity
                                     when m.kind = 'ADJUSTMENT' and m.quantity > 0 then m.quantity
                                     else 0 end)
                          from public.stock_movements m
                         where m.tenant_id = p_tenant and m.sku_code = l.sku_code
                           and m.created_at >= v_start and m.created_at < v_cut
                           and (m.warehouse_id = p_warehouse or m.to_warehouse_id = p_warehouse)), 0),
    transfers_out = coalesce((select sum(m.quantity) from public.stock_movements m
                               where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'TRANSFER'
                                 and m.warehouse_id = p_warehouse
                                 and m.created_at >= v_start and m.created_at < v_cut), 0),
    shrinkage = coalesce((select -sum(m.quantity) from public.stock_movements m
                           where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'ADJUSTMENT'
                             and m.quantity < 0 and m.warehouse_id = p_warehouse
                             and m.created_at >= v_start and m.created_at < v_cut), 0),
    dispatched = coalesce((select sum(m.quantity) from public.stock_movements m
                            where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'SALE_DISPATCH'
                              and m.warehouse_id = p_warehouse
                              and m.created_at >= v_start and m.created_at < v_cut), 0),
    delivered = coalesce((select sum(m.quantity) from public.stock_movements m
                           join public.trade_fulfilments f on f.order_id = m.order_id and f.status = 'DELIVERED'
                          where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'SALE_DISPATCH'
                            and m.warehouse_id = p_warehouse
                            and m.created_at >= v_start and m.created_at < v_cut), 0),
    in_transit = coalesce((select sum(m.quantity) from public.stock_movements m
                            join public.trade_fulfilments f on f.order_id = m.order_id and f.status = 'IN_TRANSIT'
                           where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'SALE_DISPATCH'
                             and m.warehouse_id = p_warehouse
                             and m.created_at >= v_start and m.created_at < v_cut), 0),
    -- a dispatch that skipped either gate (the trigger prevents it; a backstop for old or hand-made rows)
    unapproved = coalesce((select sum(m.quantity) from public.stock_movements m
                            where m.tenant_id = p_tenant and m.sku_code = l.sku_code and m.kind = 'SALE_DISPATCH'
                              and m.warehouse_id = p_warehouse
                              and m.created_at >= v_start and m.created_at < v_cut
                              and not (public.trade_payment_cleared(p_tenant, m.order_id)
                                       and public.trade_stock_released(p_tenant, m.order_id))), 0),
    -- held for orders at the cut
    reserved = coalesce((select sum(r.quantity) from public.stock_reservations r
                          where r.tenant_id = p_tenant and r.warehouse_id = p_warehouse and r.sku_code = l.sku_code
                            and r.created_at < v_cut and (r.closed_at is null or r.closed_at >= v_cut)), 0)
   where true;  -- pg-safeupdate (PostgREST) refuses an UPDATE without WHERE
  update cob_lines l set
    opening = l.closing - coalesce((select sum(public.stock_movement_effect(m, p_warehouse)) from public.stock_movements m
                                     where m.tenant_id = p_tenant and m.sku_code = l.sku_code
                                       and m.created_at >= v_start and m.created_at < v_cut
                                       and (m.warehouse_id = p_warehouse or m.to_warehouse_id = p_warehouse)), 0)
   where true;  -- pg-safeupdate (PostgREST) refuses an UPDATE without WHERE
  update cob_lines l set net_out = l.opening + l.inbound - l.closing
   where true;  -- pg-safeupdate (PostgREST) refuses an UPDATE without WHERE

  select coalesce(sum(opening), 0) as opening, coalesce(sum(inbound), 0) as inbound, coalesce(sum(closing), 0) as closing,
         coalesce(sum(net_out), 0) as net_out, coalesce(sum(dispatched), 0) as dispatched,
         coalesce(sum(delivered), 0) as delivered, coalesce(sum(in_transit), 0) as in_transit,
         coalesce(sum(reserved), 0) as reserved, coalesce(sum(transfers_out), 0) as transfers_out,
         coalesce(sum(shrinkage), 0) as shrinkage, coalesce(sum(round(shrinkage * unit_value, 2)), 0) as shrinkage_value,
         coalesce(sum(unapproved), 0) as unapproved
    into v_t from cob_lines;

  -- money: the orders dispatched from the depot in the day, against Finance's clearances (or a settled payment)
  select
    coalesce((select sum(o.total_amount) from public.orders o
               where o.tenant_id = p_tenant and o.id in (
                 select m.order_id from public.stock_movements m
                  where m.tenant_id = p_tenant and m.kind = 'SALE_DISPATCH' and m.warehouse_id = p_warehouse
                    and m.created_at >= v_start and m.created_at < v_cut)), 0) as dispatched_value,
    coalesce((select sum(coalesce(c.amount,
                                  (select sum(p.amount) from public.payments p
                                    where p.tenant_id = o.tenant_id and p.order_id = o.id and p.payment_status = 'SUCCESS'
                                      and not public.payment_for_monvelo(p)), 0))
               from public.orders o
               left join public.trade_payment_clearances c on c.tenant_id = o.tenant_id and c.order_id = o.id
               where o.tenant_id = p_tenant and o.id in (
                 select m.order_id from public.stock_movements m
                  where m.tenant_id = p_tenant and m.kind = 'SALE_DISPATCH' and m.warehouse_id = p_warehouse
                    and m.created_at >= v_start and m.created_at < v_cut)), 0) as cleared_credit,
    coalesce((select sum(c.amount) from public.trade_payment_clearances c
               join public.orders o on o.tenant_id = c.tenant_id and o.id = c.order_id
              where c.tenant_id = p_tenant and o.fulfilment_warehouse_id = p_warehouse
                and c.cleared_at >= v_start and c.cleared_at < v_cut), 0) as cleared_today,
    coalesce((select sum(i.qty) from public.trade_stock_releases r
               join public.order_items i on i.tenant_id = r.tenant_id and i.order_id = r.order_id
              where r.tenant_id = p_tenant and r.warehouse_id = p_warehouse
                and r.logistics_approved_at >= v_start and r.logistics_approved_at < v_cut), 0) as released_units,
    -- paid and released, but not yet out of the depot at the cut
    coalesce((select sum(o.total_amount) from public.orders o
               join public.trade_stock_releases r on r.tenant_id = o.tenant_id and r.order_id = o.id
              where o.tenant_id = p_tenant and o.fulfilment_warehouse_id = p_warehouse
                and r.logistics_approved_at < v_cut and o.status not in ('CANCELLED', 'REFUNDED')
                and not exists (select 1 from public.stock_movements m
                                 where m.tenant_id = p_tenant and m.order_id = o.id and m.kind = 'SALE_DISPATCH'
                                   and m.created_at < v_cut)), 0) as awaiting_value,
    coalesce((select sum(h.fee_amount) from public.stockist_handling_fees h
               where h.tenant_id = p_tenant and h.warehouse_id = p_warehouse
                 and h.earned_at >= v_start and h.earned_at < v_cut), 0) as fees
    into v_money;

  v_tol := round(v_t.opening * coalesce(v_sla.shrinkage_tolerance_bps, 0) / 10000.0, 3);
  if v_sla.id is null then
    v_vars := v_vars || 'NO_ACTIVE_SLA'::text;
  end if;
  if v_t.unapproved > 0 then
    v_vars := v_vars || 'UNAPPROVED_RELEASE'::text;
  end if;
  -- per product: a loss on one SKU is not hidden by the volume of the others
  if exists (select 1 from cob_lines l
              where l.shrinkage > round(l.opening * coalesce(v_sla.shrinkage_tolerance_bps, 0) / 10000.0, 3)) then
    v_vars := v_vars || 'SHRINKAGE_OVER_TOLERANCE'::text;
  end if;
  if v_money.cleared_credit < v_money.dispatched_value then
    v_vars := v_vars || 'CREDIT_SHORTFALL'::text;
  elsif v_money.cleared_credit > v_money.dispatched_value then
    v_vars := v_vars || 'CREDIT_SURPLUS'::text;
  end if;

  insert into public.daily_stock_reconciliations as r (
    tenant_id, warehouse_id, business_date, sla_id, status, provisional,
    opening_units, inbound_units, closing_units, net_outbound_units, dispatched_units, delivered_units,
    in_transit_units, reserved_units, transfers_out_units, shrinkage_units, shrinkage_value,
    shrinkage_tolerance_units, unapproved_units, released_units, dispatched_value, cleared_credit,
    credit_variance, cleared_credits_today, awaiting_dispatch_value, handling_fees, variances,
    computed_at, computed_by)
  values (p_tenant, p_warehouse, p_date, v_sla.id,
          case when cardinality(v_vars) = 0 then 'MATCHED' else 'VARIANCE_DETECTED' end, v_prov,
          v_t.opening, v_t.inbound, v_t.closing, v_t.net_out, v_t.dispatched, v_t.delivered,
          v_t.in_transit, v_t.reserved, v_t.transfers_out, v_t.shrinkage, v_t.shrinkage_value,
          v_tol, v_t.unapproved, v_money.released_units, v_money.dispatched_value, v_money.cleared_credit,
          v_money.cleared_credit - v_money.dispatched_value, v_money.cleared_today, v_money.awaiting_value,
          v_money.fees, v_vars, now(), p_actor)
  on conflict (tenant_id, warehouse_id, business_date) do update set
    sla_id = excluded.sla_id, status = excluded.status, provisional = excluded.provisional,
    opening_units = excluded.opening_units, inbound_units = excluded.inbound_units,
    closing_units = excluded.closing_units, net_outbound_units = excluded.net_outbound_units,
    dispatched_units = excluded.dispatched_units, delivered_units = excluded.delivered_units,
    in_transit_units = excluded.in_transit_units, reserved_units = excluded.reserved_units,
    transfers_out_units = excluded.transfers_out_units, shrinkage_units = excluded.shrinkage_units,
    shrinkage_value = excluded.shrinkage_value, shrinkage_tolerance_units = excluded.shrinkage_tolerance_units,
    unapproved_units = excluded.unapproved_units, released_units = excluded.released_units,
    dispatched_value = excluded.dispatched_value, cleared_credit = excluded.cleared_credit,
    credit_variance = excluded.credit_variance, cleared_credits_today = excluded.cleared_credits_today,
    awaiting_dispatch_value = excluded.awaiting_dispatch_value, handling_fees = excluded.handling_fees,
    variances = excluded.variances, computed_at = excluded.computed_at, computed_by = excluded.computed_by
  returning r.id into v_id;

  delete from public.daily_stock_reconciliation_lines where reconciliation_id = v_id;
  insert into public.daily_stock_reconciliation_lines (
    reconciliation_id, tenant_id, sku_code, unit_value, opening_units, inbound_units, closing_units,
    net_outbound_units, dispatched_units, delivered_units, in_transit_units, reserved_units,
    transfers_out_units, shrinkage_units, unapproved_units)
  select v_id, p_tenant, l.sku_code, l.unit_value, l.opening, l.inbound, l.closing, l.net_out, l.dispatched,
         l.delivered, l.in_transit, l.reserved, l.transfers_out, l.shrinkage, l.unapproved
    from cob_lines l;
  insert into public.trade_live_signals (tenant_id, source) values (p_tenant, 'COB');
  return v_id;
end;
$$;
revoke all on function public.stockist_cob_compute(uuid, uuid, date, uuid) from public, anon, authenticated, service_role;

create function public.run_daily_stockist_cob_reconciliation(p_idempotency_key uuid, p_business_date date)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_wh    uuid;
  v_ids   uuid[] := '{}';
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'run_daily_stockist_cob_reconciliation',
    jsonb_build_object('business_date', p_business_date));
  if v_prior is not null then
    return v_prior;
  end if;
  if p_business_date is null or p_business_date > v_today or p_business_date < v_today - 60 then
    raise exception 'reconcile a Lagos business day from the last 60 days, today included' using errcode = 'P0001';
  end if;

  for v_wh in
    select w.id from public.warehouses w where w.tenant_id = v_me.tenant_id and w.kind = 'STOCKIST' order by w.id
  loop
    v_ids := v_ids || public.stockist_cob_compute(v_me.tenant_id, v_wh, p_business_date, v_me.profile_id);
  end loop;

  perform public.write_audit(v_me.tenant_id, 'run_daily_stockist_cob_reconciliation', 'daily_stock_reconciliations',
    p_business_date::text, null,
    jsonb_build_object('business_date', p_business_date, 'depots', cardinality(v_ids),
                       'variances', (select count(*) from public.daily_stock_reconciliations r
                                      where r.id = any(v_ids) and r.status = 'VARIANCE_DETECTED')),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'business_date', p_business_date,
    'provisional', p_business_date = v_today,
    'reconciliations', coalesce((select jsonb_agg(jsonb_build_object('reconciliation_id', r.id,
                                                                    'warehouse_id', r.warehouse_id,
                                                                    'status', r.status,
                                                                    'signed_off', r.signed_off_at is not null)
                                                  order by r.warehouse_id)
                                   from public.daily_stock_reconciliations r where r.id = any(v_ids)), '[]'::jsonb)));
end;
$$;
revoke all on function public.run_daily_stockist_cob_reconciliation(uuid, date) from public, anon;
grant execute on function public.run_daily_stockist_cob_reconciliation(uuid, date) to authenticated;

create function public.sign_off_stockist_cob(p_idempotency_key uuid, p_reconciliation_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['LOGISTICS_MANAGER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
  v_row   public.daily_stock_reconciliations;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'sign_off_stockist_cob',
    jsonb_build_object('reconciliation_id', p_reconciliation_id, 'note', v_note));
  if v_prior is not null then
    return v_prior;
  end if;
  select * into v_row from public.daily_stock_reconciliations r
   where r.id = p_reconciliation_id and r.tenant_id = v_me.tenant_id
     for update;
  if not found then
    raise exception 'reconciliation not found' using errcode = 'P0001';
  end if;
  if v_row.signed_off_at is not null then
    raise exception 'this day is already signed off' using errcode = 'P0001';
  end if;
  if v_row.provisional then
    raise exception 'the business day has not closed yet; run the reconciliation again after close of business'
      using errcode = 'P0001';
  end if;
  if v_row.status = 'VARIANCE_DETECTED' and (v_note is null or length(v_note) < 10) then
    raise exception 'explain the variance in a note of at least 10 characters' using errcode = 'P0001';
  end if;
  if length(v_note) > 1000 then
    raise exception 'the note is at most 1000 characters' using errcode = 'P0001';
  end if;

  update public.daily_stock_reconciliations
     set signed_off_by = v_me.profile_id, signed_off_at = now(), sign_off_note = v_note
   where id = v_row.id
  returning * into v_row;
  insert into public.trade_live_signals (tenant_id, source) values (v_row.tenant_id, 'COB');
  perform public.write_audit(v_me.tenant_id, 'sign_off_stockist_cob', 'daily_stock_reconciliations', v_row.id::text,
    jsonb_build_object('signed_off', false),
    jsonb_build_object('signed_off', true, 'status', v_row.status, 'business_date', v_row.business_date,
                       'warehouse_id', v_row.warehouse_id, 'noted', v_note is not null),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'reconciliation_id', v_row.id, 'signed_off_at', v_row.signed_off_at, 'status', v_row.status));
end;
$$;
revoke all on function public.sign_off_stockist_cob(uuid, uuid, text) from public, anon;
grant execute on function public.sign_off_stockist_cob(uuid, uuid, text) to authenticated;

-- the reconciliation for one Lagos day (default yesterday), and the last 14 days' status
create function public.get_stockist_cob(p_business_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me   public.tenant_users :=
    public.assert_tenant_role(array['LOGISTICS_MANAGER', 'FINANCE_OFFICER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_date date := coalesce(p_business_date, (now() at time zone 'Africa/Lagos')::date - 1);
begin
  if v_date > v_today or v_date < v_today - 60 then
    raise exception 'choose a Lagos business day from the last 60 days' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'business_date', v_date,
    'today', v_today,
    'can_run', v_me.role = 'LOGISTICS_MANAGER',
    'depots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'warehouse_id', w.id,
               'name', w.name,
               'stockist', pr.full_name,
               'reconciliation', case when r.id is null then null else jsonb_build_object(
                 'reconciliation_id', r.id, 'status', r.status, 'provisional', r.provisional,
                 'opening_units', r.opening_units, 'inbound_units', r.inbound_units,
                 'closing_units', r.closing_units, 'net_outbound_units', r.net_outbound_units,
                 'dispatched_units', r.dispatched_units, 'delivered_units', r.delivered_units,
                 'in_transit_units', r.in_transit_units, 'reserved_units', r.reserved_units,
                 'transfers_out_units', r.transfers_out_units, 'shrinkage_units', r.shrinkage_units,
                 'shrinkage_value', r.shrinkage_value, 'shrinkage_tolerance_units', r.shrinkage_tolerance_units,
                 'unapproved_units', r.unapproved_units, 'released_units', r.released_units,
                 'dispatched_value', r.dispatched_value, 'cleared_credit', r.cleared_credit,
                 'credit_variance', r.credit_variance, 'cleared_credits_today', r.cleared_credits_today,
                 'awaiting_dispatch_value', r.awaiting_dispatch_value, 'handling_fees', r.handling_fees,
                 'variances', to_jsonb(r.variances), 'computed_at', r.computed_at,
                 'signed_off_at', r.signed_off_at, 'signed_off_by', so.full_name, 'sign_off_note', r.sign_off_note,
                 'can_sign_off', v_me.role = 'LOGISTICS_MANAGER' and r.signed_off_at is null and not r.provisional,
                 'lines', coalesce((select jsonb_agg(jsonb_build_object(
                                             'sku_code', l.sku_code, 'product_name', p.product_name,
                                             'size_label', p.size_label, 'unit_value', l.unit_value,
                                             'opening_units', l.opening_units, 'inbound_units', l.inbound_units,
                                             'closing_units', l.closing_units, 'net_outbound_units', l.net_outbound_units,
                                             'dispatched_units', l.dispatched_units, 'delivered_units', l.delivered_units,
                                             'in_transit_units', l.in_transit_units, 'reserved_units', l.reserved_units,
                                             'transfers_out_units', l.transfers_out_units,
                                             'shrinkage_units', l.shrinkage_units, 'unapproved_units', l.unapproved_units)
                                           order by p.product_name, l.sku_code)
                                      from public.daily_stock_reconciliation_lines l
                                      left join public.central_products p on p.tenant_id = l.tenant_id and p.sku_code = l.sku_code
                                     where l.tenant_id = r.tenant_id and l.reconciliation_id = r.id), '[]'::jsonb)) end)
             order by w.name)
        from public.warehouses w
        left join public.profiles pr on pr.id = w.manager_id
        left join public.daily_stock_reconciliations r
               on r.tenant_id = w.tenant_id and r.warehouse_id = w.id and r.business_date = v_date
        left join public.profiles so on so.id = r.signed_off_by
       where w.tenant_id = v_me.tenant_id and w.kind = 'STOCKIST'), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object('business_date', x.business_date, 'depots', x.depots,
                                          'variances', x.variances, 'signed_off', x.signed_off)
                       order by x.business_date desc)
        from (select r.business_date, count(*) as depots,
                     count(*) filter (where r.status = 'VARIANCE_DETECTED') as variances,
                     count(*) filter (where r.signed_off_at is not null) as signed_off
                from public.daily_stock_reconciliations r
               where r.tenant_id = v_me.tenant_id and r.business_date >= v_today - 14
               group by r.business_date) x), '[]'::jsonb));
end;
$$;
revoke all on function public.get_stockist_cob(date) from public, anon;
grant execute on function public.get_stockist_cob(date) to authenticated;

-- the nightly run: every tenant's depots, for the Lagos day just closed (cron, 00:20 Lagos)
create function public.stockist_cob_sweep()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_day   date := (now() at time zone 'Africa/Lagos')::date - 1;
  v_wh    record;
  v_count integer := 0;
begin
  for v_wh in
    select w.tenant_id, w.id from public.warehouses w where w.kind = 'STOCKIST' order by w.tenant_id, w.id
  loop
    perform public.stockist_cob_compute(v_wh.tenant_id, v_wh.id, v_day, null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.stockist_cob_sweep() from public, anon, authenticated, service_role;
select cron.schedule('stockist-cob-reconciliation', '20 23 * * *', $$select public.stockist_cob_sweep()$$);

-- the stockist's TRADE_STOCK_RELEASED notice is the inbox's delivery category (TRADE_%), as B8b's
