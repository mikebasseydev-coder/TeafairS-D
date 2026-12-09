-- The Monvelo consent step at checkout comes first (Redmi check, 2026-12-09).
--
-- get_monvelo_checkout returned `onboarding` for every shop not yet enrolled,
-- and the app showed the step only once every gate of the day had passed, so
-- after the 15:00 Lagos cutoff, or on a day that is not a supply day, a shop
-- could never be onboarded at checkout. Now the reply carries `onboarding`
-- only when consent can be given now (Monvelo on for the tenant, an owner
-- account to consent, an area this caller may enrol the shop in), and the app
-- shows the step whenever it is there, with the day's reason beside it. The
-- reason cascade, the brand rows and every gate of the request are unchanged.

create or replace function public.get_monvelo_checkout(p_shop_id uuid, p_area_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  c_version  constant text := 'MV-SHARE-2026-10';
  v_me       public.tenant_users :=
    public.assert_tenant_role(array['ZSA', 'ASA', 'RETAIL_SHOP_OWNER']::public.tenant_role_enum[]);
  v_settings public.monvelo_tenant_settings;
  v_enrol    public.monvelo_shop_enrolments;
  v_area     public.areas;
  v_terr     uuid;
  v_owner    uuid;
  v_onboard  jsonb;
  v_areas    jsonb;
  v_count    integer := 0;
  v_today    date := public.monvelo_today();
  v_supply   date := public.monvelo_request_supply_date();
  v_cutoff   timestamptz := public.monvelo_order_cutoff_at(public.monvelo_request_supply_date());
  v_overdue  numeric(15,2);
  v_book     numeric(15,2);
  v_cleared  timestamptz;
  v_resume   date;
  v_reason   text;
  v_brands   jsonb := '[]'::jsonb;
  v_brand    record;
  v_terms    public.monvelo_brand_terms;
  v_limit    numeric(15,2);
  v_exposure numeric(15,2);
  v_blocked  text;
begin
  -- a shop the tenant covers (an owner: one they own); anything else is not found
  select c.territory_id, s.owner_id into v_terr, v_owner
    from public.tenant_shop_coverage c
    join public.retail_shops s on s.id = c.retail_shop_id
   where c.tenant_id = v_me.tenant_id and c.retail_shop_id = p_shop_id
   order by c.assigned_at, c.territory_id
   limit 1;
  if v_terr is null or (v_me.role = 'RETAIL_SHOP_OWNER' and v_owner is distinct from v_me.profile_id) then
    raise exception 'shop not found' using errcode = 'P0001';
  end if;

  select * into v_settings from public.monvelo_tenant_settings where tenant_id = v_me.tenant_id;
  select * into v_enrol from public.monvelo_shop_enrolments e
   where e.tenant_id = v_me.tenant_id and e.shop_id = p_shop_id;

  if v_enrol.shop_id is not null and v_enrol.status in ('ACTIVE', 'SUSPENDED') then
    select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = v_enrol.area_id;
  else
    -- onboarding: the areas of the shop's territory the caller may enrol it in
    select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.area_name) order by lower(a.area_name), a.id), '[]'::jsonb),
           count(*)::int
      into v_areas, v_count
      from public.areas a
      join public.territories t on t.tenant_id = a.tenant_id and t.id = a.territory_id
     where a.tenant_id = v_me.tenant_id and a.territory_id = v_terr
       and case v_me.role
             when 'ASA' then a.id = v_me.area_id
             when 'ZSA' then t.zone_id = v_me.zone_id
             else true end;
    if p_area_id is not null and exists (select 1 from jsonb_array_elements(v_areas) x where (x ->> 'id')::uuid = p_area_id) then
      select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = p_area_id;
    elsif v_count = 1 then
      select * into v_area from public.areas a where a.tenant_id = v_me.tenant_id and a.id = (v_areas -> 0 ->> 'id')::uuid;
    end if;
    -- offered only when consent can be given now: Monvelo on, an owner to
    -- consent, and an area this caller may enrol the shop in. Today's gates
    -- (cutoff, supply day, state) never hide it: consent does not wait for them.
    if coalesce(v_settings.enabled, false) and v_owner is not null and v_count > 0 then
    v_onboard := jsonb_build_object(
      'mode', case when v_me.role = 'RETAIL_SHOP_OWNER' then 'OWNER_CONSENT' else 'OWNER_CODE' end,
      'consent_version', c_version,
      'area_id', v_area.id,
      'areas', v_areas);
    end if;
  end if;

  select coalesce(sum(coalesce(f.outstanding, f.principal))
                    filter (where f.status = 'DEFAULTED_WITH_LATE_CHARGE' and f.due_at <= now() - interval '30 days'), 0),
         coalesce(sum(coalesce(f.outstanding, f.principal)), 0)
    into v_overdue, v_book
    from public.monvelo_financings f
   where f.raised_by = v_me.profile_id and f.status in ('DELIVERED', 'DEFAULTED_WITH_LATE_CHARGE');

  v_reason := case
    when v_settings.tenant_id is null or not v_settings.enabled then 'Monvelo is not switched on for this tenant'
    when v_book > 0 and v_overdue * 10 > v_book then
      'more than 10% of the Monvelo credit you raised is over 30 days overdue'
    when v_enrol.status = 'SUSPENDED' then 'the shop''s Monvelo enrolment is suspended'
    when v_owner is null then 'the shop has no owner account, so it cannot use Monvelo'
    when v_onboard is not null and v_count = 0 then
      case v_me.role when 'ASA' then 'the shop is not in your area'
                     when 'ZSA' then 'the shop is not on your beat'
                     else 'Monvelo has no area in your shop''s territory yet' end
    when v_area.id is null then 'choose the shop''s Monvelo area'
    when v_me.role <> 'RETAIL_SHOP_OWNER' and not (case v_me.role
                when 'ASA' then v_me.area_id is not distinct from v_area.id
                else exists (select 1 from public.territories t
                              where t.tenant_id = v_me.tenant_id and t.id = v_area.territory_id
                                and t.zone_id = v_me.zone_id) end) then 'the shop is not on your beat'
    when v_me.role = 'RETAIL_SHOP_OWNER' and v_area.territory_id is distinct from v_terr then
      'your shop''s Monvelo area is in another territory'
    when not public.tenant_state_app_operational(v_me.tenant_id,
               public.territory_state_code(v_me.tenant_id, v_area.territory_id)) then
      'Teafair is not operating in this state yet'
    when public.monvelo_owner_code_email(v_owner) is null then
      'the shop owner has no verified email'
    when now() >= v_cutoff then 'today''s Monvelo order cutoff has passed'
    when not exists (select 1 from public.monvelo_supply_days d
                      where d.tenant_id = v_me.tenant_id and d.area_id = v_area.id
                        and d.day_of_week = extract(isodow from v_supply)::int and d.active) then
      'the next supply date is not a supply day for this area'
    when exists (select 1 from public.monvelo_financings f
                  where f.shop_id = p_shop_id and f.status = 'DEFAULTED_WITH_LATE_CHARGE') then
      'the shop has an overdue Monvelo financing; no new credit until it is cleared'
    else null
  end;

  if v_reason is null then
    select max(coalesce(f.closed_at, f.updated_at)) into v_cleared
      from public.monvelo_financings f
     where f.shop_id = p_shop_id and f.status = 'REPAID_LATE';

    for v_brand in
      select min(p.brand) as brand, lower(btrim(p.brand)) as brand_key
        from public.central_products p
       where p.tenant_id = v_me.tenant_id and p.is_active
       group by lower(btrim(p.brand))
       order by lower(btrim(p.brand))
    loop
      v_terms := public.monvelo_terms_at(v_me.tenant_id, v_brand.brand, v_today);
      v_blocked := null;
      if v_terms.id is null then
        v_blocked := 'no approved Monvelo terms';
      elsif v_cleared is not null then
        v_resume := (v_cleared at time zone 'Africa/Lagos')::date + v_settings.default_cure_days;
        if v_today < v_resume then
          v_blocked := 'credit resumes on ' || to_char(v_resume, 'YYYY-MM-DD');
        end if;
      end if;
      v_limit := null;
      select l.limit_amount into v_limit from public.monvelo_shop_limits l
       where l.tenant_id = v_me.tenant_id and l.shop_id = p_shop_id and l.brand_key = v_brand.brand_key;
      v_limit := coalesce(v_limit, v_settings.opening_limit);
      v_exposure := public.monvelo_brand_exposure(v_me.tenant_id, p_shop_id, v_brand.brand_key, null);
      v_brands := v_brands || jsonb_build_object(
        'brand', v_brand.brand,
        'blocked', v_blocked,
        'limit', v_limit,
        'exposure', v_exposure,
        'remaining', greatest(v_limit - v_exposure, 0));
    end loop;
  end if;

  return jsonb_build_object(
    'available', v_reason is null,
    'reason', v_reason,
    'supply_date', v_supply,
    'cutoff_at', v_cutoff,
    'onboarding', v_onboard,
    'brands', v_brands);
end;
$$;
revoke all on function public.get_monvelo_checkout(uuid, uuid) from public, anon;
grant execute on function public.get_monvelo_checkout(uuid, uuid) to authenticated;
