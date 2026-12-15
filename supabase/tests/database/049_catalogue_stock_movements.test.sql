-- Addendum A6 §16.3, §16.4 (Monvelo Step 1c, Task 4) — the catalogue and stock
-- movements cite a current CATALOGUE / STOCK contact-report decision, every
-- movement is one insert-only row, and a catalog guard proves that no function
-- writes the guarded tables without citing a decision or being named here.
begin;
create extension if not exists pgtap with schema extensions;

select plan(85);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- tenant A = TEAFAIR: 1 CSM · 2 ZSM · 3 LOGISTICS_MANAGER · 4 TENANT_ADMIN · 5 TM · 6 DSA
-- tenant B (Unilever): 7 ZSM · 8 CSM
insert into public.tenants (id, name, code) values
  ('10000000-0000-0000-0000-000000000002', 'Unilever Nigeria', 'UNILEVER');
insert into auth.users (id, phone, phone_confirmed_at)
select ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '234800000' || lpad(n::text, 4, '0'), now()
  from generate_series(1, 8) n;
insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('30000000-0000-0000-0000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'Lagos', 'LA'),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Lagos', 'LA');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('40000000-0000-0000-0000-000000000001', '7eaf0000-0000-4000-8000-000000000001',
   '30000000-0000-0000-0000-000000000001', 'Ikeja');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, reports_to_id, status, is_primary) values
  ('50000000-0000-0000-0000-000000000001', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000001',
   'CLIENT_SERVICE_MANAGER', null, null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000002', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000002',
   'ZSM', null, null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000003', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000003',
   'LOGISTICS_MANAGER', null, null, '50000000-0000-0000-0000-000000000001', 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000004', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000004',
   'TENANT_ADMIN', null, null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000005', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000005',
   'TM', null, '40000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000006', '7eaf0000-0000-4000-8000-000000000001', '20000000-0000-0000-0000-000000000006',
   'DSA', null, '40000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000005', 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000007',
   'ZSM', null, null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000008',
   'CLIENT_SERVICE_MANAGER', null, null, null, 'ACTIVE', true);
