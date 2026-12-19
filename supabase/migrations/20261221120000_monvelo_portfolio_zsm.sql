-- B4b amendment (user go-ahead 2026-12-19): the ZSM reads the Monvelo
-- portfolio of their own zones, read-only.
--
-- get_monvelo_portfolio(p_days) gains a third scope:
--   TM                      kind 'territory'  their territory
--   ZSM                     kind 'zone'       the territories of the zones they
--                                             are assigned (zones.zsm_id) in the
--                                             ACTIVE tenant, read-only
--   CSM, TENANT_ADMIN       kind 'tenant'     the whole tenant
--
-- Assigned zones only (zsm_zone_ids: zones.zsm_id = the caller, while an
-- ACTIVE ZSM of the tenant), NOT the §18.3 reach. my_zsm_territory_ids() and
-- my_zsm_zone_ids() are the reach (R68): the covered zones plus every zone no
-- ACTIVE ZSM covers. The user asked for assigned zones only (2026-12-19), so
-- the portfolio is narrower than RLS: the ZSM already reads every one of these
-- financings row by row (monvelo_financings_select: territory_id in
-- my_zsm_territory_ids()), through a column grant that holds no
-- funder_agent_id and no claimed_by_agent_id. This function only adds up
-- part of what they may read. Lenders stay masked
-- exactly as for the TM: a count and ranked shares, never an id (A6 §16.2.2).
-- A ZSM covering several zones gets the per-territory table, limited to those
-- zones. A ZSM who covers no zone in the active tenant is refused (42501), as
-- a TM with no territory is. One ZSM may oversee several tenants: each is read
-- on its own, through the active tenant of the JWT.
--
-- get_monvelo_agent_exposure is unchanged: a ZSM still gets 42501 there
-- (A6 §16.2.2, §20.2 decision 3).
--
-- Nothing else changes: same signature, same grants, same figures.

