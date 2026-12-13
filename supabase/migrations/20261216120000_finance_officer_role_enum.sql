-- B8c (user 2026-12-13): the tenant's FINANCE_OFFICER clears bank transfers
-- before a Central/Regional warehouse may confirm or dispatch a trade order.
-- Alone in its migration: a new enum value cannot be used in the transaction
-- that adds it.
alter type public.tenant_role_enum add value if not exists 'FINANCE_OFFICER';