insert into public.warehouses (id, tenant_id, name, kind, territory_id) values
  ('70000000-0000-0000-0000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'CENTRAL-A', 'CENTRAL', null),
  ('70000000-0000-0000-0000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'REG-IKEJA', 'REGIONAL',
   '40000000-0000-0000-0000-000000000001'),
  ('70000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000002', 'CENTRAL-B', 'CENTRAL', null);

create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
create function pg_temp.k(n integer) returns uuid language sql as
  $$ select ('d0000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function pg_temp.k(integer) to authenticated;
create function pg_temp.u(n integer) returns uuid language sql as
  $$ select ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function pg_temp.u(integer) to authenticated;

-- a report with one decision of each subject the tests cite
create function pg_temp.rep(p_sup uuid default null) returns jsonb language sql as $$
  select jsonb_build_object(
    'met_at', now() - interval '1 hour', 'channel', 'MEETING',
    'attendees', jsonb_build_array(jsonb_build_object('name', 'Ada', 'side', 'TEAFAIR')),
    'summary', 'Agreed terms, settings, fee and catalogue.', 'supersedes_id', p_sup,
    'decisions', jsonb_build_array(
      jsonb_build_object('subject', 'CATALOGUE', 'text', 'Catalogue'),
      jsonb_build_object('subject', 'STOCK', 'text', 'Stock')),
    'recipients', jsonb_build_array(
      jsonb_build_object('name', 'Chidi', 'channel', 'WHATSAPP', 'address', '+2348031112222')));
$$;
grant execute on function pg_temp.rep(uuid) to authenticated;

-- cd: named decisions; cr: named reports
create temp table cr (n text primary key, id uuid);
create temp table cd (n text, subject text, id uuid, primary key (n, subject));
grant select on cr, cd to authenticated;

-- file (CSM), review (ZSM), request + upload stand-in + attach (CSM); keys kb..kb+3
create function pg_temp.cite(p_name text, p_tenant uuid, p_csm uuid, p_zsm uuid, p_kb integer,
                             p_sup uuid default null, p_finish boolean default true) returns void
language plpgsql as $$
declare v_rid uuid; v_slot jsonb;
begin
  perform pg_temp.act_as(p_csm, p_tenant);
  v_rid := (public.file_contact_report(pg_temp.k(p_kb), pg_temp.rep(p_sup)) ->> 'report_id')::uuid;
  perform set_config('role', 'postgres', true);
  insert into cr values (p_name, v_rid);
  insert into cd select p_name, d.subject, d.id from public.contact_report_decisions d where d.report_id = v_rid;
  if not p_finish then return; end if;
  perform pg_temp.act_as(p_zsm, p_tenant);
  perform public.review_contact_report(pg_temp.k(p_kb + 1), v_rid, 'APPROVED');
  perform pg_temp.act_as(p_csm, p_tenant);
  v_slot := public.request_contact_report_hard_copy(pg_temp.k(p_kb + 2), v_rid, 'application/pdf', 1000);
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, metadata)
  values ('contact-reports', v_slot ->> 'storage_path', jsonb_build_object('size', '1000', 'mimetype', 'application/pdf'));
  perform pg_temp.act_as(p_csm, p_tenant);
  perform public.attach_contact_report_hard_copy(pg_temp.k(p_kb + 3), (v_slot ->> 'hard_copy_id')::uuid);
  perform set_config('role', 'postgres', true);
end; $$;

create function pg_temp.d(p_n text, p_subject text) returns uuid language sql as
  $$ select id from cd where n = p_n and subject = p_subject $$;
grant execute on function pg_temp.d(text, text) to authenticated;
select pg_temp.cite('A', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(1), pg_temp.u(2), 100);
select pg_temp.cite('B', '10000000-0000-0000-0000-000000000002', pg_temp.u(8), pg_temp.u(7), 130);
reset role;

create function pg_temp.w(n integer) returns uuid language sql as
  $$ select ('70000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function pg_temp.w(integer) to authenticated;
create function pg_temp.qty(p_wh integer) returns numeric language sql as
  $$ select quantity from public.inventory_batches where warehouse_id = pg_temp.w(p_wh) and batch_number = 'B1' and sku_code = 'PUR-200' $$;
grant execute on function pg_temp.qty(integer) to authenticated;
-- the detail of a refused call, for the TF001 assertions
create function pg_temp.detail_of(p_sql text) returns text language plpgsql as $$
declare v_d text;
begin
  execute p_sql;
  return 'no error';
exception when others then
  get stacked diagnostics v_d = pg_exception_detail;
  return v_d;
end; $$;
grant execute on function pg_temp.detail_of(text) to authenticated;

-- ── catalogue ───────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.u(1), '7eaf0000-0000-4000-8000-000000000001');
select is(public.upsert_catalogue_product(pg_temp.k(300), pg_temp.d('A', 'CATALOGUE'), jsonb_build_object(
    'sku_code', 'PUR-200', 'product_name', 'Purerigin 200ml', 'brand', 'Purerigin', 'category', 'Oil',
    'sale_category', 'COSMETICS', 'unit_price', 5000, 'wholesale_price', 4000, 'nafdac_number', 'LG-IKJ-02-2134',
    'carton_units', 12, 'break_bulk_units', 3)) ->> 'created',
  'true', 'the CSM creates a COSMETICS product with a NAFDAC number');
select is(public.upsert_catalogue_product(pg_temp.k(301), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'wholesale_price', 4100)) ->> 'created',
  'false', 'an update of the wholesale price is not a creation');
reset role;
select is((select wholesale_price::text || ':' || (decision_id = pg_temp.d('A', 'CATALOGUE'))::text || ':' || brand
             from public.central_products where sku_code = 'PUR-200'),
  '4100.00:true:Purerigin', 'the given key changed, the others stayed, and decision_id is set');
select is((select (before ->> 'wholesale_price') || '>' || (after ->> 'wholesale_price')
             from public.audit_logs where operation = 'upsert_catalogue_product' and idempotency_key = pg_temp.k(301)),
  '4000.00>4100.00', 'the audit row holds the before and after rows');

select pg_temp.act_as(pg_temp.u(1), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(302), pg_temp.d('A', 'CATALOGUE'), jsonb_build_object(
    'sku_code', 'PUR-NONAF', 'product_name', 'No number', 'brand', 'Purerigin', 'category', 'Oil',
    'sale_category', 'COSMETICS', 'unit_price', 1, 'wholesale_price', 1))$$,
  '23514', null, 'a COSMETICS product without a NAFDAC number breaks the CHECK');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(303), pg_temp.d('A', 'CATALOGUE'), jsonb_build_object(
    'sku_code', 'SIM-1', 'product_name', 'SIM', 'brand', 'X', 'category', 'Airtime',
    'sale_category', 'TELECOM', 'unit_price', 1, 'wholesale_price', 1))$$,
  'P0001', null, 'TELECOM for a non-Sureach tenant keeps the existing refusal');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(304), pg_temp.d('A', 'STOCK'),
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  'P0001', 'cite a decision on CATALOGUE', 'a STOCK decision is refused');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(305), null,
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  'P0001', 'cite the contact report decision that agreed this catalogue change', 'no decision is refused');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(306), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'tenant_id', '10000000-0000-0000-0000-000000000002'))$$,
  'P0001', 'unknown product field tenant_id', 'a tenant_id key is refused');
