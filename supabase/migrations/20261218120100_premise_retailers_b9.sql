-- Slice B9 (user 2026-12-14): the zero-inventory premise-based retailer.
--
-- A DSA (or the DSA's DSM) registers a PREMISE_RETAILER at a premise in the
-- DSA's territory and pairs it with nearby verified retail shop owners. The
-- retailer books orders for its customers, paid first by bank transfer
-- (cleared by Finance), fulfilled one of three ways:
--
--   SHOP_PICKUP      a paired shop owner hands the goods over from their own
--                    shelf; on the collector's 6-digit code the owner earns a
--                    stock replacement credit (100% of the wholesale value)
--                    and a handling fee (tenant setting, default 100 a unit)
--   STOCKIST_PICKUP  the territory's depot (B8d's dual gate), collected there
--   DIRECT_DISPATCH  the depot, else the Central/Regional warehouse, delivered
--                    to the premise
--
-- Sales are attributed to the retailer, its DSA and the DSA's DSM; the
-- attribution and every credit stay PENDING (or are not written) until the
-- code is verified. User rulings (2026-12-14): POS_AGENT, not a new POS_OWNER;
-- territories only, no districts; the credit and fee above; pay first by
-- bank transfer. Monvelo is not offered for a premise order: Monvelo finances
-- an enrolled, consenting retail shop (A6), and a premise is not one.
-- Shop owners redeem their stock credit on their own next bank transfer
-- restock order: a full cover pays it; a part leaves Finance the rest.
--
-- Rules kept: SELECT-only RLS, idempotency-keyed SECURITY DEFINER writes, no
-- tenant id from a client, no phone in any read but the audited just-in-time
-- contact, and no monvelo_ or web_ table (A6 §15).

-- ── 1. the membership ───────────────────────────────────────────────────
alter table public.tenant_users
  add constraint tenant_users_premise_retailer_anchor
  check (role <> 'PREMISE_RETAILER'
         or (territory_id is not null and zone_id is null and area_id is null and reports_to_id is not null));

-- staff reads (B8b) never include a premise retailer: it reads through its own RPCs
create or replace function public.my_staff_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tu.tenant_id from public.tenant_users tu
   where tu.profile_id = (select auth.uid())
     and tu.status = 'ACTIVE'
     and tu.role not in ('STOCKIST', 'RETAIL_SHOP_OWNER', 'POS_AGENT', 'PREMISE_RETAILER');
$$;

-- ── 2. tenant settings (migration only, like the web commission) ─────────
alter table public.tenant_settings
  add column shop_pickup_handling_fee_per_unit numeric(15,2) not null default 100
    check (shop_pickup_handling_fee_per_unit >= 0),
  add column premise_retailer_commission_bps integer not null default 0
    check (premise_retailer_commission_bps between 0 and 10000),
  add column dsa_commission_bps integer not null default 0 check (dsa_commission_bps between 0 and 10000),
  add column dsm_commission_bps integer not null default 0 check (dsm_commission_bps between 0 and 10000);

-- ── 3. the premise and its DSA ──────────────────────────────────────────
create table public.dsa_premise_retailers (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete restrict,
  retailer_member_id  uuid not null,
  retailer_id         uuid not null references public.profiles (id) on delete restrict,
  dsa_member_id       uuid not null,
  dsa_id              uuid not null references public.profiles (id) on delete restrict,
  territory_id        uuid not null,
  premise_name        text not null check (length(btrim(premise_name)) between 2 and 120),
  premise_kind        text not null check (premise_kind in ('SHOP', 'MALL', 'SCHOOL', 'OFFICE', 'MARKET', 'HOSPITAL', 'OTHER')),
  address_text        text not null check (length(btrim(address_text)) between 5 and 300),
  status              text not null default 'ACTIVE' check (status in ('ACTIVE', 'ENDED')),
  assigned_by         uuid not null references public.profiles (id) on delete restrict,
  created_at          timestamptz not null default now(),
  ended_at            timestamptz,
  ended_by            uuid references public.profiles (id) on delete restrict,
  unique (tenant_id, id),
  foreign key (tenant_id, retailer_member_id) references public.tenant_users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, dsa_member_id) references public.tenant_users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, territory_id) references public.territories (tenant_id, id) on delete restrict,
  constraint dsa_premise_retailers_ended check ((status = 'ENDED') = (ended_at is not null))
);
create unique index dsa_premise_retailers_one_active on public.dsa_premise_retailers (tenant_id, retailer_member_id)
  where status = 'ACTIVE';
create index dsa_premise_retailers_dsa_idx on public.dsa_premise_retailers (tenant_id, dsa_member_id, status);
create index dsa_premise_retailers_retailer_idx on public.dsa_premise_retailers (retailer_id);
create index dsa_premise_retailers_dsa_profile_idx on public.dsa_premise_retailers (dsa_id);
create index dsa_premise_retailers_territory_idx on public.dsa_premise_retailers (tenant_id, territory_id);
create index dsa_premise_retailers_assigned_by_idx on public.dsa_premise_retailers (assigned_by);
create index dsa_premise_retailers_ended_by_idx on public.dsa_premise_retailers (ended_by) where ended_by is not null;
alter table public.dsa_premise_retailers enable row level security;
create policy dsa_premise_retailers_select on public.dsa_premise_retailers
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()) or retailer_id = (select auth.uid()));
comment on table public.dsa_premise_retailers is
  'B9: a premise retailer''s premise and its supervising DSA (one ACTIVE row per retailer; a reassignment ends it and starts another). No phone.';

create table public.retailer_shop_pairings (
  id                  uuid primary key default gen_random_uuid(),
  tenant_id           uuid not null references public.tenants (id) on delete restrict,
  retailer_member_id  uuid not null,
  retailer_id         uuid not null references public.profiles (id) on delete restrict,
  retail_shop_id      uuid not null references public.retail_shops (id) on delete restrict,
  territory_id        uuid not null,
  status              text not null default 'ACTIVE' check (status in ('ACTIVE', 'ENDED')),
  paired_by           uuid not null references public.profiles (id) on delete restrict,
  paired_at           timestamptz not null default now(),
  ended_by            uuid references public.profiles (id) on delete restrict,
  ended_at            timestamptz,
  end_reason          text check (end_reason is null or length(btrim(end_reason)) between 10 and 300),
  unique (tenant_id, id),
  foreign key (tenant_id, retailer_member_id) references public.tenant_users (tenant_id, id) on delete restrict,
  foreign key (tenant_id, territory_id) references public.territories (tenant_id, id) on delete restrict,
  constraint retailer_shop_pairings_ended check ((status = 'ENDED') = (ended_at is not null and end_reason is not null))
);
create unique index retailer_shop_pairings_one_active on public.retailer_shop_pairings (tenant_id, retailer_member_id, retail_shop_id)
  where status = 'ACTIVE';
create index retailer_shop_pairings_shop_idx on public.retailer_shop_pairings (retail_shop_id, tenant_id, status);
create index retailer_shop_pairings_retailer_idx on public.retailer_shop_pairings (retailer_id);
create index retailer_shop_pairings_territory_idx on public.retailer_shop_pairings (tenant_id, territory_id);
create index retailer_shop_pairings_paired_by_idx on public.retailer_shop_pairings (paired_by);
create index retailer_shop_pairings_ended_by_idx on public.retailer_shop_pairings (ended_by) where ended_by is not null;
alter table public.retailer_shop_pairings enable row level security;
create policy retailer_shop_pairings_select on public.retailer_shop_pairings
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()) or retailer_id = (select auth.uid()));
comment on table public.retailer_shop_pairings is
  'B9: the verified shop owners near a premise that hand over its SHOP_PICKUP orders (one ACTIVE row per retailer and shop).';

-- ── 4. the premise order ────────────────────────────────────────────────
alter table public.orders
  add column premise_retailer_id uuid references public.profiles (id) on delete restrict,
  add column fulfilment_mode text,
  add column pickup_shop_id uuid references public.retail_shops (id) on delete restrict,
  add constraint orders_fulfilment_mode check (fulfilment_mode is null
    or fulfilment_mode in ('SHOP_PICKUP', 'STOCKIST_PICKUP', 'DIRECT_DISPATCH')),
  add constraint orders_premise_complete check ((premise_retailer_id is null) = (fulfilment_mode is null)),
  add constraint orders_pickup_shop check ((fulfilment_mode = 'SHOP_PICKUP') = (pickup_shop_id is not null)),
  add constraint orders_shop_pickup_no_warehouse check (fulfilment_mode is distinct from 'SHOP_PICKUP'
    or fulfilment_warehouse_id is null),
  add constraint orders_premise_field_sales check (premise_retailer_id is null
    or (channel = 'FIELD_SALES' and retail_shop_id is null and settlement_method = 'BANK_TRANSFER'));
create index orders_premise_retailer_idx on public.orders (premise_retailer_id, created_at desc)
  where premise_retailer_id is not null;
create index orders_pickup_shop_idx on public.orders (pickup_shop_id, tenant_id) where pickup_shop_id is not null;

-- a shop pickup is fulfilled from the shop's own shelf: no warehouse
alter table public.trade_fulfilments alter column warehouse_id drop not null;

