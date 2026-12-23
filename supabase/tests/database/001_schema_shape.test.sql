-- Phase 1 — the schema exists in the shape Spec A §6 defines.
begin;
create extension if not exists pgtap with schema extensions;

select plan(65);

-- extensions (§14 phase 1)
select has_extension('pgcrypto');
select has_extension('postgis');
select has_extension('pg_cron');

-- the 33 Spec A tables (§6.1) + web_referral_codes (addendum A1) + order_contacts (addendum A2)
-- + the four support tables (addendum A3) + the three chat tables (addendum A4)
select tables_are('public', array[
  -- tenancy and identity (6)
  'tenants', 'tenant_settings', 'tenant_users', 'profiles',
  'user_secure_profiles', 'devices',
  -- geography and shared network (7)
  'zones', 'territories', 'retail_shops', 'tenant_shop_coverage',
  'routes', 'route_waypoints', 'field_check_ins',
  -- catalogue and inventory (4)
  'warehouses', 'brand_approval_policies', 'central_products',
  'inventory_batches',
  -- commerce (6) + web storefront (1, addendum A1) + buyer contacts (1, addendum A2)
  'requisitions', 'requisition_items', 'orders', 'order_items',
  'retail_stock_pickups', 'retail_stock_pickup_items', 'web_referral_codes', 'order_contacts',
  -- Nigerian locations (2, Spec D1 §3.1) + territory coverage (1, §3.2)
  'ng_states', 'ng_lgas', 'territory_coverage',
  -- money and the liquidity engine (6)
  'web_pos_partners', 'payments', 'web_commissions', 'web_pos_venues',
  'cash_audit_batches',
  -- platform (4)
  'otp_challenges', 'idempotency_logs', 'audit_logs', 'notifications',
  -- web chat and ticketing (4, addendum A3)
  'support_tickets', 'support_ticket_secrets', 'support_ticket_contacts', 'support_messages',
  -- internal staff messaging (3, addendum A4)
  'chat_channels', 'chat_messages', 'chat_read_state',
  -- refund policy versions (1, addendum A5)
  'refund_policies',
  -- WhatsApp phone verification at checkout (1, addendum A5)
  'web_phone_verifications',
  -- message delivery log (1, addendum A5)
  'notification_logs',
  -- photo upload slots (1, addendum A5)
  'upload_slots',
  -- Storage purge queue (1, addendum A5)
  'storage_purge_queue',
  -- web-order fulfilment (1, addendum A5)
  'order_fulfilments',
  -- per-tenant sale categories (1, NCC licence)
  'tenant_allowed_categories',
  -- areas under territories (1, addendum A6)
  'areas',
  -- Monvelo tenant settings, brand terms and fee terms (3, addendum A6)
  'monvelo_tenant_settings', 'monvelo_brand_terms', 'monvelo_tenant_fee_terms',
  -- Monvelo fintech agents and their staff logins (2, addendum A6)
  'monvelo_agents', 'monvelo_agent_members',
  -- Monvelo shop enrolment, consent challenges and nominations (3, addendum A6)
  'monvelo_shop_enrolments', 'monvelo_consent_challenges', 'monvelo_agent_nominations',
  -- contact reports, decisions, recipients and the send log (4, addendum A6 §16.4)
  'contact_reports', 'contact_report_decisions', 'contact_report_recipients', 'contact_report_deliveries',
  -- ZSM review and the signed hard copy of a contact report (2, addendum A6 §16.4)
  'contact_report_reviews', 'contact_report_hard_copies',
  -- insert-only stock movements (1, addendum A6 §16.3)
  'stock_movements',
  -- Monvelo platform settings, supply days and pledges (3, addendum A6)
  'monvelo_platform_settings', 'monvelo_supply_days', 'monvelo_pledges',
  -- operational states: platform switch, brand opt-in and their insert-only histories (4, addendum A6 §18.4)
  'operational_states', 'operational_state_events', 'tenant_operational_states', 'tenant_operational_state_events',
  -- stock reserved per order line and batch (1, addendum A6 §18.1)
  'stock_reservations',
  -- Monvelo financings, their brand lines, shop limits and the limit history (4, addendum A6 §4.4, §7.2)
  'monvelo_financings', 'monvelo_financing_lines', 'monvelo_shop_limits', 'monvelo_shop_limit_events',
  -- Monvelo claims, one open per financing (1, addendum A6 §7.1)
  'monvelo_financing_claims',
  -- the insert-only tenant ledger (1, addendum A6 §16.5)
  'monvelo_tenant_ledger_entries',
  -- Monvelo funding: the rebate payables, their per-brand lines and the operator's flags (3, addendum A6 §4.4, §7.4)
  'monvelo_rebate_payables', 'monvelo_rebate_payable_lines', 'monvelo_flags',
  -- the shop owner's one-time codes for delivery and repayment (1, addendum A6 §4.4)
  'monvelo_owner_challenges',
  -- repayments recorded by the funder's member and confirmed by the shop owner (1, addendum A6 §4.4, §5 step 9)
  'monvelo_repayments',
  -- claims held for a market maker (1, addendum A6 §20)
  'monvelo_claim_holds',
  -- A7: tenant support tickets and the email outbox
  'email_outbox', 'tenant_support_tickets', 'tenant_support_ticket_messages',
  -- Addendum A8: Monvelo cover
  'monvelo_insurers', 'monvelo_insurance_products', 'monvelo_shop_policies', 'monvelo_financing_cover',
  'monvelo_financing_line_cover', 'monvelo_order_git_cover', 'monvelo_premium_payables', 'monvelo_rebate_topups',
  'monvelo_insurance_claims', 'monvelo_insurance_declarations', 'monvelo_insurer_events',
  'monvelo_terms_versions', 'monvelo_terms_acceptances',
  -- A6 §23.4: pairing history
  'monvelo_shop_pairings',
  -- B8b: trade fulfilment, the owner's delivery codes, the payout profile
  'trade_fulfilments', 'trade_delivery_codes', 'agent_payout_profiles',
  -- B8c: Finance's bank-transfer clearances
  'trade_payment_clearances',
  -- B8d: consignment SLAs, the logistics release, handling fees, realtime nudges, the daily close of business
  'stockist_slas', 'trade_stock_releases', 'stockist_handling_fees', 'trade_live_signals',
  'daily_stock_reconciliations', 'daily_stock_reconciliation_lines',
  'dsa_premise_retailers', 'retailer_shop_pairings', 'premise_sales_attributions', 'shop_stock_credits',
  -- 2026-12-15: governed premise commission rate changes
  'commission_rate_changes',
  -- G1 (2026-12-16): the account-invite request log
  'account_invite_requests',
  -- 2026-12-24: request details of platform staff audit rows
  'audit_log_requests'
], 'public holds exactly the 121 tables');