select pg_temp.act_as(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(307), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  '42501', null, 'a ZSM cannot change the catalogue');
select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(308), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  '42501', null, 'a logistics manager cannot change the catalogue');
select pg_temp.act_as(pg_temp.u(4), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(309), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  '42501', null, 'a TENANT_ADMIN cannot change the catalogue');
select pg_temp.act_as(pg_temp.u(8), '10000000-0000-0000-0000-000000000002');
select throws_ok($$select public.upsert_catalogue_product(pg_temp.k(310), pg_temp.d('A', 'CATALOGUE'),
    jsonb_build_object('sku_code', 'PUR-200', 'unit_price', 1))$$,
  '42501', 'decision not found', 'another tenant''s CSM cannot cite tenant A''s decision');

-- ── stock ───────────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select is(public.record_stock_receipt(pg_temp.k(320), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 24,
    timestamptz '2027-06-30 00:00+00') ->> 'quantity', '24.000', 'the LM receives 24 units into batch B1');
select is(public.record_stock_receipt(pg_temp.k(321), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 24, null) ->> 'quantity',
  '48.000', 'receiving again adds to 48');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(322), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 1,
    timestamptz '2028-01-01 00:00+00')$$,
  'P0001', 'this batch already has a different expiry', 'a different expiry on an existing batch is refused');
select is(public.record_stock_receipt(pg_temp.k(321), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 24, null) ->> 'quantity',
  '48.000', 'a replayed receipt returns the first answer');
reset role;
select is(pg_temp.qty(1), 48.000, 'and adds nothing');

select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select is(public.record_stock_transfer(pg_temp.k(323), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 12) ->> 'quantity',
  '36.000', 'transferring 12 leaves 36 at the source');
reset role;
select is(pg_temp.qty(2), 12.000, 'and 12 at the regional warehouse');
select is((select count(*)::int from public.inventory_batches b1 join public.inventory_batches b2
             on b2.sku_code = b1.sku_code and b2.batch_number = b1.batch_number
            where b1.warehouse_id = pg_temp.w(1) and b2.warehouse_id = pg_temp.w(2)
              and b1.expires_at = b2.expires_at and b1.expires_at is not null), 1,
  'the destination batch has the source''s expiry');

select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_stock_transfer(pg_temp.k(324), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 100)$$,
  'TF001', 'insufficient stock', 'transferring 100 is insufficient stock');
select is(pg_temp.detail_of($$select public.record_stock_transfer(pg_temp.k(325), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 100)$$)::jsonb ->> 'available',
  '36', 'the detail names the available quantity');
select is(pg_temp.detail_of($$select public.record_stock_transfer(pg_temp.k(326), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 100)$$)::jsonb ->> 'requested',
  '100', 'and the requested quantity');
select is(pg_temp.detail_of($$select public.record_stock_transfer(pg_temp.k(327), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 100)$$)::jsonb ->> 'sku_code',
  'PUR-200', 'and the sku_code');
reset role;
select is(pg_temp.qty(1)::text || ':' || pg_temp.qty(2)::text, '36.000:12.000', 'a failed transfer leaves both batches unchanged');

select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_stock_transfer(pg_temp.k(328), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'NOPE', 1)$$,
  'TF001', 'insufficient stock', 'transferring from a batch that does not exist is insufficient stock');
select throws_ok($$select public.record_stock_adjustment(pg_temp.k(329), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', -40, 'breakage')$$,
  'TF001', 'insufficient stock', 'an adjustment of -40 is insufficient stock');
select throws_ok($$select public.record_stock_adjustment(pg_temp.k(330), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', -1, null)$$,
  'P0001', 'a reason is required for an adjustment', 'an adjustment without a reason is refused');
select is(public.record_stock_adjustment(pg_temp.k(331), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', -6, 'breakage') ->> 'quantity',
  '30.000', 'an adjustment of -6 leaves 30');

-- refusals
select throws_ok($$select public.record_stock_receipt(pg_temp.k(332), pg_temp.d('A', 'STOCK'), pg_temp.w(9), 'PUR-200', 'B1', 1, null)$$,
  '42501', 'warehouse not found in this tenant', 'a warehouse of tenant B is refused');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(333), pg_temp.d('A', 'CATALOGUE'), pg_temp.w(1), 'PUR-200', 'B1', 1, null)$$,
  'P0001', 'cite a decision on STOCK', 'a CATALOGUE decision is refused');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(334), null, pg_temp.w(1), 'PUR-200', 'B1', 1, null)$$,
  'P0001', 'cite the contact report decision that agreed this stock movement', 'no decision is refused');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(335), pg_temp.d('B', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 1, null)$$,
  '42501', 'decision not found', 'another tenant''s decision is refused');
select pg_temp.act_as(pg_temp.u(4), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(336), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 1, null)$$,
  '42501', null, 'a TENANT_ADMIN cannot receive stock');
