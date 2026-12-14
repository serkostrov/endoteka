-- =============================================================================
-- Рабочий стол директора («Воронка ремонта», «Деньги», «Сроки»). ТЗ от 11.12.2026.
--
-- Что делает миграция:
--   1. Добавляет настройку app_settings.director_dashboard (группа → направление,
--      статус → этап). Если настройка уже есть — НЕ перезаписывает.
--   2. Создаёт функцию get_director_dashboard(): только ЧИТАЕТ заказы и историю
--      статусов, ничего не изменяет. Доступна только роли «Директор».
--
-- Таблицы и существующие данные не меняются.
-- =============================================================================

insert into public.app_settings (key, value)
values (
  'director_dashboard',
  $json${
    "directions": [
      {
        "code": "flexible",
        "name": "Гибкая эндоскопия",
        "visible": true,
        "groups": [
          "Ветеринарный эндоскоп", "Видеобронхоскоп", "Видеогастроскоп", "Видеодуоденоскоп",
          "Видеоколоноскоп", "Видеоларингоскоп", "Видеориноларингоскоп", "Видеоуретерореноскоп",
          "Видеоцистоскоп", "Видеоцистоуретроскоп", "Гибкий эндоскоп", "Дуоденофиброскоп",
          "Ларингофиброскоп", "Риноларингофиброскоп", "Ультразвуковой бронхоскоп",
          "Ультразвуковой видеогастроскоп", "Фибробронхоскоп", "Фиброгастроскоп",
          "Фиброколоноскоп", "Фиброцистоскоп", "Холедохофиброскоп"
        ]
      },
      {
        "code": "rigid",
        "name": "Жёсткая эндоскопия",
        "visible": true,
        "groups": ["Жёсткий эндоскоп", "Рабочий элемент"]
      },
      {
        "code": "ultrasound",
        "name": "УЗИ",
        "visible": false,
        "groups": ["Датчик УЗИ"]
      }
    ],
    "stages": {
      "diagnostics": ["received", "diagnostics"],
      "approval": ["requires_approval", "waiting_approval"],
      "repair": ["quality_check", "repair", "under_warranty", "maintenance", "waiting_parts"],
      "ready": ["ready", "paid_awaiting_shipment", "delivery"],
      "awaiting_payment": ["issued_awaiting_payment"],
      "closed": ["issued", "issued_no_repair", "issued_unpaid", "cancelled", "refused_no_repair"],
      "service": ["donor", "donor_substitute", "lent_out", "serviceable_balance", "potential_writeoff"]
    },
    "revenue_statuses": ["issued", "paid_awaiting_shipment"],
    "debt_days": 30,
    "soon_days": 3,
    "urgent_limit": 7
  }$json$::jsonb
)
on conflict (key) do nothing;

-- Нормализация названия группы: регистр, пробелы, ё/е.
create or replace function public.dashboard_norm(t text)
returns text
language sql
immutable
as $$
  select lower(replace(replace(btrim(coalesce(t, '')), 'ё', 'е'), 'Ё', 'Е'));
$$;

create or replace function public.get_director_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  cfg jsonb;
  tz constant text := 'Europe/Moscow';
  today date := (now() at time zone 'Europe/Moscow')::date;
  month0 date := date_trunc('month', (now() at time zone 'Europe/Moscow'))::date;
  debt_days integer;
  soon_days integer;
  urgent_limit integer;
  result jsonb;