-- ── 5. attribution and the shop owner's credit ──────────────────────────
create table public.premise_sales_attributions (
  order_id             uuid primary key,
  tenant_id            uuid not null references public.tenants (id) on delete restrict,
  premise_retailer_id  uuid not null references public.profiles (id) on delete restrict,
  dsa_id               uuid not null references public.profiles (id) on delete restrict,
  dsm_id               uuid references public.profiles (id) on delete restrict,
  fulfilment_mode      text not null check (fulfilment_mode in ('SHOP_PICKUP', 'STOCKIST_PICKUP', 'DIRECT_DISPATCH')),
  units                numeric(14,3) not null check (units > 0),
  goods_value          numeric(15,2) not null check (goods_value >= 0),
  retailer_commission  numeric(15,2) not null default 0 check (retailer_commission >= 0),
  dsa_commission       numeric(15,2) not null default 0 check (dsa_commission >= 0),
  dsm_commission       numeric(15,2) not null default 0 check (dsm_commission >= 0),
  status               text not null default 'PENDING' check (status in ('PENDING', 'EARNED', 'VOID')),
  earned_at            timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (tenant_id, order_id),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  constraint premise_sales_attributions_earned check ((status = 'EARNED') = (earned_at is not null))
);
create index premise_sales_attributions_retailer_idx on public.premise_sales_attributions (premise_retailer_id, created_at desc);
create index premise_sales_attributions_dsa_idx on public.premise_sales_attributions (dsa_id, created_at desc);
create index premise_sales_attributions_dsm_idx on public.premise_sales_attributions (dsm_id) where dsm_id is not null;
create trigger premise_sales_attributions_set_updated_at before update on public.premise_sales_attributions
  for each row execute function public.set_updated_at();
alter table public.premise_sales_attributions enable row level security;
create policy premise_sales_attributions_select on public.premise_sales_attributions
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()) or premise_retailer_id = (select auth.uid()));
comment on table public.premise_sales_attributions is
  'B9: who sold a premise order: the retailer, its DSA and the DSA''s DSM, at the tenant''s rates when placed. PENDING until the 6-digit code is verified, then EARNED; VOID if the order is cancelled.';

create table public.shop_stock_credits (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete restrict,
  retail_shop_id  uuid not null references public.retail_shops (id) on delete restrict,
  owner_id        uuid not null references public.profiles (id) on delete restrict,
  order_id        uuid not null,
  kind            text not null check (kind in ('STOCK_REPLACEMENT', 'HANDLING', 'REDEMPTION')),
  units           numeric(14,3) not null default 0 check (units >= 0),
  amount          numeric(15,2) not null,
  created_at      timestamptz not null default now(),
  unique (tenant_id, order_id, kind),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  constraint shop_stock_credits_sign check ((kind = 'REDEMPTION' and amount < 0) or (kind <> 'REDEMPTION' and amount >= 0))
);
create index shop_stock_credits_shop_idx on public.shop_stock_credits (tenant_id, retail_shop_id, created_at desc);
create index shop_stock_credits_owner_idx on public.shop_stock_credits (owner_id);
alter table public.shop_stock_credits enable row level security;
create policy shop_stock_credits_select on public.shop_stock_credits
  for select to authenticated
  using (tenant_id in (select public.my_staff_tenant_ids()) or owner_id = (select auth.uid()));
comment on table public.shop_stock_credits is
  'B9: the shop owner''s ledger (insert-only). A verified SHOP_PICKUP writes STOCK_REPLACEMENT (the wholesale value handed over) and HANDLING (units x the tenant fee); REDEMPTION (negative) pays the owner''s own restock order.';

-- ── 6. helpers (internal) ───────────────────────────────────────────────
-- the retailer's live premise assignment
create function public.premise_assignment(p_tenant uuid, p_retailer uuid)
returns public.dsa_premise_retailers
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select a.* from public.dsa_premise_retailers a
   where a.tenant_id = p_tenant and a.retailer_id = p_retailer and a.status = 'ACTIVE';
$$;
revoke all on function public.premise_assignment(uuid, uuid) from public, anon, authenticated, service_role;

-- who the order is for: the buying shop, else the premise (name and address, never a phone)
create function public.trade_order_party(p_order public.orders)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when p_order.premise_retailer_id is not null then (
             select jsonb_build_object('name', a.premise_name, 'address', a.address_text, 'kind', 'PREMISE')
               from public.dsa_premise_retailers a
              where a.tenant_id = p_order.tenant_id and a.retailer_id = p_order.premise_retailer_id
              order by (a.status = 'ACTIVE') desc, a.created_at desc
              limit 1)
           else (select jsonb_build_object('name', s.shop_name, 'address', s.address_text, 'kind', 'SHOP')
                   from public.retail_shops s where s.id = p_order.retail_shop_id)
         end;
$$;
revoke all on function public.trade_order_party(public.orders) from public, anon, authenticated, service_role;

-- the code goes to whoever receives the goods: the premise retailer collects
-- or receives its own orders; otherwise the shop's owner (B8b)
create or replace function public.trade_owner_code_email(p_order public.orders)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select lower(btrim(u.email))
    from auth.users u
   where u.id = coalesce(p_order.premise_retailer_id,
                         (select s.owner_id from public.retail_shops s where s.id = p_order.retail_shop_id))
     and u.email_confirmed_at is not null and u.email is not null and btrim(u.email) <> '';
$$;