select throws_ok($$select public.record_stock_transfer(pg_temp.k(337), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 1)$$,
  '42501', null, 'a TENANT_ADMIN cannot transfer stock');
select throws_ok($$select public.record_stock_adjustment(pg_temp.k(338), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 1, 'x')$$,
  '42501', null, 'a TENANT_ADMIN cannot adjust stock');
select pg_temp.act_as(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(339), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 1, null)$$,
  '42501', null, 'a ZSM cannot receive stock');
select pg_temp.act_as(pg_temp.u(1), '7eaf0000-0000-4000-8000-000000000001');
select is(public.record_stock_receipt(pg_temp.k(340), pg_temp.d('A', 'STOCK'), pg_temp.w(2), 'PUR-200', 'B2', 5, null) ->> 'quantity',
  '5.000', 'the CSM may receive stock too');

-- replays, expiry mismatch on transfer, non-positive quantities, audit rows
select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select is(public.record_stock_transfer(pg_temp.k(323), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', 12) ->> 'quantity',
  '36.000', 'a replayed transfer returns the first answer');
reset role;
select is(pg_temp.qty(1)::text || ':' || pg_temp.qty(2)::text, '30.000:12.000', 'and moves nothing');
insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  ('7eaf0000-0000-4000-8000-000000000001', pg_temp.w(1), 'PUR-200', 'B3', 10, timestamptz '2027-01-01 00:00+00'),
  ('7eaf0000-0000-4000-8000-000000000001', pg_temp.w(2), 'PUR-200', 'B3', 0, timestamptz '2028-02-02 00:00+00');
select pg_temp.act_as(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$select public.record_stock_transfer(pg_temp.k(341), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B3', 1)$$,
  'P0001', 'this batch already has a different expiry', 'a transfer into a batch with a different expiry is refused');
select throws_ok($$select public.record_stock_receipt(pg_temp.k(342), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 0, null)$$,
  'P0001', 'quantity must be greater than zero', 'a receipt of zero is refused');
select throws_ok($$select public.record_stock_transfer(pg_temp.k(343), pg_temp.d('A', 'STOCK'), pg_temp.w(1), pg_temp.w(2), 'PUR-200', 'B1', -1)$$,
  'P0001', 'quantity must be greater than zero', 'a transfer of a negative quantity is refused');
select throws_ok($$select public.record_stock_adjustment(pg_temp.k(344), pg_temp.d('A', 'STOCK'), pg_temp.w(1), 'PUR-200', 'B1', 0, 'none')$$,
  'P0001', 'an adjustment must change the quantity', 'an adjustment of zero is refused');
reset role;
select is((select string_agg(operation, ',' order by operation) from public.audit_logs
            where idempotency_key in (pg_temp.k(320), pg_temp.k(323), pg_temp.k(331))),
  'record_stock_adjustment,record_stock_receipt,record_stock_transfer', 'a receipt, a transfer and an adjustment each write an audit row');
select is((select after ->> 'quantity' from public.audit_logs where idempotency_key = pg_temp.k(331)), '30.000',
  'the adjustment audit row holds the batch after');

-- ── movement records ────────────────────────────────────────────────────
reset role;
select is((select count(*)::int from public.stock_movements), 5,
  'one movement row per successful call (receipt x3, transfer, adjustment)');
select is((select string_agg(kind || ':' || quantity::text || ':' || (decision_id = pg_temp.d('A', 'STOCK'))::text, ',' order by created_at, kind)
             from public.stock_movements where kind = 'ADJUSTMENT'),
  'ADJUSTMENT:-6.000:true', 'a movement holds its kind, signed quantity and decision');
select throws_ok($$update public.stock_movements set quantity = 1$$, 'P0001', null, 'as postgres, update is refused');
select throws_ok($$delete from public.stock_movements$$, 'P0001', null, 'delete is refused');
select throws_ok($$truncate public.stock_movements$$, 'P0001', null, 'truncate is refused');
select throws_ok($$insert into public.stock_movements (tenant_id, kind, warehouse_id, to_warehouse_id, sku_code, batch_number, quantity, decision_id, recorded_by)
  values ('7eaf0000-0000-4000-8000-000000000001', 'TRANSFER', pg_temp.w(1), pg_temp.w(1), 'PUR-200', 'B1', 1, pg_temp.d('A', 'STOCK'), pg_temp.u(3))$$,
  '23514', null, 'a transfer to its own warehouse breaks the CHECK');
select throws_ok($$insert into public.stock_movements (tenant_id, kind, warehouse_id, sku_code, batch_number, quantity, decision_id, recorded_by)
  values ('7eaf0000-0000-4000-8000-000000000001', 'RECEIPT', pg_temp.w(1), 'PUR-200', 'B1', -1, pg_temp.d('A', 'STOCK'), pg_temp.u(3))$$,
  '23514', null, 'a receipt of a negative quantity breaks the CHECK');

select pg_temp.act_as(pg_temp.u(6), '7eaf0000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.stock_movements), 5, 'a DSA of the tenant reads the movements');
select throws_ok($$insert into public.stock_movements (tenant_id, kind, warehouse_id, sku_code, batch_number, quantity, decision_id, recorded_by)
  values ('7eaf0000-0000-4000-8000-000000000001', 'RECEIPT', pg_temp.w(1), 'PUR-200', 'B1', 1, pg_temp.d('A', 'STOCK'), pg_temp.u(6))$$,
  '42501', null, 'the API cannot write a movement');
select pg_temp.act_as(pg_temp.u(7), '10000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.stock_movements), 0, 'tenant B''s ZSM reads none');

-- ── zero unaudited backdoors (A6 §16.4; user, 2026-10-29) ───────────────
reset role;

-- one normaliser and one matcher, shared by the live scan and the negative controls:
-- strip block and line comments, drop double quotes, collapse whitespace, remove
-- whitespace around dots, lower-case.
create function pg_temp.norm(s text) returns text language sql immutable as $$
  select lower(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    s, '/\*.*?\*/', ' ', 'gs'), '--[^\n]*', ' ', 'g'), '"', '', 'g'), '\s+', ' ', 'g'), '\s*\.\s*', '.', 'g')) $$;
