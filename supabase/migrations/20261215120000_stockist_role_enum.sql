-- B8b (user 2026-12-11, approved 2026-12-12): the STOCKIST role. It runs a
-- STOCKIST warehouse (a depot) for one territory and fulfils the cash and
-- transfer trade orders routed to it. Alone in its migration: a new enum value
-- cannot be used in the transaction that adds it.
alter type public.tenant_role_enum add value if not exists 'STOCKIST';