-- every table has RLS enabled, even before Phase 2 adds policies:
-- no table is ever readable by accident between phases
select is(
  (select count(*)::int from pg_tables
    where schemaname = 'public' and rowsecurity),
  121, 'RLS is enabled on all 121 tables');

-- enums (§6.2)
select enum_has_labels('public', 'platform_role_enum', array['PLATFORM_SUPER_ADMIN','MONVELO_OPERATOR','MONVELO_FINANCE']);
select enum_has_labels('public', 'tenant_role_enum',
  array['ZSM','TM','ASM','DSM','DSA','POS_AGENT','RETAIL_SHOP_OWNER','ZSA','ASA','CLIENT_SERVICE_MANAGER','TENANT_ADMIN','LOGISTICS_MANAGER','STOCKIST', 'FINANCE_OFFICER', 'PREMISE_RETAILER']);
select enum_has_labels('public', 'tenant_status_enum', array['ACTIVE','SUSPENDED','INACTIVE']);
select enum_has_labels('public', 'tenant_user_status_enum', array['ACTIVE','INVITED','DISABLED']);
select enum_has_labels('public', 'kyc_status_enum', array['UNVERIFIED','PENDING','VERIFIED','REJECTED']);
select enum_has_labels('public', 'density_category_enum',
  array['HIGH_DENSITY','MARKET_SQUARE','EVENT_CENTER','SUBURBAN']);