-- every guarded table a body writes (any schema prefix or none)
create function pg_temp.writes(s text) returns setof text language sql immutable as $$
  select distinct m[1] from regexp_matches(pg_temp.norm(s),
    '(?:insert into|update(?: only)?|delete from|merge into|truncate(?: table)?(?: only)?) (?:\w+\.)?(monvelo_brand_terms|monvelo_tenant_settings|monvelo_tenant_fee_terms|central_products|inventory_batches|stock_movements|operational_states|operational_state_events|tenant_operational_states|tenant_operational_state_events|stock_reservations|commission_rate_changes)\M',
    'g') as m $$;
-- dynamic SQL or COPY as a statement
create function pg_temp.dynamic(s text) returns boolean language sql immutable as $$
  select pg_temp.norm(s) ~ '(^|[;\s])execute (?:format|''|\$|\w)'
      or pg_temp.norm(s) ~ '(^|[;\s])copy (?:\(|(?:\w+\.)?\w+ (?:\([^)]*\) )?(?:from|to) )' $$;

-- negative controls: the matcher catches each disguise
select is((select array_agg(x) from pg_temp.writes('update "public"."inventory_batches" set quantity = 0') x), array['inventory_batches'],
  'control: quoted schema and table');
select is((select array_agg(x) from pg_temp.writes('insert into /* c */ inventory_batches values (1)') x), array['inventory_batches'],
  'control: a block comment inside the statement');
select is((select array_agg(x) from pg_temp.writes(E'update public . central_products\n set unit_price = 1') x), array['central_products'],
  'control: spaces around the dot and a line break');
select is((select array_agg(x) from pg_temp.writes('merge into stock_movements using s on true') x), array['stock_movements'],
  'control: merge into, no schema');
select is((select array_agg(x) from pg_temp.writes('update only public.monvelo_tenant_settings as t set enabled = true') x), array['monvelo_tenant_settings'],
  'control: update only with an alias');
select is((select count(*)::int from pg_temp.writes('-- update public.central_products' || E'\n' || 'select 1 /* delete from inventory_batches */')), 0,
  'control: comments alone are not writes');
select ok(pg_temp.dynamic('execute format(''update %I'', v_tbl)') and pg_temp.dynamic('begin execute ''x''; end')
      and pg_temp.dynamic('copy central_products from stdin') and not pg_temp.dynamic('raise exception ''upload the signed hard copy'''),
  'control: dynamic SQL and COPY are caught, a message about a hard copy is not');

-- every function and procedure outside system schemas and extensions
create temp table fns as
select n.nspname::text as sch, p.proname::text as proname,
       pg_get_function_identity_arguments(p.oid) as args,
       pg_temp.norm(p.prosrc) as body
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where p.prokind in ('f', 'p') and p.prosrc is not null
   and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
   and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e');

create temp table writes as
select f.sch, f.proname, f.args, f.body, w as tbl
  from fns f cross join lateral pg_temp.writes(f.body) w;

