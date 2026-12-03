-- Slice B4b (user go-ahead 2026-12-03): the Monvelo credit and exposure
-- portfolio, read live (never cached; plan §4.4). The TM reads their
-- territory; the CSM and the TENANT_ADMIN read the whole tenant. The ZSA/ASA
-- field view stays get_monvelo_field_dashboard (A6 §23.1).
--
-- Figures only (NDPA, data minimisation): no shop, owner, phone, or lender.
-- Tenants never see lenders (A6 §16.2.2, R9): lender concentration is a
-- ranked list of shares in basis points with no identity, and the count of
-- distinct lenders. Exposure mirrors monvelo_agent_open_exposure: HELD,
-- CLAIMED and FUNDED at principal; DELIVERED and DEFAULTED_WITH_LATE_CHARGE at
-- least(outstanding, principal); REFUND_DUE counts nothing (R63).
--
-- The caller's membership is checked live (assert_tenant_role reads
-- tenant_users with status ACTIVE in the JWT's tenant: the same check as
-- assert_live_membership), and the tenant comes from the JWT only.

create function public.get_monvelo_portfolio(p_days integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(
            array['TM', 'CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  v_terr  public.territories;
  v_since timestamptz;
  v_today date := public.monvelo_today();
  v_next  date := public.monvelo_request_supply_date();
  v_tenant_wide boolean := v_me.role <> 'TM';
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
  if v_tenant_wide then
    select t.name into v_label from public.tenants t where t.id = v_me.tenant_id;
  else
    select * into v_terr from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
    if not found then
      raise exception 'you have no territory' using errcode = '42501';
    end if;
    v_label := v_terr.territory_name;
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
         and (v_tenant_wide or f.territory_id = v_terr.id)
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
      'read_only', v_me.role = 'TENANT_ADMIN',
      'scope', jsonb_build_object('kind', case when v_tenant_wide then 'tenant' else 'territory' end, 'label', v_label),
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
                             and (v_tenant_wide or a.territory_id = v_terr.id)
                             and p.supply_date between v_today and v_next
                           group by p.supply_date) x),
      -- masked: a rank and a share, never the lender (A6 §16.2.2)
      'lenders', jsonb_build_object(
        'count', (select count(*) from lenders),
        'shares', (select coalesce(jsonb_agg(jsonb_build_object('rank', r.rank,
                                                                'share_bps', round(r.exposure * 10000 / nullif(r.total, 0))::int)
                                             order by r.rank), '[]'::jsonb)
                     from ranked r where r.rank <= 5)),
      'territories', case when v_tenant_wide then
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
  'B4b: the live Monvelo portfolio (TM: territory; CSM, TENANT_ADMIN: tenant). Figures only; lenders as ranked shares, never named (A6 §16.2.2).';