-- PICKUP when the code is read out at a counter, else DELIVERY (the email's words)
create function public.trade_code_purpose(p_order public.orders)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case when p_order.fulfilment_mode in ('SHOP_PICKUP', 'STOCKIST_PICKUP') then 'PICKUP' else 'DELIVERY' end;
$$;
revoke all on function public.trade_code_purpose(public.orders) from public, anon, authenticated, service_role;

-- the shop's stock credit used on an order
create function public.trade_order_credit_applied(p_tenant uuid, p_order uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(-sum(c.amount), 0)::numeric(15,2) from public.shop_stock_credits c
   where c.tenant_id = p_tenant and c.order_id = p_order and c.kind = 'REDEMPTION';
$$;
revoke all on function public.trade_order_credit_applied(uuid, uuid) from public, anon, authenticated, service_role;

-- a shop's credit still to use
create function public.shop_credit_balance(p_tenant uuid, p_shop uuid)
returns numeric
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(sum(c.amount), 0)::numeric(15,2) from public.shop_stock_credits c
   where c.tenant_id = p_tenant and c.retail_shop_id = p_shop;
$$;
revoke all on function public.shop_credit_balance(uuid, uuid) from public, anon, authenticated, service_role;

-- B8c's "the money is in", plus a stock credit that covers the whole order
create or replace function public.trade_payment_cleared(p_tenant uuid, p_order uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.trade_payment_clearances c where c.tenant_id = p_tenant and c.order_id = p_order)
      or exists (select 1 from public.payments p
                  where p.tenant_id = p_tenant and p.order_id = p_order and p.payment_status = 'SUCCESS'
                    and not public.payment_for_monvelo(p))
      or exists (select 1 from public.orders o
                  where o.tenant_id = p_tenant and o.id = p_order and o.total_amount > 0
                    and public.trade_order_credit_applied(p_tenant, p_order) >= o.total_amount);
$$;

-- who fulfils: a SHOP_PICKUP by the pickup shop's own owner, from the shelf;
-- everything else as B8d decided
create or replace function public.trade_can_fulfil(p_me public.tenant_users, p_order public.orders)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(case
    when p_order.fulfilment_mode = 'SHOP_PICKUP' then
      p_order.channel = 'FIELD_SALES'
      and p_order.settlement_method = 'BANK_TRANSFER'
      and p_me.status = 'ACTIVE' and p_me.tenant_id = p_order.tenant_id
      and p_me.role = 'RETAIL_SHOP_OWNER'
      and exists (select 1 from public.retail_shops s
                   where s.id = p_order.pickup_shop_id and s.owner_id = p_me.profile_id)
    else
      p_order.channel = 'FIELD_SALES'
      and p_order.settlement_method = 'BANK_TRANSFER'
      and public.fulfilment_can_dispatch(p_me, p_order)
      and case (select w.kind from public.warehouses w
                 where w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id)
            when 'STOCKIST' then p_me.role = 'STOCKIST'
            else true
          end
  end, false);
$$;

-- the stage a premise order shows its retailer and DSA
create function public.premise_order_stage(p_order public.orders)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when p_order.status in ('CANCELLED', 'REFUNDED') then 'CANCELLED'
           when f.status = 'DELIVERED' or p_order.status = 'DELIVERED' then 'COMPLETED'
           when f.status = 'IN_TRANSIT' then
             case when p_order.fulfilment_mode = 'DIRECT_DISPATCH' then 'IN_TRANSIT' else 'READY_FOR_PICKUP' end
           when f.status = 'CONFIRMED' then 'CONFIRMED'
           when not public.trade_payment_cleared(p_order.tenant_id, p_order.id) then 'AWAITING_FINANCE'
           when public.trade_depot_stage(p_order) = 'AWAITING_RELEASE' then 'AWAITING_RELEASE'
           else 'AWAITING_FULFILMENT'
         end
    from (select 1) x
    left join public.trade_fulfilments f on f.tenant_id = p_order.tenant_id and f.order_id = p_order.id;
$$;
revoke all on function public.premise_order_stage(public.orders) from public, anon, authenticated, service_role;

-- shops a premise in this territory may pair with: covered here, owned by an
-- ACTIVE shop owner of the tenant
create function public.premise_pairable_shop(p_tenant uuid, p_territory uuid, p_shop uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.retail_shops s
      join public.tenant_shop_coverage c on c.retail_shop_id = s.id and c.tenant_id = p_tenant
      join public.tenant_users tu on tu.tenant_id = p_tenant and tu.profile_id = s.owner_id
                                 and tu.role = 'RETAIL_SHOP_OWNER' and tu.status = 'ACTIVE'
     where s.id = p_shop and c.territory_id = p_territory);
$$;
revoke all on function public.premise_pairable_shop(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- the DSA a DSA or DSM acts for: a DSA is itself; a DSM names an ACTIVE DSA of its team
create function public.premise_acting_dsa(p_me public.tenant_users, p_dsa_member uuid)
returns public.tenant_users
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_dsa public.tenant_users;
begin
  if p_me.role = 'DSA' then
    if p_dsa_member is not null and p_dsa_member <> p_me.id then
      raise exception 'a DSA registers retailers for themselves' using errcode = '42501';
    end if;
    return p_me;
  end if;
  if p_dsa_member is null then
    raise exception 'choose the DSA who will supervise this retailer' using errcode = 'P0001';
  end if;
  select * into v_dsa from public.tenant_users tu
   where tu.tenant_id = p_me.tenant_id and tu.id = p_dsa_member and tu.role = 'DSA'
     and tu.status = 'ACTIVE' and tu.reports_to_id = p_me.id;
  if v_dsa.id is null then
    raise exception 'that DSA is not in your team' using errcode = '42501';
  end if;
  return v_dsa;
end;
$$;
revoke all on function public.premise_acting_dsa(public.tenant_users, uuid) from public, anon, authenticated, service_role;

-- the retailer a DSA or DSM manages: the DSA's own, or one of the DSM's team's
create function public.premise_managed_retailer(p_me public.tenant_users, p_retailer_member uuid)
returns public.dsa_premise_retailers
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_a public.dsa_premise_retailers;
begin
  select a.* into v_a from public.dsa_premise_retailers a
   where a.tenant_id = p_me.tenant_id and a.retailer_member_id = p_retailer_member and a.status = 'ACTIVE';
  if v_a.id is null
     or not (v_a.dsa_member_id = p_me.id
             or (p_me.role = 'DSM' and exists (select 1 from public.tenant_users d
                                                where d.tenant_id = p_me.tenant_id and d.id = v_a.dsa_member_id
                                                  and d.reports_to_id = p_me.id))) then
    raise exception 'that retailer is not yours to manage' using errcode = '42501';
  end if;
  return v_a;
end;
$$;
revoke all on function public.premise_managed_retailer(public.tenant_users, uuid) from public, anon, authenticated, service_role;

-- ── 7. the DSA's writes ─────────────────────────────────────────────────
create function public.register_premise_retailer(p_idempotency_key uuid, p_contact text, p_premise_name text,
                                                 p_premise_kind text, p_address text, p_dsa_member_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(array['DSA', 'DSM']::public.tenant_role_enum[]);
  v_prior   jsonb;
  v_name    text := regexp_replace(btrim(coalesce(p_premise_name, '')), '\s+', ' ', 'g');
  v_address text := regexp_replace(btrim(coalesce(p_address, '')), '\s+', ' ', 'g');
  v_kind    text := upper(btrim(coalesce(p_premise_kind, '')));
  v_dsa     public.tenant_users;
  v_profile uuid;
  v_member  public.tenant_users;
  v_row     public.dsa_premise_retailers;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'register_premise_retailer',
    public.auth_contact_request(p_contact) || jsonb_build_object('premise_name', v_name, 'premise_kind', v_kind,
                                                                 'address', v_address, 'dsa_member_id', p_dsa_member_id));
  if v_prior is not null then
    return v_prior;
  end if;

  v_dsa := public.premise_acting_dsa(v_me, p_dsa_member_id);
  if length(v_name) not between 2 and 120 then
    raise exception 'the premise name must be 2 to 120 characters' using errcode = 'P0001';
  end if;
  if v_kind not in ('SHOP', 'MALL', 'SCHOOL', 'OFFICE', 'MARKET', 'HOSPITAL', 'OTHER') then
    raise exception 'choose the kind of premise' using errcode = 'P0001';
  end if;
  if length(v_address) not between 5 and 300 then
    raise exception 'the address must be 5 to 300 characters' using errcode = 'P0001';
  end if;
  perform public.assert_state_app_operational(v_me.tenant_id, v_dsa.territory_id);

  v_profile := public.resolve_verified_account(p_contact);
  if exists (select 1 from public.tenant_users tu where tu.tenant_id = v_me.tenant_id and tu.profile_id = v_profile) then
    raise exception 'that person is already a member of this tenant' using errcode = '23505';
  end if;

  insert into public.tenant_users (tenant_id, profile_id, role, territory_id, reports_to_id, status)
  values (v_me.tenant_id, v_profile, 'PREMISE_RETAILER', v_dsa.territory_id, v_dsa.id, 'INVITED')
  returning * into v_member;
  insert into public.dsa_premise_retailers (tenant_id, retailer_member_id, retailer_id, dsa_member_id, dsa_id,
                                            territory_id, premise_name, premise_kind, address_text, assigned_by)
  values (v_me.tenant_id, v_member.id, v_profile, v_dsa.id, v_dsa.profile_id, v_dsa.territory_id,
          v_name, v_kind, v_address, v_me.profile_id)
  returning * into v_row;

  insert into public.notifications (tenant_id, user_id, kind, title, payload)
  values (v_me.tenant_id, v_profile, 'TENANT_INVITE', 'You have been invited to join a team',
          jsonb_build_object('tenant_user_id', v_member.id, 'role', 'PREMISE_RETAILER'));

  perform public.write_audit(v_me.tenant_id, 'register_premise_retailer', 'tenant_users', v_member.id::text,
    null, (to_jsonb(v_member) - 'pin_hash') || jsonb_build_object('premise_id', v_row.id, 'premise_name', v_name,
                                                                  'premise_kind', v_kind, 'dsa_member_id', v_dsa.id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'tenant_user_id', v_member.id, 'premise_id', v_row.id, 'status', v_member.status));
end;
$$;
revoke all on function public.register_premise_retailer(uuid, text, text, text, text, uuid) from public, anon;
grant execute on function public.register_premise_retailer(uuid, text, text, text, text, uuid) to authenticated;

-- the DSM moves a retailer to another DSA of the team in the same territory
create function public.reassign_premise_retailer(p_idempotency_key uuid, p_retailer_member_id uuid, p_dsa_member_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['DSM']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_old   public.dsa_premise_retailers;
  v_dsa   public.tenant_users;
  v_row   public.dsa_premise_retailers;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'reassign_premise_retailer',
    jsonb_build_object('retailer_member_id', p_retailer_member_id, 'dsa_member_id', p_dsa_member_id));
  if v_prior is not null then
    return v_prior;
  end if;
  v_old := public.premise_managed_retailer(v_me, p_retailer_member_id);
  v_dsa := public.premise_acting_dsa(v_me, p_dsa_member_id);
  if v_dsa.id = v_old.dsa_member_id then
    raise exception 'that DSA already supervises this retailer' using errcode = 'P0001';
  end if;
  if v_dsa.territory_id is distinct from v_old.territory_id then
    raise exception 'a retailer moves only to a DSA of its own territory' using errcode = 'P0001';
  end if;
  select * into v_old from public.dsa_premise_retailers a where a.id = v_old.id for update;
  update public.dsa_premise_retailers set status = 'ENDED', ended_at = now(), ended_by = v_me.profile_id
   where id = v_old.id;
  insert into public.dsa_premise_retailers (tenant_id, retailer_member_id, retailer_id, dsa_member_id, dsa_id,
                                            territory_id, premise_name, premise_kind, address_text, assigned_by)
  values (v_old.tenant_id, v_old.retailer_member_id, v_old.retailer_id, v_dsa.id, v_dsa.profile_id,
          v_old.territory_id, v_old.premise_name, v_old.premise_kind, v_old.address_text, v_me.profile_id)
  returning * into v_row;
  update public.tenant_users set reports_to_id = v_dsa.id
   where tenant_id = v_old.tenant_id and id = v_old.retailer_member_id;
  perform public.write_audit(v_me.tenant_id, 'reassign_premise_retailer', 'tenant_users', v_old.retailer_member_id::text,
    jsonb_build_object('dsa_member_id', v_old.dsa_member_id), jsonb_build_object('dsa_member_id', v_dsa.id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'tenant_user_id', v_old.retailer_member_id, 'premise_id', v_row.id, 'dsa_member_id', v_dsa.id));
end;
$$;
revoke all on function public.reassign_premise_retailer(uuid, uuid, uuid) from public, anon;
grant execute on function public.reassign_premise_retailer(uuid, uuid, uuid) to authenticated;

create function public.pair_retailer_shop(p_idempotency_key uuid, p_retailer_member_id uuid, p_shop_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['DSA', 'DSM']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_a     public.dsa_premise_retailers;
  v_row   public.retailer_shop_pairings;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'pair_retailer_shop',
    jsonb_build_object('retailer_member_id', p_retailer_member_id, 'shop_id', p_shop_id));
  if v_prior is not null then
    return v_prior;
  end if;
  v_a := public.premise_managed_retailer(v_me, p_retailer_member_id);
  if not public.premise_pairable_shop(v_me.tenant_id, v_a.territory_id, p_shop_id) then
    raise exception 'pair only a shop in the retailer''s territory whose owner is a verified Teafair shop owner'
      using errcode = 'P0001';
  end if;
  if exists (select 1 from public.retailer_shop_pairings p
              where p.tenant_id = v_me.tenant_id and p.retailer_member_id = v_a.retailer_member_id
                and p.retail_shop_id = p_shop_id and p.status = 'ACTIVE') then
    raise exception 'this shop is already paired with the retailer' using errcode = 'P0001';
  end if;
  insert into public.retailer_shop_pairings (tenant_id, retailer_member_id, retailer_id, retail_shop_id,
                                             territory_id, paired_by)
  values (v_me.tenant_id, v_a.retailer_member_id, v_a.retailer_id, p_shop_id, v_a.territory_id, v_me.profile_id)
  returning * into v_row;
  perform public.write_audit(v_me.tenant_id, 'pair_retailer_shop', 'retailer_shop_pairings', v_row.id::text,
    null, to_jsonb(v_row), p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'pairing_id', v_row.id, 'shop_id', p_shop_id, 'status', 'ACTIVE'));
end;
$$;
revoke all on function public.pair_retailer_shop(uuid, uuid, uuid) from public, anon;
grant execute on function public.pair_retailer_shop(uuid, uuid, uuid) to authenticated;

create function public.unpair_retailer_shop(p_idempotency_key uuid, p_pairing_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(array['DSA', 'DSM']::public.tenant_role_enum[]);
  v_prior  jsonb;
  v_reason text := regexp_replace(btrim(coalesce(p_reason, '')), '\s+', ' ', 'g');
  v_row    public.retailer_shop_pairings;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'unpair_retailer_shop',
    jsonb_build_object('pairing_id', p_pairing_id, 'reason', v_reason));
  if v_prior is not null then
    return v_prior;
  end if;
  select * into v_row from public.retailer_shop_pairings p
   where p.tenant_id = v_me.tenant_id and p.id = p_pairing_id
     for update;
  if v_row.id is null then
    raise exception 'pairing not found' using errcode = 'P0001';
  end if;
  perform public.premise_managed_retailer(v_me, v_row.retailer_member_id);
  if v_row.status <> 'ACTIVE' then
    raise exception 'this pairing has already ended' using errcode = 'P0001';
  end if;
  if length(v_reason) not between 10 and 300 then
    raise exception 'give a reason of 10 to 300 characters' using errcode = 'P0001';
  end if;
  update public.retailer_shop_pairings
     set status = 'ENDED', ended_at = now(), ended_by = v_me.profile_id, end_reason = v_reason
   where id = v_row.id;
  perform public.write_audit(v_me.tenant_id, 'unpair_retailer_shop', 'retailer_shop_pairings', v_row.id::text,
    jsonb_build_object('status', 'ACTIVE'), jsonb_build_object('status', 'ENDED', 'reason', v_reason),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object('pairing_id', v_row.id, 'status', 'ENDED'));
end;
$$;
revoke all on function public.unpair_retailer_shop(uuid, uuid, text) from public, anon;
grant execute on function public.unpair_retailer_shop(uuid, uuid, text) to authenticated;

-- ── 8. the retailer books an order ──────────────────────────────────────
create function public.place_premise_order(p_idempotency_key uuid, p_lines jsonb, p_mode text,
                                           p_shop_id uuid default null, p_settlement text default 'BANK_TRANSFER')
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me       public.tenant_users := public.assert_tenant_role(array['PREMISE_RETAILER']::public.tenant_role_enum[]);
  v_prior    jsonb;
  v_a        public.dsa_premise_retailers;
  v_dsa      public.tenant_users;
  v_dsm      uuid;
  v_set      public.tenant_settings;
  v_wh       uuid;
  v_el       jsonb;
  v_sku      text;
  v_qty      numeric;
  v_product  public.central_products;
  v_skus     text[] := '{}';
  v_prices   numeric[] := '{}';
  v_qtys     numeric[] := '{}';
  v_units    numeric(14,3) := 0;
  v_total    numeric(15,2) := 0;
  v_order    public.orders;
  i          integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'place_premise_order',
    jsonb_build_object('lines', p_lines, 'mode', p_mode, 'shop_id', p_shop_id, 'settlement', p_settlement));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_settlement is distinct from 'BANK_TRANSFER' then
    raise exception 'a premise order is paid first by bank transfer, cleared by Finance' using errcode = 'P0001';
  end if;
  if p_mode is null or p_mode not in ('SHOP_PICKUP', 'STOCKIST_PICKUP', 'DIRECT_DISPATCH') then
    raise exception 'choose nearby shop pickup, stockist depot pickup or direct dispatch' using errcode = 'P0001';
  end if;
  v_a := public.premise_assignment(v_me.tenant_id, v_me.profile_id);
  if v_a.id is null then
    raise exception 'your premise has no DSA yet; ask Teafair to assign one' using errcode = 'P0001';
  end if;
  select * into v_dsa from public.tenant_users tu
   where tu.tenant_id = v_me.tenant_id and tu.id = v_a.dsa_member_id and tu.status = 'ACTIVE';
  if v_dsa.id is null then
    raise exception 'your DSA is not active; ask Teafair to assign another' using errcode = 'P0001';
  end if;
  perform public.assert_state_app_operational(v_me.tenant_id, v_a.territory_id);
  if not exists (select 1 from auth.users u
                  where u.id = v_me.profile_id and u.email_confirmed_at is not null
                    and u.email is not null and btrim(u.email) <> '') then
    raise exception 'your account has no verified email for the pickup or delivery code' using errcode = 'P0001';
  end if;

  if p_mode = 'SHOP_PICKUP' then
    if p_shop_id is null then
      raise exception 'choose the nearby shop that hands the order over' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.retailer_shop_pairings p
                    where p.tenant_id = v_me.tenant_id and p.retailer_member_id = v_me.id
                      and p.retail_shop_id = p_shop_id and p.status = 'ACTIVE')
       or not public.premise_pairable_shop(v_me.tenant_id, v_a.territory_id, p_shop_id) then
      raise exception 'that shop is not paired with your premise' using errcode = 'P0001';
    end if;
  elsif p_shop_id is not null then
    raise exception 'only a nearby shop pickup names a shop' using errcode = 'P0001';
  elsif p_mode = 'STOCKIST_PICKUP' then
    v_wh := public.trade_depot_for_territory(v_me.tenant_id, v_a.territory_id);
    if v_wh is null then
      raise exception 'no stockist depot serves your territory: choose a nearby shop or direct dispatch'
        using errcode = 'P0001';
    end if;
  else
    v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_a.territory_id, 'BANK_TRANSFER');
    if v_wh is null then
      raise exception 'no warehouse serves your territory yet' using errcode = 'P0001';
    end if;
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
    v_units := v_units + v_qty;
    v_total := v_total + round(v_qty * v_product.wholesale_price, 2);
  end loop;

  -- the accountable agent is the supervising DSA; the retailer placed it
  insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                             territory_id, fulfilment_warehouse_id, settlement_method, placed_by,
                             premise_retailer_id, fulfilment_mode, pickup_shop_id)
  values (v_me.tenant_id, 'FIELD_SALES', null, v_dsa.profile_id, v_dsa.profile_id, v_total, 'PENDING',
          v_a.territory_id, v_wh, 'BANK_TRANSFER', v_me.profile_id,
          v_me.profile_id, p_mode, case when p_mode = 'SHOP_PICKUP' then p_shop_id end)
  returning * into v_order;
  -- the order_items_wholesale_pack trigger enforces whole packs and the price
  for i in 1 .. coalesce(array_length(v_skus, 1), 0) loop
    insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
    values (v_me.tenant_id, v_order.id, v_skus[i], v_qtys[i], v_prices[i]);
  end loop;
  -- Teafair stock is reserved where it ships from (until the end of the next
  -- Lagos day, as a bank transfer, B8c); a shop pickup leaves the shop's shelf
  if v_wh is not null then
    perform public.stock_reserve_order(v_order,
      ((now() at time zone 'Africa/Lagos')::date + 2)::timestamp at time zone 'Africa/Lagos');
  end if;

  -- attribution at the tenant's rates now, PENDING until the code is verified
  select * into v_set from public.tenant_settings s where s.tenant_id = v_me.tenant_id;
  select d.profile_id into v_dsm from public.tenant_users d
   where d.tenant_id = v_me.tenant_id and d.id = v_dsa.reports_to_id and d.role = 'DSM';
  insert into public.premise_sales_attributions (order_id, tenant_id, premise_retailer_id, dsa_id, dsm_id,
                                                 fulfilment_mode, units, goods_value, retailer_commission,
                                                 dsa_commission, dsm_commission)
  values (v_order.id, v_me.tenant_id, v_me.profile_id, v_dsa.profile_id, v_dsm, p_mode, v_units, v_total,
          round(v_total * coalesce(v_set.premise_retailer_commission_bps, 0) / 10000.0, 2),
          round(v_total * coalesce(v_set.dsa_commission_bps, 0) / 10000.0, 2),
          case when v_dsm is null then 0 else round(v_total * coalesce(v_set.dsm_commission_bps, 0) / 10000.0, 2) end);

  perform public.write_audit(v_me.tenant_id, 'place_premise_order', 'orders', v_order.id::text,
    null, to_jsonb(v_order) - 'customer_name' - 'customer_phone' || jsonb_build_object('lines', p_lines),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', public.trade_order_reference(v_order.id),
    'total_amount', v_order.total_amount, 'fulfilment_mode', p_mode, 'warehouse_id', v_wh,
    'pickup_shop_id', v_order.pickup_shop_id, 'settlement_method', 'BANK_TRANSFER'));