-- the subject each table's writers must cite
create temp table subjects (tbl text primary key, subject text not null);
insert into subjects values
  ('monvelo_brand_terms', 'BRAND_TERMS'), ('monvelo_tenant_settings', 'MONVELO_SETTINGS'),
  ('monvelo_tenant_fee_terms', 'FEES'), ('central_products', 'CATALOGUE'),
  ('inventory_batches', 'STOCK'), ('stock_movements', 'STOCK'),
  ('tenant_operational_states', 'DISTRIBUTION'), ('tenant_operational_state_events', 'DISTRIBUTION'),
  -- the platform switch cites no decision: its only writer is allowlisted below
  ('operational_states', 'PLATFORM_SWITCH'), ('operational_state_events', 'PLATFORM_SWITCH'),
  -- reservations cite no decision: the order is their evidence (operational writers below)
  ('stock_reservations', 'ORDER'),
  -- 2026-12-15 (second ruling): a premise commission rate change cites a FEES decision
  ('commission_rate_changes', 'FEES');

-- Named allowlist, each with its reason (A6 §16.4). No other function may write
-- these tables without citing the right decision. Order-driven stock writers are
-- the separate operational list below (A6 §18.1).
create temp table allowlist (proname text primary key, reason text not null);
insert into allowlist values
  ('propose_monvelo_brand_terms', 'a draft: PROPOSED terms have no effect until approved, and approval cites a decision'),
  ('set_state_operational', 'platform switch, audited with a required reason and insert-only history');

-- Operational writers (A6 §18.1; Task 6b): their evidence is the order itself.
-- They may write only inventory_batches.quantity and .quantity_reserved,
-- stock_reservations, and stock_movements rows of the two order kinds; the
-- check below reads every write statement in their bodies.
create temp table operational (proname text primary key, reason text not null);
insert into operational values
  ('stock_reserve_order', 'reserves an order''s lines at placement (place_web_order, place_trade_order)'),
  ('stock_consume_order', 'deducts an order''s reservations at dispatch (mark_order_dispatched)'),
  ('stock_release_order', 'releases an order''s reservations on cancel or refund (apply_paystack_refund, the sweep)'),
  ('record_order_return', 'restores goods that came back after dispatch, citing the order'),
  ('stock_hold_order', 'A6 §23.5: holds a financed trade order''s reservations through its supply date (a later expiry only)');
-- the order transitions that may call the internal reserve / consume / release / hold helpers
create temp table order_callers (proname text primary key, reason text not null);
insert into order_callers values
  ('place_web_order', 'web placement reserves'),
  ('place_trade_order', 'trade placement reserves'),
  ('request_monvelo_financing', 'A6 §23.5: a financed trade order is held through its supply date'),
  ('mark_order_dispatched', 'dispatch consumes'),
  ('confirm_trade_order', 'B8b: a depot confirms a trade order and holds its reservations until dispatch'),
  ('approve_trade_order_payment', 'B8c: Finance clears a bank transfer; the paid order keeps its reservations until fulfilled'),
  ('refuse_trade_order', 'B8b: a depot refuses a trade order before dispatch: cancelled and released'),
  ('dispatch_trade_order', 'B8b: a depot dispatches a confirmed cash or transfer trade order: consumed'),
  ('dispatch_monvelo_financing', 'Monvelo dispatch of a FUNDED financing consumes, citing the order (A6 §5 step 7)'),
  ('apply_paystack_refund', 'a refund before dispatch releases'),
  ('stock_reservation_sweep', 'an expired PENDING order is cancelled and released'),
  ('monvelo_cancel_trade_order', 'a trade order is cancelled with its financing (A6 §18.1; Tasks 7 and 8)'),
  ('monvelo_sweep_money', 'a FUNDED financing not delivered in 23 hours is REFUND_DUE: its order is cancelled and released (A6 §4.4)'),
  ('place_premise_order', 'B9: a premise order reserves at its depot or warehouse (never for a shop pickup)'),
  ('cancel_premise_order', 'B9: the retailer cancels an uncleared order: released'),
  ('apply_shop_stock_credit', 'B9: credit that pays a restock in full holds its stock like a Finance clearance');

-- every write statement an operational body makes that is not one of its permitted forms
create function pg_temp.op_violations(s text) returns setof text language sql immutable as $$
  select m[1] || ' ' || m[2]
    from regexp_matches(pg_temp.norm(s),
      '(insert into|update(?: only)?|delete from|merge into|truncate(?: table)?(?: only)?) (?:\w+\.)?(monvelo_brand_terms|monvelo_tenant_settings|monvelo_tenant_fee_terms|central_products|inventory_batches|stock_movements|operational_states|operational_state_events|tenant_operational_states|tenant_operational_state_events|stock_reservations|commission_rate_changes)\M([^;]*)',
      'g') as m
   where not (
         (m[2] = 'inventory_batches' and m[1] in ('update', 'update only')
           and substring(m[3] from '^(?: (?:as )?\w+)? set (.*)$') is not null
           and not exists (
             select 1 from regexp_matches(
                 split_part(split_part(split_part(substring(m[3] from '^(?: (?:as )?\w+)? set (.*)$'),
                   ' where ', 1), ' from ', 1), ' returning ', 1),
                 '(?:^|, ?)(\w+) ?=', 'g') as c
              where c[1] not in ('quantity', 'quantity_reserved')))
      or (m[2] = 'stock_reservations' and m[1] in ('insert into', 'update', 'update only'))
      or (m[2] = 'stock_movements' and m[1] = 'insert into'
           and m[3] ~ '''(sale_dispatch|order_return)''' and m[3] !~ '''(receipt|transfer|adjustment)''')) $$;