select enum_has_labels('public', 'gateway_provider_enum', array['PAYSTACK']);
select enum_has_labels('public', 'pos_network_enum', array['MONIEPOINT','OPAY','PALMPAY']);
select enum_has_labels('public', 'payment_status_enum',
  array['INITIATED','PROCESSING','SUCCESS','FAILED','REFUNDED']);
select enum_has_labels('public', 'commission_status_enum', array['SPLIT','SETTLED','DISPUTED']);
select enum_has_labels('public', 'warehouse_kind_enum', array['CENTRAL','REGIONAL','STOCKIST']);
select enum_has_labels('public', 'order_channel_enum', array['ONLINE','FIELD_SALES','RETAIL']);
select enum_has_labels('public', 'audit_source_enum', array['USER','SYSTEM','WEBHOOK','CRON','WEB']);
select enum_has_labels('public', 'venue_channel_enum',
  array['CHURCH','MOSQUE','HOSPITAL','OFFICE_COMPLEX','RESIDENTIAL_ESTATE',
        'EDUCATIONAL_INSTITUTION','EVENT_CENTER','TRANSIT_HUB','OPEN_MARKET','OTHER']);
select enum_has_labels('public', 'otp_purpose_enum', array['PICKUP_CONFIRM','POS_SETTLEMENT']);

-- decision 8: there is no global role column
select hasnt_column('public', 'profiles', 'user_role', 'profiles.user_role does not exist');
-- decision 16: the BVN hash is never on the peer-readable profile
select hasnt_column('public', 'profiles', 'bvn_nin_hash', 'profiles carries no BVN hash');
-- removed by the commission ruling
select hasnt_column('public', 'tenants', 'commission_rate', 'tenants.commission_rate is removed');

-- money is NUMERIC(15,2) (§6.9)
select col_type_is('public', 'central_products', 'unit_price', 'numeric(15,2)', 'central_products.unit_price is numeric(15,2)');
select col_type_is('public', 'central_products', 'wholesale_price', 'numeric(15,2)', 'central_products.wholesale_price is numeric(15,2)');
select col_type_is('public', 'requisitions', 'total_value', 'numeric(15,2)', 'requisitions.total_value is numeric(15,2)');
select col_type_is('public', 'orders', 'total_amount', 'numeric(15,2)', 'orders.total_amount is numeric(15,2)');
select col_type_is('public', 'order_items', 'unit_price', 'numeric(15,2)', 'order_items.unit_price is numeric(15,2)');
select col_type_is('public', 'order_items', 'line_total', 'numeric(15,2)', 'order_items.line_total is numeric(15,2)');
select col_type_is('public', 'payments', 'amount', 'numeric(15,2)', 'payments.amount is numeric(15,2)');
select col_type_is('public', 'web_commissions', 'amount', 'numeric(15,2)', 'web_commissions.amount is numeric(15,2)');
select col_type_is('public', 'cash_audit_batches', 'declared_cash_amount', 'numeric(15,2)', 'cash_audit_batches.declared_cash_amount is numeric(15,2)');
select col_type_is('public', 'cash_audit_batches', 'digital_collection_total', 'numeric(15,2)', 'cash_audit_batches.digital_collection_total is numeric(15,2)');

-- quantities are NUMERIC(14,3)
select col_type_is('public', 'inventory_batches', 'quantity', 'numeric(14,3)', 'inventory_batches.quantity is numeric(14,3)');
select col_type_is('public', 'requisition_items', 'requested_qty', 'numeric(14,3)', 'requisition_items.requested_qty is numeric(14,3)');
select col_type_is('public', 'requisition_items', 'approved_qty', 'numeric(14,3)', 'requisition_items.approved_qty is numeric(14,3)');
select col_type_is('public', 'requisition_items', 'fulfilled_qty', 'numeric(14,3)', 'requisition_items.fulfilled_qty is numeric(14,3)');
select col_type_is('public', 'order_items', 'qty', 'numeric(14,3)', 'order_items.qty is numeric(14,3)');
select col_type_is('public', 'retail_stock_pickup_items', 'quantity_picked', 'numeric(14,3)', 'retail_stock_pickup_items.quantity_picked is numeric(14,3)');