end;
$$;
revoke all on function public.place_premise_order(uuid, jsonb, text, uuid, text) from public, anon;
grant execute on function public.place_premise_order(uuid, jsonb, text, uuid, text) to authenticated;

-- the retailer withdraws an order Finance has not cleared and no one has fulfilled
create function public.cancel_premise_order(p_idempotency_key uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['PREMISE_RETAILER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_order public.orders;
  v_rel   integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'cancel_premise_order',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;
  select * into v_order from public.orders o
   where o.id = p_order_id and o.tenant_id = v_me.tenant_id and o.premise_retailer_id = v_me.profile_id
     for update;
  if v_order.id is null then
    raise exception 'order not found' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PENDING' or public.trade_payment_cleared(v_order.tenant_id, v_order.id)
     or exists (select 1 from public.trade_fulfilments f where f.tenant_id = v_order.tenant_id and f.order_id = v_order.id) then
    raise exception 'Finance has cleared this order, so it is no longer cancelled here; ask Teafair for a refund'
      using errcode = 'P0001';
  end if;
  update public.orders set status = 'CANCELLED' where id = v_order.id;
  v_rel := public.stock_release_order(v_order.tenant_id, v_order.id, 'CANCELLED');
  perform public.write_audit(v_order.tenant_id, 'cancel_premise_order', 'orders', v_order.id::text,
    jsonb_build_object('status', 'PENDING'),
    jsonb_build_object('status', 'CANCELLED', 'reservations_released', v_rel), p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object('order_id', v_order.id, 'status', 'CANCELLED'));
end;
$$;
revoke all on function public.cancel_premise_order(uuid, uuid) from public, anon;
grant execute on function public.cancel_premise_order(uuid, uuid) to authenticated;

-- ── 9. the shop owner hands a pickup over ───────────────────────────────
-- "Ready for pickup": the paid order is out on the counter; the collector's
-- 6-digit code is drawn and returned to the gateway once (trade-pickup-ready),
-- which emails it to the premise retailer. The owner types it in through
-- trade-delivery-confirm when the goods change hands.
create function public.ready_shop_pickup(p_idempotency_key uuid, p_order_id uuid, p_gateway_proof text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_order public.orders;
  v_email text;
  v_code  text;
  v_row   public.trade_delivery_codes;
  v_reply jsonb;
begin
  perform public.assert_gateway_proof(p_gateway_proof);
  v_prior := public.idempotency_begin(p_idempotency_key, 'ready_shop_pickup', jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior || jsonb_build_object('replayed', true);
  end if;

  v_order := public.fulfilment_lock_order(v_me, p_order_id);
  if v_order.fulfilment_mode is distinct from 'SHOP_PICKUP' or not public.trade_can_fulfil(v_me, v_order) then
    raise exception 'not permitted to fulfil this order' using errcode = '42501';
  end if;
  if v_order.status <> 'PENDING'
     or exists (select 1 from public.trade_fulfilments f where f.tenant_id = v_order.tenant_id and f.order_id = v_order.id) then
    raise exception 'this pickup is no longer waiting for your shop' using errcode = 'P0001';
  end if;
  v_email := public.trade_owner_code_email(v_order);
  if v_email is null then
    raise exception 'the retailer has no verified email, so no pickup code can be sent' using errcode = 'P0001';
  end if;

  -- the payment gate (trigger) refuses this until Finance has cleared the order
  insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, confirmed_at, confirmed_by,
                                        dispatched_at, dispatched_by, code_sent_at)
  values (v_order.id, v_order.tenant_id, null, 'IN_TRANSIT', now(), v_me.profile_id, now(), v_me.profile_id, now());
  update public.orders set status = 'IN_TRANSIT' where id = v_order.id;

  v_code := public.trade_draw_code();
  insert into public.trade_delivery_codes (tenant_id, order_id, code_hash, issued_by)
  values (v_order.tenant_id, v_order.id, extensions.crypt(v_code, extensions.gen_salt('bf', 8)), v_me.profile_id)
  returning * into v_row;

  insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
  values (v_order.tenant_id, v_order.premise_retailer_id, 'TRADE_PICKUP_READY', 'Your order is ready for pickup',
          'The shop has your order on the counter. Your pickup code is in your email.',
          jsonb_build_object('order_id', v_order.id, 'reference', public.trade_order_reference(v_order.id)));
  perform public.write_audit(v_order.tenant_id, 'ready_shop_pickup', 'orders', v_order.id::text,
    jsonb_build_object('status', 'PENDING'),
    jsonb_build_object('status', 'IN_TRANSIT', 'fulfilment', 'IN_TRANSIT', 'pickup_shop_id', v_order.pickup_shop_id,
                       'code_id', v_row.id),
    p_idempotency_key);
  v_reply := public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'status', 'IN_TRANSIT', 'reference', public.trade_order_reference(v_order.id),
    'code_id', v_row.id));
  return v_reply || jsonb_build_object('code', v_code, 'destination_email', v_email, 'code_purpose', 'PICKUP',
                                       'replayed', false);
end;
$$;
revoke all on function public.ready_shop_pickup(uuid, uuid, text) from public, anon;
grant execute on function public.ready_shop_pickup(uuid, uuid, text) to authenticated;

-- the shop owner pays their own restock order with the shop's stock credit
create function public.apply_shop_stock_credit(p_idempotency_key uuid, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_prior jsonb;
  v_order public.orders;
  v_bal   numeric(15,2);
  v_apply numeric(15,2);
  v_paid  boolean;
  v_to    uuid;
  v_tref  text;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'apply_shop_stock_credit',
    jsonb_build_object('order_id', p_order_id));
  if v_prior is not null then
    return v_prior;
  end if;
  select * into v_order from public.orders o
   where o.id = p_order_id and o.tenant_id = v_me.tenant_id
     for update;
  if v_order.id is null or v_order.channel <> 'FIELD_SALES' or v_order.premise_retailer_id is not null
     or v_order.settlement_method is distinct from 'BANK_TRANSFER'
     or not exists (select 1 from public.retail_shops s where s.id = v_order.retail_shop_id and s.owner_id = v_me.profile_id) then
    raise exception 'use your credit on your own shop''s bank transfer order' using errcode = 'P0001';
  end if;
  if v_order.status <> 'PENDING' or public.trade_payment_cleared(v_order.tenant_id, v_order.id) then
    raise exception 'this order is already paid' using errcode = 'P0001';
  end if;
  if public.trade_order_credit_applied(v_order.tenant_id, v_order.id) > 0 then
    raise exception 'credit is already applied to this order' using errcode = 'P0001';
  end if;
  -- one shop's credit at a time: lock its ledger by the shop
  perform pg_advisory_xact_lock(hashtextextended('shop_stock_credits:' || v_order.retail_shop_id::text, 0));
  v_bal := public.shop_credit_balance(v_order.tenant_id, v_order.retail_shop_id);
  if v_bal <= 0 then
    raise exception 'this shop has no stock credit to use' using errcode = 'P0001';
  end if;
  v_apply := least(v_bal, v_order.total_amount);
  insert into public.shop_stock_credits (tenant_id, retail_shop_id, owner_id, order_id, kind, amount)
  values (v_order.tenant_id, v_order.retail_shop_id, v_me.profile_id, v_order.id, 'REDEMPTION', -v_apply);
  v_paid := v_apply >= v_order.total_amount;
  v_tref := public.trade_order_reference(v_order.id);
  if v_paid then
    -- paid in full: the stock is held as Finance's clearance would hold it
    perform public.stock_hold_order(v_order.tenant_id, v_order.id, now() + interval '7 days');
    for v_to in
      select tu.profile_id from public.tenant_users tu
       where tu.tenant_id = v_order.tenant_id and tu.role = 'LOGISTICS_MANAGER' and tu.status = 'ACTIVE'
    loop
      insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
      values (v_order.tenant_id, v_to, 'TRADE_PAYMENT_CLEARED', 'An order was paid with stock credit',
              'The shop paid this order in full with its stock credit. It can be fulfilled.',
              jsonb_build_object('order_id', v_order.id, 'reference', v_tref));
    end loop;
  end if;
  perform public.write_audit(v_order.tenant_id, 'apply_shop_stock_credit', 'orders', v_order.id::text,
    null, jsonb_build_object('credit_applied', v_apply, 'paid', v_paid), p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', v_tref, 'credit_applied', v_apply,
    'to_pay', v_order.total_amount - v_apply, 'paid', v_paid));