-- the live report over every function named on the operational list (overloads included)
create function pg_temp.op_report() returns text language sql stable as $$
  select string_agg(n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || '): ' || v,
                    '; ' order by p.proname, v)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join lateral pg_temp.op_violations(p.prosrc) v
   where p.proname in (select proname from operational)
     and n.nspname !~ '^pg_' and n.nspname <> 'information_schema' $$;

-- dynamic SQL or COPY, named separately: none may exist unless listed with a reason
create temp table dynamic_allowlist (sch text, proname text, reason text not null, primary key (sch, proname));
-- Supabase-owned platform functions (not ours to change; none names a guarded table, and
-- they run as the platform's own roles, not the API's).
insert into dynamic_allowlist values
  ('realtime', 'apply_rls', 'Realtime row filtering: builds read-only per-subscription SQL'),
  ('realtime', 'cast', 'Realtime type casting of a replicated value'),
  ('realtime', 'check_equality_op', 'Realtime filter operator check on a cast value'),
  ('realtime', 'send', 'Realtime broadcast: inserts into realtime.messages only'),
  ('realtime', 'send_binary', 'Realtime broadcast: inserts into realtime.messages only'),
  ('extensions', 'grant_pg_graphql_access', 'Supabase event trigger: grants on pg_graphql objects'),
  ('extensions', 'grant_pg_net_access', 'Supabase event trigger: grants on pg_net objects'),
  ('storage', 'list_objects_with_delimiter', 'Storage listing: reads storage.objects'),
  ('storage', 'search', 'Storage search: reads storage.objects'),
  ('storage', 'search_by_timestamp', 'Storage search: reads storage.objects');

select ok(exists (select 1 from writes where proname = 'set_monvelo_tenant_settings'),
  'positive control: the scan finds set_monvelo_tenant_settings');
select ok(exists (select 1 from writes where proname = 'record_stock_transfer')
      and exists (select 1 from writes where proname = 'upsert_catalogue_product'),
  'positive control: the scan finds the catalogue and stock RPCs');
select ok(exists (select 1 from writes where proname = 'set_state_operational' and tbl = 'operational_states')
      and exists (select 1 from writes where proname = 'set_tenant_operational_state' and tbl = 'tenant_operational_states'),
  'positive control: the scan finds both operational-state writers');