begin
  if not (
    public.has_permission('dashboard:read')
    and public.has_permission('orders:read')
    and public.has_role('director')
  ) then
    raise exception 'Недостаточно прав.';
  end if;

  select value into cfg from public.app_settings where key = 'director_dashboard';
  if cfg is null then
    raise exception 'Не заданы настройки рабочего стола (app_settings.director_dashboard).';
  end if;

  debt_days := coalesce((cfg ->> 'debt_days')::integer, 30);
  soon_days := coalesce((cfg ->> 'soon_days')::integer, 3);
  urgent_limit := coalesce((cfg ->> 'urgent_limit')::integer, 7);

  with
  stage_map as (
    select distinct on (x.code) s.key as stage, x.code as status_code
    from jsonb_each(coalesce(cfg -> 'stages', '{}'::jsonb)) s
    cross join lateral jsonb_array_elements_text(s.value) as x(code)
    order by x.code, s.key
  ),
  dir_cfg as (
    select
      d ->> 'code' as code,
      d ->> 'name' as name,
      coalesce((d ->> 'visible')::boolean, true) as visible,
      ord
    from jsonb_array_elements(coalesce(cfg -> 'directions', '[]'::jsonb)) with ordinality as t(d, ord)
  ),
  dir_map as (
    select distinct on (public.dashboard_norm(g.name))
      d ->> 'code' as direction,
      public.dashboard_norm(g.name) as grp
    from jsonb_array_elements(coalesce(cfg -> 'directions', '[]'::jsonb)) with ordinality as t(d, ord)
    cross join lateral jsonb_array_elements_text(coalesce(d -> 'groups', '[]'::jsonb)) as g(name)
    order by public.dashboard_norm(g.name), ord
  ),
  -- id групп из справочника «Группы приборов» — для ссылки «этап + направление» в списке заказов.
  dir_group_ids as (
    select dm.direction, array_agg(distinct i.id::text) as ids
    from public.reference_items i
    join public.reference_sets rs on rs.id = i.set_id and rs.code = 'device_groups'
    join dir_map dm on dm.grp = public.dashboard_norm(i.name)
    group by dm.direction
  ),
  orders_x as (
    select
      o.id,
      o.number,
      o.deadline,
      st.code as status_code,
      coalesce(c.name, '') as customer_name,
      coalesce(nullif(btrim(o.device_model), ''), nullif(btrim(o.device_label), ''), '') as model,
      sm.stage,
      dm.direction
    from public.orders o
    join public.reference_items st on st.id = o.status_id
    left join public.customers c on c.id = o.customer_id
    left join stage_map sm on sm.status_code = st.code
    left join dir_map dm on dm.grp = public.dashboard_norm(o.device_group)
    where sm.stage in ('diagnostics', 'approval', 'repair', 'ready', 'awaiting_payment')
  ),
  -- Дата перехода в «Отдан и ожидает оплаты» (по истории статусов; у старых заказов её может не быть).
  awaiting as (
    select x.id, public.order_total_amount(x.id) as total, ent.entered_at
    from orders_x x
    left join lateral (
      select max(e.created_at) as entered_at
      from public.order_status_events e
      join public.reference_items ts on ts.id = e.to_status_id
      where e.order_id = x.id and ts.code = x.status_code
    ) ent on true
    where x.stage = 'awaiting_payment'
  ),
  work as (
    select * from orders_x where stage in ('diagnostics', 'approval', 'repair')
  ),
  revenue_orders as (
    select e.order_id, min(e.created_at) as first_at
    from public.order_status_events e
    join public.reference_items ts on ts.id = e.to_status_id
    where ts.code in (
      select jsonb_array_elements_text(coalesce(cfg -> 'revenue_statuses', '[]'::jsonb))
    )
    group by e.order_id
  ),
  months as (
    select (month0 - make_interval(months => k))::date as month_start
    from generate_series(0, 5) as k
  ),
  revenue as (
    select
      m.month_start,
      coalesce(sum(public.order_total_amount(r.order_id)), 0) as total,
      count(r.order_id) as orders
    from months m
    left join revenue_orders r
      on (r.first_at at time zone tz)::date >= m.month_start
     and (r.first_at at time zone tz)::date < (m.month_start + interval '1 month')::date
    group by m.month_start
  )
  select jsonb_build_object(
    'generated_at', now(),
    'today', today,
    'stages', coalesce(cfg -> 'stages', '{}'::jsonb),
    'settings', jsonb_build_object('debt_days', debt_days, 'soon_days', soon_days),
    'directions', (
      select coalesce(jsonb_agg(
        jsonb_build_object(
          'code', d.code,
          'name', d.name,
          'visible', d.visible,
          'group_ids', coalesce(to_jsonb(g.ids), '[]'::jsonb)
        )
        order by d.ord
      ), '[]'::jsonb)
      from dir_cfg d
      left join dir_group_ids g on g.direction = d.code
    ),
    'funnel', (
      select coalesce(jsonb_agg(
        jsonb_build_object('direction', f.direction, 'stage', f.stage, 'count', f.n)
      ), '[]'::jsonb)
      from (
        select direction, stage, count(*) as n
        from orders_x
        where direction is not null
        group by direction, stage
      ) f
    ),
    'money', jsonb_build_object(
      'awaiting_sum', (select coalesce(sum(total), 0) from awaiting),
      'awaiting_count', (select count(*) from awaiting),
      'awaiting_old_sum', (
        select coalesce(sum(total), 0) from awaiting
        where entered_at < now() - make_interval(days => debt_days)
      ),
      'awaiting_old_count', (
        select count(*) from awaiting
        where entered_at < now() - make_interval(days => debt_days)
      ),
      'awaiting_unknown_count', (select count(*) from awaiting where entered_at is null),
      'agreed_sum', (
        select coalesce(sum(public.order_total_amount(id)), 0) from orders_x where stage in ('repair', 'ready')
      ),
      'agreed_count', (select count(*) from orders_x where stage in ('repair', 'ready')),
      'revenue', (
        select coalesce(jsonb_agg(
          jsonb_build_object('month', r.month_start, 'total', r.total, 'orders', r.orders)
          order by r.month_start
        ), '[]'::jsonb)
        from revenue r
      )
    ),
    'deadlines', jsonb_build_object(
      'overdue', (select count(*) from work where deadline < today),
      'soon', (select count(*) from work where deadline > today and deadline <= today + soon_days),
      'items', (
        select coalesce(jsonb_agg(
          jsonb_build_object(
            'id', u.id,
            'number', u.number,
            'customer_name', u.customer_name,
            'model', u.model,
            'stage', u.stage,
            'deadline', u.deadline,
            'days', u.deadline - today
          )
          order by u.deadline, u.number
        ), '[]'::jsonb)
        from (
          select id, number, customer_name, model, stage, deadline
          from work
          where deadline is not null and deadline <= today + soon_days
          order by deadline, number
          limit urgent_limit
        ) u
      )
    )
  )
  into result;

  return result;
end;
$$;

revoke all on function public.get_director_dashboard() from public, anon;
grant execute on function public.get_director_dashboard() to authenticated;