end;
$$;
revoke all on function public.apply_shop_stock_credit(uuid, uuid) from public, anon;
grant execute on function public.apply_shop_stock_credit(uuid, uuid) to authenticated;

-- ── 10. the code is the only key to the money ───────────────────────────
-- on a verified premise order: the attribution is EARNED, and a shop pickup
-- credits the shop owner (the wholesale value handed over, and the handling fee)
create function public.trade_fulfilments_premise_earnings()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_units numeric(14,3);
  v_value numeric(15,2);
  v_rate  numeric(15,2);
  v_owner uuid;
begin
  if new.status <> 'DELIVERED' or old.status = 'DELIVERED' then
    return new;
  end if;
  select * into v_order from public.orders o where o.tenant_id = new.tenant_id and o.id = new.order_id;
  if v_order.premise_retailer_id is null then
    return new;
  end if;
  update public.premise_sales_attributions set status = 'EARNED', earned_at = now()
   where tenant_id = new.tenant_id and order_id = new.order_id and status = 'PENDING';
  if v_order.fulfilment_mode = 'SHOP_PICKUP' then
    select coalesce(sum(i.qty), 0), coalesce(sum(round(i.qty * i.unit_price, 2)), 0) into v_units, v_value
      from public.order_items i where i.tenant_id = new.tenant_id and i.order_id = new.order_id;
    select s.owner_id into v_owner from public.retail_shops s where s.id = v_order.pickup_shop_id;
    select coalesce(t.shop_pickup_handling_fee_per_unit, 100) into v_rate
      from public.tenant_settings t where t.tenant_id = new.tenant_id;
    insert into public.shop_stock_credits (tenant_id, retail_shop_id, owner_id, order_id, kind, units, amount)
    values (new.tenant_id, v_order.pickup_shop_id, v_owner, new.order_id, 'STOCK_REPLACEMENT', v_units, v_value),
           (new.tenant_id, v_order.pickup_shop_id, v_owner, new.order_id, 'HANDLING', v_units,
            round(v_units * coalesce(v_rate, 100), 2))
    on conflict (tenant_id, order_id, kind) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.trade_fulfilments_premise_earnings() from public, anon, authenticated, service_role;