select is((select string_agg(w.sch || '.' || w.proname || '(' || w.args || ') writes ' || w.tbl, '; ' order by w.proname, w.tbl)
             from writes w join subjects s using (tbl)
            where w.proname not in (select proname from allowlist)
              and w.proname not in (select proname from operational)
              and not (w.args ~ 'p_decision_id uuid'
                       and w.body ~ ('assert_citable_decision\([^;]*''' || lower(s.subject) || ''''))),
  null, 'every writer cites a decision of the right subject (or is on the allowlist)');
select is((select string_agg(proname, ', ') from allowlist where proname not in (select proname from writes)), null,
  'every allowlist entry still writes a guarded table (no stale entries)');

-- ── the operational writers (A6 §18.1) ──────────────────────────────────
select is((select array_agg(x order by x) from pg_temp.op_violations(
    'update public.inventory_batches set quantity = quantity - 1, quantity_reserved = quantity_reserved - 1 where id = x;'
    || ' insert into public.stock_reservations (quantity) values (1);'
    || ' update stock_reservations set status = ''RELEASED'' where id = x;'
    || ' insert into stock_movements (kind, order_id) values (''SALE_DISPATCH'', o);'
    || ' insert into public.stock_movements (kind, order_id) values (''ORDER_RETURN'', o)') x), null,
  'control: the permitted operational forms pass');
select is((select array_agg(x order by x) from pg_temp.op_violations(
    'update inventory_batches b set expires_at = null where b.id = x;'
    || ' update inventory_batches set quantity = 0, batch_number = ''x'' where id = x;'
    || ' insert into inventory_batches values (1);'
    || ' insert into public.stock_movements (kind) values (''RECEIPT'');'
    || ' delete from stock_reservations;'
    || ' update public.central_products set unit_price = 0') x),
  array['delete from stock_reservations', 'insert into inventory_batches', 'insert into stock_movements',
        'update central_products', 'update inventory_batches', 'update inventory_batches'],
  'control: any other column, table, kind or verb is caught');
select ok(exists (select 1 from writes where proname = 'stock_consume_order' and tbl = 'inventory_batches')
      and exists (select 1 from writes where proname = 'stock_consume_order' and tbl = 'stock_movements')
      and exists (select 1 from writes where proname = 'stock_reserve_order' and tbl = 'stock_reservations')
      and exists (select 1 from writes where proname = 'record_order_return' and tbl = 'stock_movements'),
  'positive control: the scan finds the operational stock writers');
select is(pg_temp.op_report(), null,
  'operational writers write only quantity, quantity_reserved, reservations and order-kind movements');
select is((select string_agg(proname, ', ') from operational where proname not in (select proname from writes)), null,
  'every operational entry still writes a guarded table (no stale entries)');
select is((select string_agg(sch || '.' || proname, ', ' order by proname) from fns
            where body ~ 'stock_(reserve|consume|release|hold)_order\('
              and proname not in (select proname from order_callers)), null,
  'only the named order transitions call the reserve, consume and release helpers');
select is((select string_agg(c.proname, ', ') from order_callers c
            where not exists (select 1 from fns f where f.proname = c.proname
                                and f.body ~ 'stock_(reserve|consume|release|hold)_order\(')), null,
  'every named order transition still calls one (no stale entries)');
select is((select string_agg(p.proname || ' ' || r, ', ')
             from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('stock_reserve_order', 'stock_consume_order', 'stock_release_order', 'stock_reservation_sweep')
              and has_function_privilege(r, p.oid, 'execute')), null,
  'the helpers and the sweep have no API grant');
select ok((select bool_and(pg_get_function_identity_arguments(p.oid) ~ 'p_order_id uuid')
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'record_order_return'),
  'record_order_return cites its order');
-- a planted operational writer touching the catalogue fails the check
create function public.stock_release_order(p_planted text) returns void language plpgsql
  set search_path = public, pg_temp as $f$
begin
  update public.central_products set unit_price = 0 where sku_code = p_planted;
end $f$;
select is(pg_temp.op_report(), 'public.stock_release_order(p_planted text): update central_products',
  'negative control: a planted operational writer that updates central_products is reported');
drop function public.stock_release_order(text);
select is(pg_temp.op_report(), null, 'and the report is clean once it is gone');
select is((select string_agg(sch || '.' || proname, ', ' order by proname) from fns
            where pg_temp.dynamic(body) and (sch, proname) not in (select sch, proname from dynamic_allowlist)),
  null, 'no function uses dynamic SQL or COPY unless it is on the named dynamic-SQL allowlist');
select is((select string_agg(sch || '.' || proname, ', ') from dynamic_allowlist
            where (sch, proname) not in (select sch, proname from fns where pg_temp.dynamic(body))), null,
  'every dynamic-SQL allowlist entry still uses dynamic SQL');

-- table grants: no API role writes a guarded table directly
select is((select string_agg(grantee || ' ' || table_name || ' ' || privilege_type, '; ' order by table_name, grantee, privilege_type)
             from information_schema.role_table_grants
            where table_schema = 'public' and grantee in ('anon', 'authenticated')
              and table_name in ('monvelo_brand_terms', 'monvelo_tenant_settings', 'monvelo_tenant_fee_terms',
                                 'central_products', 'inventory_batches', 'stock_movements',
                                 'operational_states', 'operational_state_events',
                                 'tenant_operational_states', 'tenant_operational_state_events', 'stock_reservations',
                                 'commission_rate_changes')
              and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  null, 'anon and authenticated hold no write privilege on a guarded table');
select is((select count(*)::int from information_schema.role_table_grants
            where table_schema = 'public' and grantee = 'service_role' and table_name in ('stock_movements', 'stock_reservations')
              and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')), 0,
  'service_role holds no write privilege on stock_movements or stock_reservations');
-- service_role keeps its write grants on the five older tables: the integration fixtures
-- seed them through the service-role client. Pinned, so a new grant or table shows up here.
select is((select string_agg(distinct table_name, ', ' order by table_name)
             from information_schema.role_table_grants
            where table_schema = 'public' and grantee = 'service_role'
              and table_name in ('monvelo_brand_terms', 'monvelo_tenant_settings', 'monvelo_tenant_fee_terms',
                                 'central_products', 'inventory_batches', 'stock_movements',
                                 'operational_states', 'operational_state_events',
                                 'tenant_operational_states', 'tenant_operational_state_events', 'stock_reservations',
                                 'commission_rate_changes')
              and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  'central_products, inventory_batches, monvelo_brand_terms, monvelo_tenant_fee_terms, monvelo_tenant_settings',
  'service_role write grants on guarded tables are exactly the known five (integration fixtures)');

select * from finish();
rollback;
