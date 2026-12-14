-- B9 (user 2026-12-14): the zero-inventory premise-based retailer, registered
-- and supervised by a DSA. Alone in its migration: a new enum value cannot be
-- used in the transaction that adds it.
alter type public.tenant_role_enum add value if not exists 'PREMISE_RETAILER';