create trigger trade_fulfilments_premise_earnings
  after update of status on public.trade_fulfilments
  for each row execute function public.trade_fulfilments_premise_earnings();

-- a cancelled or refunded premise order earns nobody anything
create function public.orders_premise_void()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.premise_retailer_id is not null and new.status in ('CANCELLED', 'REFUNDED')
     and old.status is distinct from new.status then
    update public.premise_sales_attributions set status = 'VOID'
     where tenant_id = new.tenant_id and order_id = new.id and status = 'PENDING';
  end if;
  return new;
end;
$$;
revoke all on function public.orders_premise_void() from public, anon, authenticated, service_role;
create trigger orders_premise_void
  after update of status on public.orders
  for each row execute function public.orders_premise_void();

-- ── 11. the desks, Finance and the contact show a premise like a shop ───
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
    'shop_name', v.party ->> 'name',
    'address', v.party ->> 'address',
    'customer_kind', v.party ->> 'kind',
    'fulfilment_mode', p_order.fulfilment_mode,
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
  from (select public.trade_order_party(p_order) as party) v
  left join public.territories t on t.tenant_id = p_order.tenant_id and t.id = p_order.territory_id
  where v.party is not null;
$$;

create or replace function public.depot_release_row(p_order public.orders, p_me public.tenant_users)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_id', p_order.id,
    'reference', public.trade_order_reference(p_order.id),
    'shop_name', v.party ->> 'name',
    'customer_kind', v.party ->> 'kind',
    'fulfilment_mode', p_order.fulfilment_mode,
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
  from (select public.trade_order_party(p_order) as party) v
  join public.warehouses w on w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
  left join public.territories t on t.tenant_id = p_order.tenant_id and t.id = p_order.territory_id
  left join public.trade_payment_clearances c on c.tenant_id = p_order.tenant_id and c.order_id = p_order.id
  where v.party is not null;
$$;

-- Finance's list: what is left to pay after a shop's stock credit, and the premise orders
create or replace function public.get_trade_payments_to_clear()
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
                 'shop_name', public.trade_order_party(o) ->> 'name',
                 'customer_kind', public.trade_order_party(o) ->> 'kind',
                 'fulfilment_mode', o.fulfilment_mode,
                 'territory', t.territory_name,
                 'warehouse', w.name,
                 'total_amount', o.total_amount,
                 'credit_applied', public.trade_order_credit_applied(o.tenant_id, o.id),
                 'to_pay', o.total_amount - public.trade_order_credit_applied(o.tenant_id, o.id),
                 'placed_at', o.created_at,
                 'placed_by', pr.full_name,
                 'can_clear', v_me.profile_id not in (coalesce(o.placed_by, o.agent_id), o.teafair_agent_id, o.agent_id),
                 'hold_until', (select min(r2.expires_at) from public.stock_reservations r2
                                 where r2.tenant_id = o.tenant_id and r2.order_id = o.id and r2.status = 'RESERVED'))
                 as row,
               o.created_at as at
          from public.orders o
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
                 'shop_name', public.trade_order_party(o) ->> 'name',
                 'total_amount', c.amount,
                 'transfer_reference', c.transfer_reference,
                 'cleared_at', c.cleared_at,
                 'cleared_by', pr.full_name) as row,
               c.cleared_at as at
          from public.trade_payment_clearances c
          join public.orders o on o.tenant_id = c.tenant_id and o.id = c.order_id
          left join public.profiles pr on pr.id = c.cleared_by
         where c.tenant_id = v_me.tenant_id and (c.cleared_at at time zone 'Africa/Lagos')::date = v_today
         order by c.cleared_at desc limit 50) r), '[]'::jsonb));
end;
$$;

-- the contact just in time (B8b): for a premise order, the retailer's own number
create or replace function public.get_active_delivery_contact(p_order_id uuid)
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
  v_name  text;
  v_phone text;
  v_kind  text;
  v_id    uuid;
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
  if v_order.premise_retailer_id is not null then
    v_name := public.trade_order_party(v_order) ->> 'name';
    select p.phone_number into v_phone from public.profiles p where p.id = v_order.premise_retailer_id;
    v_kind := 'profiles';
    v_id := v_order.premise_retailer_id;
  else
    select s.shop_name, s.contact_phone, s.id into v_name, v_phone, v_id
      from public.retail_shops s where s.id = v_order.retail_shop_id;
    v_kind := 'retail_shops';
  end if;

  -- the order and who it is for, never the number
  perform public.write_audit(v_order.tenant_id, 'TRADE_DELIVERY_CONTACT_VIEWED', v_kind, v_id::text,
    null, jsonb_build_object('order_id', v_order.id, 'as', v_role, 'fulfilment', v_ful,
                             'phone_on_file', v_phone is not null),
    null);
  return jsonb_build_object('order_id', v_order.id, 'shop_name', v_name, 'contact_phone', v_phone);
end;
$$;

-- ── 12. the retailer's reads (no phone) ─────────────────────────────────
create function public.premise_order_row(p_order public.orders)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'order_id', p_order.id,
    'reference', public.trade_order_reference(p_order.id),
    'fulfilment_mode', p_order.fulfilment_mode,
    'stage', public.premise_order_stage(p_order),
    'total_amount', p_order.total_amount,
    'placed_at', p_order.created_at,
    'premise_name', public.trade_order_party(p_order) ->> 'name',
    'location', case when p_order.fulfilment_mode = 'SHOP_PICKUP' then s.shop_name else w.name end,
    'location_address', case when p_order.fulfilment_mode = 'SHOP_PICKUP' then s.address_text end,
    'units', (select coalesce(sum(i.qty), 0) from public.order_items i
               where i.tenant_id = p_order.tenant_id and i.order_id = p_order.id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('sku_code', i.sku_code, 'product_name', p.product_name,
                                                           'size_label', p.size_label, 'qty', i.qty)
                                        order by p.product_name, i.sku_code)
                         from public.order_items i
                         left join public.central_products p on p.tenant_id = i.tenant_id and p.sku_code = i.sku_code
                        where i.tenant_id = p_order.tenant_id and i.order_id = p_order.id), '[]'::jsonb),
    'payment_cleared', public.trade_payment_cleared(p_order.tenant_id, p_order.id),
    'code_sent_at', f.code_sent_at,
    'closed_at', f.delivered_at,
    'attribution_status', a.status,
    'retailer_commission', a.retailer_commission,
    'dsa_commission', a.dsa_commission,
    'dsm_commission', a.dsm_commission)
  from (select 1) x
  left join public.trade_fulfilments f on f.tenant_id = p_order.tenant_id and f.order_id = p_order.id
  left join public.retail_shops s on s.id = p_order.pickup_shop_id
  left join public.warehouses w on w.tenant_id = p_order.tenant_id and w.id = p_order.fulfilment_warehouse_id
  left join public.premise_sales_attributions a on a.tenant_id = p_order.tenant_id and a.order_id = p_order.id;
$$;
revoke all on function public.premise_order_row(public.orders) from public, anon, authenticated, service_role;

create function public.get_reseller_home()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['PREMISE_RETAILER']::public.tenant_role_enum[]);
  v_a     public.dsa_premise_retailers;
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_month date := date_trunc('month', (now() at time zone 'Africa/Lagos'))::date;
  v_depot uuid;
  v_wh    uuid;