create or replace function public.get_monvelo_portfolio(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(
            array['TM', 'ZSM', 'CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  v_terr  public.territories;
  v_since timestamptz;
  v_today date := public.monvelo_today();
  v_next  date := public.monvelo_request_supply_date();
  v_kind  text := case v_me.role when 'TM' then 'territory' when 'ZSM' then 'zone' else 'tenant' end;
  -- null: the whole tenant; otherwise the territories in scope
  v_terrs uuid[];
  v_label text;
  v_open  text[] := array['REQUESTED', 'AWAITING_APPROVAL', 'OFFERED', 'HELD', 'CLAIMED', 'FUNDED',
                          'DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE', 'REFUND_DUE'];
begin
  if p_days is null or p_days not between 1 and 366 then
    raise exception 'p_days must be between 1 and 366' using errcode = '22023';
  end if;
  if not exists (select 1 from public.monvelo_tenant_settings st where st.tenant_id = v_me.tenant_id and st.enabled) then
    raise exception 'Monvelo is not enabled for this tenant' using errcode = '42501';
  end if;

  if v_kind = 'tenant' then
    select t.name into v_label from public.tenants t where t.id = v_me.tenant_id;
  elsif v_kind = 'territory' then
    select * into v_terr from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
    if not found then
      raise exception 'you have no territory' using errcode = '42501';
    end if;
    v_terrs := array[v_terr.id];
    v_label := v_terr.territory_name;
  else
    -- the zones assigned to the caller in the active tenant (not the reach)
    select coalesce(array_agg(t.id), '{}') into v_terrs
      from public.territories t
     where t.tenant_id = v_me.tenant_id
       and t.zone_id in (select public.zsm_zone_ids(v_me.tenant_id, v_me.profile_id));
    select string_agg(z.zone_name, ', ' order by z.zone_name) into v_label
      from public.zones z
     where z.tenant_id = v_me.tenant_id
       and z.id in (select public.zsm_zone_ids(v_me.tenant_id, v_me.profile_id));
    if v_label is null then
      raise exception 'you cover no zone' using errcode = '42501';
    end if;
  end if;
  v_since := now() - make_interval(days => p_days);

  return (
    with f as (
      select f.*,
             case when f.status in ('HELD', 'CLAIMED', 'FUNDED') then f.principal
                  when f.status in ('DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE') then least(f.outstanding, f.principal)
                  else 0 end as exposure
        from public.monvelo_financings f
       where f.tenant_id = v_me.tenant_id
         and (v_terrs is null or f.territory_id = any (v_terrs))
    ),
    lenders as (
      select f.funder_agent_id, sum(f.exposure) as exposure
        from f
       where f.funder_agent_id is not null and f.exposure > 0
       group by f.funder_agent_id
    ),
    ranked as (
      select row_number() over (order by l.exposure desc, l.funder_agent_id) as rank,
             l.exposure, sum(l.exposure) over () as total
        from lenders l
    )
    select jsonb_build_object(
      'role', v_me.role,
      'read_only', v_me.role in ('TENANT_ADMIN', 'ZSM'),
      'scope', jsonb_build_object('kind', v_kind, 'label', v_label),
      'days', p_days,
      'since', v_since,
      'generated_at', now(),
      'today', v_today,
      'next_supply_date', v_next,
      'exposure', jsonb_build_object(
        'total', (select coalesce(sum(f.exposure), 0)::numeric(15,2)::text from f),
        'financings', (select count(*) from f where f.exposure > 0),
        'awaiting_delivery', (select coalesce(sum(f.exposure), 0)::numeric(15,2)::text from f where f.status in ('HELD', 'CLAIMED', 'FUNDED')),
        'delivered', (select coalesce(sum(f.exposure), 0)::numeric(15,2)::text from f where f.status = 'DELIVERED')),
      'pipeline', (select coalesce(jsonb_agg(jsonb_build_object('status', x.status, 'count', x.n,
                                                                'principal', x.principal::numeric(15,2)::text)
                                             order by array_position(v_open, x.status)), '[]'::jsonb)
                     from (select f.status, count(*) as n, sum(f.principal) as principal
                             from f where f.status = any (v_open) group by f.status) x),
      'overdue', (select jsonb_build_object(
                     'count', count(*),
                     'outstanding', coalesce(sum(f.outstanding), 0)::numeric(15,2)::text,
                     'late_charges', coalesce(sum(f.late_charge_amount), 0)::numeric(15,2)::text)
                    from f where f.status = 'DEFAULTED_WITH_LATE_CHARGE'),
      'refund_due', (select jsonb_build_object('count', count(*),
                                               'principal', coalesce(sum(f.principal), 0)::numeric(15,2)::text)
                       from f where f.status = 'REFUND_DUE'),
      'window', (select jsonb_build_object(
                    'raised', count(*) filter (where f.created_at >= v_since),
                    'raised_principal', coalesce(sum(f.principal) filter (where f.created_at >= v_since), 0)::numeric(15,2)::text,
                    'funded', count(*) filter (where f.funded_at >= v_since),
                    'repaid_on_time', count(*) filter (where f.status = 'REPAID_WITHIN_WINDOW' and f.closed_at >= v_since),
                    'repaid_late', count(*) filter (where f.status = 'REPAID_LATE' and f.closed_at >= v_since),
                    'repaid_principal', coalesce(sum(f.principal) filter (where f.status in ('REPAID_WITHIN_WINDOW', 'REPAID_LATE')
                                                                          and f.closed_at >= v_since), 0)::numeric(15,2)::text,
                    'closed_by_claim', count(*) filter (where f.status = 'CLOSED_BY_CLAIM' and f.closed_at >= v_since),
                    'expired', count(*) filter (where f.status = 'EXPIRED' and f.updated_at >= v_since),
                    'cancelled', count(*) filter (where f.status = 'CANCELLED' and f.cancelled_at >= v_since))
                   from f),
      'pledged', (select coalesce(jsonb_agg(jsonb_build_object('supply_date', x.supply_date,
                                                               'pledged', x.amount::numeric(15,2)::text,
                                                               'remaining', x.remaining::numeric(15,2)::text)
                                            order by x.supply_date), '[]'::jsonb)
                    from (select p.supply_date, sum(p.amount) as amount, sum(p.remaining) as remaining
                            from public.monvelo_pledges p
                            join public.areas a on a.tenant_id = p.tenant_id and a.id = p.area_id
                           where p.tenant_id = v_me.tenant_id
                             and (v_terrs is null or a.territory_id = any (v_terrs))
                             and p.supply_date between v_today and v_next
                           group by p.supply_date) x),
      -- masked: a rank and a share, never the lender (A6 §16.2.2)
      'lenders', jsonb_build_object(
        'count', (select count(*) from lenders),
        'shares', (select coalesce(jsonb_agg(jsonb_build_object('rank', r.rank,
                                                                'share_bps', round(r.exposure * 10000 / nullif(r.total, 0))::int)
                                             order by r.rank), '[]'::jsonb)
                     from ranked r where r.rank <= 5)),
      -- the tenant's top ten territories, or the ZSM's own (f is already scoped)
      'territories', case when v_kind in ('tenant', 'zone') then
          (select coalesce(jsonb_agg(jsonb_build_object('territory_id', x.id, 'name', x.territory_name,
                                                        'exposure', x.exposure::numeric(15,2)::text,
                                                        'open', x.n, 'overdue', x.overdue)
                                     order by x.exposure desc, x.territory_name), '[]'::jsonb)
             from (select t.id, t.territory_name, sum(f.exposure) as exposure,
                          count(*) filter (where f.status = any (v_open)) as n,
                          count(*) filter (where f.status = 'DEFAULTED_WITH_LATE_CHARGE') as overdue
                     from f join public.territories t on t.tenant_id = f.tenant_id and t.id = f.territory_id
                    where f.status = any (v_open)
                    group by t.id, t.territory_name
                    order by sum(f.exposure) desc, t.territory_name
                    limit 10) x)
        else '[]'::jsonb end
    ));
end;
$$;
revoke all on function public.get_monvelo_portfolio(integer) from public, anon, authenticated, service_role;
grant execute on function public.get_monvelo_portfolio(integer) to authenticated;
comment on function public.get_monvelo_portfolio(integer) is
  'B4b, amended 2026-12-19: the live Monvelo portfolio (TM: territory; ZSM: their zones in the assigned zones in the active tenant, read-only; CSM, TENANT_ADMIN: tenant). Figures only; lenders as ranked shares, never named (A6 §16.2.2).';