-- geometry columns (§6.4)
select col_type_is('public', 'zones', 'boundary', 'geometry(MultiPolygon,4326)', 'zones.boundary is geometry(MultiPolygon,4326)');
select col_type_is('public', 'territories', 'boundary', 'geometry(MultiPolygon,4326)', 'territories.boundary is geometry(MultiPolygon,4326)');
select col_type_is('public', 'retail_shops', 'location', 'geometry(Point,4326)', 'retail_shops.location is geometry(Point,4326)');
select col_type_is('public', 'route_waypoints', 'location', 'geometry(Point,4326)', 'route_waypoints.location is geometry(Point,4326)');
select col_type_is('public', 'field_check_ins', 'location', 'geometry(Point,4326)', 'field_check_ins.location is geometry(Point,4326)');

-- GIST indexes on every geometry column (§6.4)
select has_index('public', 'retail_shops', 'idx_retail_shops_geo', 'location'::name, 'gist index idx_retail_shops_geo');
select has_index('public', 'route_waypoints', 'idx_route_waypoints_geo', 'location'::name, 'gist index idx_route_waypoints_geo');
select has_index('public', 'field_check_ins', 'idx_field_checkins_geo', 'location'::name, 'gist index idx_field_checkins_geo');
select has_index('public', 'zones', 'idx_zones_boundary', 'boundary'::name, 'gist index idx_zones_boundary');
select has_index('public', 'territories', 'idx_territories_boundary', 'boundary'::name, 'gist index idx_territories_boundary');

-- audit indexes (§4.6)
select has_index('public'::name, 'audit_logs'::name, 'idx_audit_logs_tenant_time'::name, 'index idx_audit_logs_tenant_time');
select has_index('public'::name, 'audit_logs'::name, 'idx_audit_logs_entity'::name, 'index idx_audit_logs_entity');
select has_index('public'::name, 'audit_logs'::name, 'idx_audit_logs_idempotency'::name, 'index idx_audit_logs_idempotency');

-- versioned BVN hash (decision 17)
select has_column('public', 'user_secure_profiles', 'bvn_hash_version', 'public.user_secure_profiles.bvn_hash_version: has_column');
select has_column('public', 'user_secure_profiles', 'bvn_nin_hash_prev', 'public.user_secure_profiles.bvn_nin_hash_prev: has_column');
select has_column('public', 'user_secure_profiles', 'bvn_hash_prev_version', 'public.user_secure_profiles.bvn_hash_prev_version: has_column');

-- PIN and scope columns (§5.2, §5.5)
select has_column('public', 'tenant_users', 'zone_id', 'public.tenant_users.zone_id: has_column');
select has_column('public', 'tenant_users', 'pin_hash', 'public.tenant_users.pin_hash: has_column');
select has_column('public', 'tenant_users', 'pin_failed_attempts', 'public.tenant_users.pin_failed_attempts: has_column');
select has_column('public', 'tenant_users', 'pin_locked_until', 'public.tenant_users.pin_locked_until: has_column');

-- agent accountability (§6.10): NOT NULL on commerce, nullable on audit
select col_not_null('public', 'orders', 'teafair_agent_id', 'public.orders.teafair_agent_id: col_not_null');
select col_not_null('public', 'payments', 'teafair_agent_id', 'public.payments.teafair_agent_id: col_not_null');
select col_not_null('public', 'web_commissions', 'teafair_agent_id', 'public.web_commissions.teafair_agent_id: col_not_null');
select col_is_null('public', 'audit_logs', 'teafair_agent_id', 'public.audit_logs.teafair_agent_id: col_is_null');

-- brand tiers and escalation (decisions 18, 19)
select col_not_null('public', 'central_products', 'brand', 'public.central_products.brand: col_not_null');
select has_column('public', 'retail_stock_pickups', 'escalated_at', 'public.retail_stock_pickups.escalated_at: has_column');

select * from finish();
rollback;