begin
  v_a := public.premise_assignment(v_me.tenant_id, v_me.profile_id);
  v_depot := public.trade_depot_for_territory(v_me.tenant_id, v_me.territory_id);
  v_wh := public.trade_fulfilment_warehouse(v_me.tenant_id, v_me.territory_id, 'BANK_TRANSFER');
  return jsonb_build_object(
    'premise', case when v_a.id is null then null else jsonb_build_object(
      'name', v_a.premise_name, 'kind', v_a.premise_kind, 'address', v_a.address_text,
      'territory', (select t.territory_name from public.territories t
                     where t.tenant_id = v_a.tenant_id and t.id = v_a.territory_id)) end,
    'dsa', (select p.full_name from public.profiles p where p.id = v_a.dsa_id),
    'email_on_file', exists (select 1 from auth.users u where u.id = v_me.profile_id and u.email_confirmed_at is not null),
    'modes', jsonb_build_object(
      'SHOP_PICKUP', exists (select 1 from public.retailer_shop_pairings p
                              where p.tenant_id = v_me.tenant_id and p.retailer_member_id = v_me.id and p.status = 'ACTIVE'),
      'STOCKIST_PICKUP', v_depot is not null,
      'DIRECT_DISPATCH', v_wh is not null),
    'today', (select jsonb_build_object('orders', count(*), 'value', coalesce(sum(o.total_amount), 0))
                from public.orders o
               where o.tenant_id = v_me.tenant_id and o.premise_retailer_id = v_me.profile_id
                 and o.status <> 'CANCELLED' and (o.created_at at time zone 'Africa/Lagos')::date = v_today),
    'open', (select jsonb_build_object(
                      'awaiting_finance', count(*) filter (where s.stage = 'AWAITING_FINANCE'),
                      'in_progress', count(*) filter (where s.stage in ('AWAITING_RELEASE', 'AWAITING_FULFILMENT', 'CONFIRMED', 'IN_TRANSIT')),
                      'ready_for_pickup', count(*) filter (where s.stage = 'READY_FOR_PICKUP'))
               from (select public.premise_order_stage(o) as stage from public.orders o
                      where o.tenant_id = v_me.tenant_id and o.premise_retailer_id = v_me.profile_id
                        and o.status in ('PENDING', 'IN_TRANSIT')) s),
    'earnings', (select jsonb_build_object(
                          'pending', coalesce(sum(a.retailer_commission) filter (where a.status = 'PENDING'), 0),
                          'earned', coalesce(sum(a.retailer_commission) filter (where a.status = 'EARNED'), 0),
                          'earned_this_month', coalesce(sum(a.retailer_commission)
                            filter (where a.status = 'EARNED' and (a.earned_at at time zone 'Africa/Lagos')::date >= v_month), 0),
                          'pending_value', coalesce(sum(a.goods_value) filter (where a.status = 'PENDING'), 0),
                          'earned_value', coalesce(sum(a.goods_value) filter (where a.status = 'EARNED'), 0))
                   from public.premise_sales_attributions a
                  where a.tenant_id = v_me.tenant_id and a.premise_retailer_id = v_me.profile_id),
    'shops', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop_name', s.shop_name,
                                                           'address', s.address_text) order by s.shop_name)
                         from public.retailer_shop_pairings p
                         join public.retail_shops s on s.id = p.retail_shop_id
                        where p.tenant_id = v_me.tenant_id and p.retailer_member_id = v_me.id and p.status = 'ACTIVE'),
                      '[]'::jsonb));
end;
$$;
revoke all on function public.get_reseller_home() from public, anon;
grant execute on function public.get_reseller_home() to authenticated;

create function public.get_reseller_orders()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(array['PREMISE_RETAILER']::public.tenant_role_enum[]);
begin
  return jsonb_build_object('orders', coalesce((
    select jsonb_agg(public.premise_order_row(o) || jsonb_build_object(
             'can_cancel', o.status = 'PENDING' and not public.trade_payment_cleared(o.tenant_id, o.id)
                           and not exists (select 1 from public.trade_fulfilments f
                                            where f.tenant_id = o.tenant_id and f.order_id = o.id))
           order by o.created_at desc)
      from (select o2.* from public.orders o2
             where o2.tenant_id = v_me.tenant_id and o2.premise_retailer_id = v_me.profile_id
             order by o2.created_at desc limit 50) o), '[]'::jsonb));
end;
$$;
revoke all on function public.get_reseller_orders() from public, anon;
grant execute on function public.get_reseller_orders() to authenticated;

-- the shelf a retailer books from: wholesale prices, whole packs, and the
-- stock where each mode ships (a shop pickup leaves the shop's own shelf)
create function public.get_premise_catalogue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['PREMISE_RETAILER']::public.tenant_role_enum[]);
  v_depot uuid := public.trade_depot_for_territory(v_me.tenant_id, v_me.territory_id);
  v_wh    uuid := public.trade_fulfilment_warehouse(v_me.tenant_id, v_me.territory_id, 'BANK_TRANSFER');
begin
  return jsonb_build_object(
    'depot', (select w.name from public.warehouses w where w.tenant_id = v_me.tenant_id and w.id = v_depot),
    'warehouse', (select w.name from public.warehouses w where w.tenant_id = v_me.tenant_id and w.id = v_wh),
    'settlements', '["BANK_TRANSFER"]'::jsonb,
    'shops', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop_name', s.shop_name,
                                                           'address', s.address_text) order by s.shop_name)
                         from public.retailer_shop_pairings p
                         join public.retail_shops s on s.id = p.retail_shop_id
                        where p.tenant_id = v_me.tenant_id and p.retailer_member_id = v_me.id and p.status = 'ACTIVE'),
                      '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
               'sku_code', p.sku_code,
               'product_name', p.product_name,
               'brand', p.brand,
               'size_label', p.size_label,
               'image_key', p.image_key,
               'unit_price', p.wholesale_price,
               'carton_units', p.carton_units,
               'pack_units', coalesce(p.break_bulk_units, p.carton_units, 1),
               'depot_available', case when v_depot is null then null else greatest(coalesce(d.available, 0), 0) end,
               'warehouse_available', case when v_wh is null then null else greatest(coalesce(c.available, 0), 0) end)
             order by lower(p.brand), lower(p.product_name), p.sku_code)
        from public.central_products p
        left join lateral (select sum(b.quantity - b.quantity_reserved) as available from public.inventory_batches b
                            where b.tenant_id = p.tenant_id and b.warehouse_id = v_depot and b.sku_code = p.sku_code
                              and (b.expires_at is null or b.expires_at > now())) d on true
        left join lateral (select sum(b.quantity - b.quantity_reserved) as available from public.inventory_batches b
                            where b.tenant_id = p.tenant_id and b.warehouse_id = v_wh and b.sku_code = p.sku_code
                              and (b.expires_at is null or b.expires_at > now())) c on true
       where p.tenant_id = v_me.tenant_id and p.is_active), '[]'::jsonb));
end;
$$;
revoke all on function public.get_premise_catalogue() from public, anon;
grant execute on function public.get_premise_catalogue() to authenticated;

-- ── 13. the DSA's workspace ─────────────────────────────────────────────
create function public.get_dsa_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['DSA', 'DSM']::public.tenant_role_enum[]);
  v_dsas  uuid[];
  v_terrs uuid[];
begin
  if v_me.role = 'DSA' then
    v_dsas := array[v_me.id];
    v_terrs := array[v_me.territory_id];
  else
    select coalesce(array_agg(d.id), '{}'), coalesce(array_agg(distinct d.territory_id), '{}') into v_dsas, v_terrs
      from public.tenant_users d
     where d.tenant_id = v_me.tenant_id and d.role = 'DSA' and d.status = 'ACTIVE' and d.reports_to_id = v_me.id;
  end if;

  return jsonb_build_object(
    'role', v_me.role,
    'dsas', coalesce((select jsonb_agg(jsonb_build_object('tenant_user_id', d.id, 'name', p.full_name,
                                                          'territory', t.territory_name) order by p.full_name)
                        from public.tenant_users d
                        join public.profiles p on p.id = d.profile_id
                        left join public.territories t on t.tenant_id = d.tenant_id and t.id = d.territory_id
                       where d.tenant_id = v_me.tenant_id and d.id = any (v_dsas)), '[]'::jsonb),
    'retailers', coalesce((select jsonb_agg(jsonb_build_object(
                   'tenant_user_id', a.retailer_member_id,
                   'retailer_name', rp.full_name,
                   'member_status', tu.status,
                   'premise_id', a.id,
                   'premise_name', a.premise_name,
                   'premise_kind', a.premise_kind,
                   'address', a.address_text,
                   'territory', t.territory_name,
                   'dsa_member_id', a.dsa_member_id,
                   'dsa_name', dp.full_name,
                   'pairings', coalesce((select jsonb_agg(jsonb_build_object('pairing_id', pr.id, 'shop_id', s.id,
                                                                             'shop_name', s.shop_name,
                                                                             'address', s.address_text)
                                                          order by s.shop_name)
                                           from public.retailer_shop_pairings pr
                                           join public.retail_shops s on s.id = pr.retail_shop_id
                                          where pr.tenant_id = a.tenant_id and pr.retailer_member_id = a.retailer_member_id
                                            and pr.status = 'ACTIVE'), '[]'::jsonb))
                   order by a.premise_name)
                   from public.dsa_premise_retailers a
                   join public.tenant_users tu on tu.tenant_id = a.tenant_id and tu.id = a.retailer_member_id
                   join public.profiles rp on rp.id = a.retailer_id
                   join public.profiles dp on dp.id = a.dsa_id
                   left join public.territories t on t.tenant_id = a.tenant_id and t.id = a.territory_id
                  where a.tenant_id = v_me.tenant_id and a.status = 'ACTIVE' and a.dsa_member_id = any (v_dsas)
                    and tu.status <> 'DISABLED'), '[]'::jsonb),
    'shops', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop_name', s.shop_name,
                                                           'address', s.address_text, 'territory_id', c.territory_id)
                                        order by s.shop_name)
                         from (select distinct on (s2.id) s2.id, c2.territory_id
                                 from public.retail_shops s2
                                 join public.tenant_shop_coverage c2 on c2.retail_shop_id = s2.id and c2.tenant_id = v_me.tenant_id
                                 join public.tenant_users o on o.tenant_id = v_me.tenant_id and o.profile_id = s2.owner_id
                                                           and o.role = 'RETAIL_SHOP_OWNER' and o.status = 'ACTIVE'
                                where c2.territory_id = any (v_terrs)
                                order by s2.id
                                limit 300) c
                         join public.retail_shops s on s.id = c.id), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(r.row order by r.at desc) from (
                 select public.premise_order_row(o)
                          || jsonb_build_object('my_commission', case when v_me.role = 'DSA' then a.dsa_commission
                                                                      else a.dsm_commission end) as row,
                        o.created_at as at
                   from public.premise_sales_attributions a
                   join public.orders o on o.tenant_id = a.tenant_id and o.id = a.order_id
                  where a.tenant_id = v_me.tenant_id
                    and (a.dsa_id = v_me.profile_id or a.dsm_id = v_me.profile_id)
                  order by o.created_at desc limit 50) r), '[]'::jsonb),
    'earnings', (select jsonb_build_object(
                          'pending', coalesce(sum(case when v_me.role = 'DSA' then a.dsa_commission else a.dsm_commission end)
                                                filter (where a.status = 'PENDING'), 0),
                          'earned', coalesce(sum(case when v_me.role = 'DSA' then a.dsa_commission else a.dsm_commission end)
                                               filter (where a.status = 'EARNED'), 0),
                          'pending_value', coalesce(sum(a.goods_value) filter (where a.status = 'PENDING'), 0),
                          'earned_value', coalesce(sum(a.goods_value) filter (where a.status = 'EARNED'), 0),
                          'orders_earned', count(*) filter (where a.status = 'EARNED'))
                   from public.premise_sales_attributions a
                  where a.tenant_id = v_me.tenant_id
                    and (a.dsa_id = v_me.profile_id or a.dsm_id = v_me.profile_id)));
