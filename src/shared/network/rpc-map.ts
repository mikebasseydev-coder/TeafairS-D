// The RPCs the app may call directly through supabase.rpc (Spec B §6.2,
// Surface "App"). `rpc()` accepts only these names. Gateway-only RPCs, the
// TeafairWeb-only admin RPCs and the RLS helpers are absent on purpose;
// rpc-map.test.ts holds this list against §6 and the generated types.

export const APP_RPCS = [
  // auth / tenant (B2–B3)
  "list_my_invitations",
  "accept_tenant_invitation",
  "decline_tenant_invitation",
  "set_active_tenant",
  "get_my_pin_status",
  "set_tenant_pin",
  "change_tenant_pin",
  "verify_pin",
  // notifications
  "register_device",
  // web referral (POS)
  "upsert_web_referral_code",
  "set_web_pos_venue",
  "pos_order_lookup",
  // field (Spec C)
  "place_trade_order",
  // catalogue and field checkout (B7)
  "get_trade_catalogue",
  "get_field_order_shops",
  // field, today (B4c)
  "get_field_agent_today",
  // restock (B4d): the active orders live; buy again goes through restock-read
  "get_buyer_active_orders",
  // monvelo, owner codes (B4d)
  "get_monvelo_owner_codes",
  // support (A3/A5)
  "claim_ticket",
  "reply_ticket",
  "update_ticket_status",
  "set_ticket_priority",
  "assign_ticket",
  "redact_ticket_customer_data",
  // chat (A4)
  "list_my_chat_channels",
  "get_or_create_direct_channel",
  "post_chat_message",
  "mark_chat_read",
  "hide_chat_message",
  // chat (B5): the reads, kept to the active tenant
  "get_chat_inbox",
  "get_chat_thread",
  // B5b: the Deliveries tab (A5 fulfilment) and the agent's Fundings tab
  "get_fulfilment_queue",
  "get_monvelo_agent_claims",
  // monvelo, field activation (ZSA, ASA)
  "get_monvelo_field_dashboard",
  "monvelo_field_partners_near",
  "pair_monvelo_shop_agent",
  "unpair_monvelo_shop_agent",
  "nominate_monvelo_agent",
  "close_monvelo_nomination",
  "request_monvelo_financing",
  // B7: Monvelo at checkout, and the request that waits for its queued order
  "get_monvelo_checkout",
  "request_monvelo_financing_for_order",
  // Monvelo onboarding on demand: the owner's own consent (2026-12-08)
  "consent_monvelo_for_my_shop",
  "cancel_monvelo_financing",
  "list_monvelo_claim_holds",
  "get_monvelo_claim_hold",
  "decide_monvelo_claim_hold",
  "get_lender_reconciliation_summary",
  "report_monvelo_loss",
  // monvelo, TM
  "get_monvelo_tm_oversight",
  "get_monvelo_portfolio",
  "set_monvelo_supply_day",
  "approve_monvelo_financing",
  // monvelo, agent members
  "pledge_monvelo_funds",
  "monvelo_supply_days_near",
  "monvelo_open_offers",
  "get_monvelo_offer_cover",
  "claim_monvelo_financing",
  "get_monvelo_agent_exposure",
  "accept_monvelo_agent_terms",
  // monvelo, shop owner
  "withdraw_monvelo_shop_consent",
  "reject_monvelo_repayment",
  // monvelo, fulfilment
  "dispatch_monvelo_financing",
  // monvelo, shared reads
  "monvelo_today",
  "monvelo_request_supply_date",
  "monvelo_order_cutoff_at",
  "monvelo_order_financing_status",
  // B6: the manager account and Action Inbox
  "get_manager_account",
  "get_my_inbox",
  "mark_notifications_read",
  "update_my_display_name",
  "get_monvelo_pending_decisions",
  // B8b: the STOCKIST's workspace and the just-in-time delivery contact
  "get_stockist_today",
  "get_stockist_orders",
  "get_stockist_stock",
  "confirm_trade_order",
  "refuse_trade_order",
  "get_active_delivery_contact",
  // B8b: payout and verification (every field and fulfilment persona)
  "upsert_agent_payout_profile",
  "get_my_payout_profile",
  // B8c: the logistics manager's Central/Regional warehouses, and Finance's bank transfer clearance
  "get_warehouse_today",
  "get_warehouse_orders",
  "get_warehouse_stock",
  "get_trade_payments_to_clear",
  "approve_trade_order_payment",
  // B8d: the stockist depots as consignment centres: the LM's live depot stock and release, the daily close of business
  "get_stockist_inventory",
  "approve_trade_stock_release",
  "get_stockist_cob",
  "run_daily_stockist_cob_reconciliation",
  "sign_off_stockist_cob",
  // B9: the premise retailer (no inventory), its DSA and DSM, and the shop owner's pickup counter and stock credit
  "get_reseller_home",
  "get_reseller_orders",
  "get_premise_catalogue",
  "place_premise_order",
  "cancel_premise_order",
  "get_dsa_workspace",
  "register_premise_retailer",
  "reassign_premise_retailer",
  "pair_retailer_shop",
  "unpair_retailer_shop",
  "get_shop_pickups",
  "apply_shop_stock_credit",
] as const;

export type AppRpcName = (typeof APP_RPCS)[number];