end;
$$;
revoke all on function public.get_dsa_workspace() from public, anon;
grant execute on function public.get_dsa_workspace() to authenticated;

-- ── 14. the shop owner's pickups and credit ─────────────────────────────
create function public.get_shop_pickups()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_shops uuid[];
  v_rate  numeric(15,2);
begin
  select coalesce(array_agg(s.id), '{}') into v_shops from public.retail_shops s where s.owner_id = v_me.profile_id;
  select coalesce(t.shop_pickup_handling_fee_per_unit, 100) into v_rate
    from public.tenant_settings t where t.tenant_id = v_me.tenant_id;
  v_rate := coalesce(v_rate, 100);

  return jsonb_build_object(
    'handling_fee_per_unit', v_rate,
    'paired', exists (select 1 from public.retailer_shop_pairings p
                       where p.tenant_id = v_me.tenant_id and p.retail_shop_id = any (v_shops) and p.status = 'ACTIVE'),
    'pickups', coalesce((select jsonb_agg(r.row order by r.at desc) from (
                 select jsonb_build_object(
                          'order_id', o.id,
                          'reference', public.trade_order_reference(o.id),
                          'shop_id', o.pickup_shop_id,
                          'shop_name', s.shop_name,
                          'collector', public.trade_order_party(o) ->> 'name',
                          'stage', public.premise_order_stage(o),
                          'payment_cleared', public.trade_payment_cleared(o.tenant_id, o.id),
                          'units', u.units,
                          'goods_value', u.value,
                          'handling_fee', round(u.units * v_rate, 2),
                          'lines', coalesce((select jsonb_agg(jsonb_build_object('sku_code', i.sku_code,
                                                                                 'product_name', p.product_name,
                                                                                 'size_label', p.size_label, 'qty', i.qty)
                                                              order by p.product_name, i.sku_code)
                                               from public.order_items i
                                               left join public.central_products p on p.tenant_id = i.tenant_id
                                                                                  and p.sku_code = i.sku_code
                                              where i.tenant_id = o.tenant_id and i.order_id = o.id), '[]'::jsonb),
                          'placed_at', o.created_at,
                          'ready_at', f.dispatched_at,
                          'code_attempts_remaining', 5 - coalesce(f.code_failed_attempts, 0),
                          'code_locked_until', case when f.code_locked_until > now() then f.code_locked_until end,
                          'collected_at', f.delivered_at,
                          'credited', (select coalesce(sum(c.amount), 0) from public.shop_stock_credits c
                                        where c.tenant_id = o.tenant_id and c.order_id = o.id
                                          and c.kind in ('STOCK_REPLACEMENT', 'HANDLING'))) as row,
                        o.created_at as at
                   from public.orders o
                   join public.retail_shops s on s.id = o.pickup_shop_id
                   left join public.trade_fulfilments f on f.tenant_id = o.tenant_id and f.order_id = o.id
                   cross join lateral (select coalesce(sum(i.qty), 0) as units,
                                              coalesce(sum(round(i.qty * i.unit_price, 2)), 0) as value
                                         from public.order_items i
                                        where i.tenant_id = o.tenant_id and i.order_id = o.id) u
                  where o.tenant_id = v_me.tenant_id and o.pickup_shop_id = any (v_shops)
                    and (o.status in ('PENDING', 'IN_TRANSIT')
                         or (o.status = 'DELIVERED' and f.delivered_at > now() - interval '7 days'))
                  order by o.created_at desc limit 50) r), '[]'::jsonb),
    'credits', coalesce((select jsonb_agg(x.row order by x.name) from (select jsonb_build_object(
                  'shop_id', s.id,
                  'shop_name', s.shop_name,
                  'stock_replacement', coalesce(sum(c.amount) filter (where c.kind = 'STOCK_REPLACEMENT'), 0),
                  'handling', coalesce(sum(c.amount) filter (where c.kind = 'HANDLING'), 0),
                  'redeemed', coalesce(-sum(c.amount) filter (where c.kind = 'REDEMPTION'), 0),
                  'available', coalesce(sum(c.amount), 0)) as row, s.shop_name as name
                  from public.retail_shops s
                  join public.shop_stock_credits c on c.retail_shop_id = s.id and c.tenant_id = v_me.tenant_id
                 where s.id = any (v_shops)
                 group by s.id, s.shop_name) x), '[]'::jsonb),
    'redeemable', coalesce((select jsonb_agg(jsonb_build_object(
                     'order_id', o.id,
                     'reference', public.trade_order_reference(o.id),
                     'shop_id', o.retail_shop_id,
                     'total_amount', o.total_amount,
                     'credit_applied', public.trade_order_credit_applied(o.tenant_id, o.id),
                     'to_pay', o.total_amount - public.trade_order_credit_applied(o.tenant_id, o.id),
                     'placed_at', o.created_at) order by o.created_at desc)
                     from public.orders o
                    where o.tenant_id = v_me.tenant_id and o.retail_shop_id = any (v_shops)
                      and o.channel = 'FIELD_SALES' and o.settlement_method = 'BANK_TRANSFER'
                      and o.status = 'PENDING' and not public.trade_payment_cleared(o.tenant_id, o.id)), '[]'::jsonb));
end;
$$;
revoke all on function public.get_shop_pickups() from public, anon;
grant execute on function public.get_shop_pickups() to authenticated;

-- ── 15. B8 functions that learn about premises and stock credit ───────
-- (copied from their latest versions; only the marked lines change)

-- B9: the reply names the codes purpose (a pickup counter or a delivery)
create or replace function public.dispatch_trade_order(p_idempotency_key uuid, p_order_id uuid,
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
  return v_reply || jsonb_build_object('code', v_code, 'destination_email', v_email,
                                       'code_purpose', public.trade_code_purpose(v_order), 'replayed', false);
end;
$$;

-- B9: the reply names the codes purpose (a pickup counter or a delivery)
create or replace function public.resend_trade_delivery_code(p_idempotency_key uuid, p_order_id uuid, p_gateway_proof text)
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
  return v_reply || jsonb_build_object('code', v_code, 'destination_email', v_email,
                                       'code_purpose', public.trade_code_purpose(v_order), 'replayed', false);
end;
$$;

-- B9: Finance clears what is left after the shops stock credit
create or replace function public.approve_trade_order_payment(p_idempotency_key uuid, p_order_id uuid, p_reference text)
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
  v_to_pay numeric(15,2);  -- B9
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
  -- B9: a shop's stock credit pays part (or all) of it
  v_to_pay := v_order.total_amount - public.trade_order_credit_applied(v_order.tenant_id, v_order.id);
  if v_to_pay <= 0 then
    raise exception 'this order''s transfer is already cleared' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.trade_payment_clearances c where c.tenant_id = v_order.tenant_id and c.transfer_reference = v_ref) then
    raise exception 'that transfer reference already cleared another order' using errcode = '23505';
  end if;

  insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
  values (v_order.id, v_order.tenant_id, v_ref, v_to_pay, v_me.profile_id)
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
    jsonb_build_object('payment', 'CLEARED', 'transfer_reference', v_ref, 'amount', v_to_pay),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'order_id', v_order.id, 'reference', v_tref, 'transfer_reference', v_ref,
    'amount', v_to_pay, 'cleared_at', v_row.cleared_at));
end;
$$;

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
       -- B8c: Finance cleared its bank transfer; B9: or a stock credit paid it
       and not public.trade_payment_cleared(o.tenant_id, o.id)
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

create or replace function public.stockist_cob_compute(p_tenant uuid, p_warehouse uuid, p_date date, p_actor uuid)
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
                                      and not public.payment_for_monvelo(p)), 0)
                          -- B9: a shop's stock credit is money in, as a clearance is
                          + public.trade_order_credit_applied(o.tenant_id, o.id))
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

-- B9: the premise retailer keeps a payout profile too
create or replace function public.upsert_agent_payout_profile(p_idempotency_key uuid, p_phone text, p_bvn text,
                                                   p_bank_code text, p_account_number text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(
              array['ASA', 'DSA', 'ZSA', 'DSM', 'TM', 'ZSM', 'STOCKIST', 'PREMISE_RETAILER']::public.tenant_role_enum[]);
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

-- B9: the premise retailer keeps a payout profile too
create or replace function public.get_my_payout_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(
         array['ASA', 'DSA', 'ZSA', 'DSM', 'TM', 'ZSM', 'STOCKIST', 'PREMISE_RETAILER']::public.tenant_role_enum[]);
begin
  return public.payout_profile_summary(v_me.profile_id);
end;
$$;
