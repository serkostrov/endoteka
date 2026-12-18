-- =============================================================================
-- Очередь ремонта и отчёт по ремонтам (18.12.2026).
--
-- Очередь — надстройка над заказами, как сборка: только смотрит и распределяет.
--   * Заказы в статусах очереди (repair_queue_status_codes) видны списком.
--   * Перетаскивание к инженеру меняет ответственного обычной update_order
--     (с записью в историю и всеми проверками прав), а порядок «1, 2, 3»
--     хранится в отдельной таблице repair_queue_positions.
-- Отчёт: заказы, перешедшие за период в статус «Готово» (repair_done_status_codes),
--   с суммой заказа и закупкой списанных запчастей. Только с правом «Отчёт по ремонтам».
-- Таблица заказов не меняется. Повторный запуск безопасен.
--
-- Права (по решению владельца 18.12):
--   orders:repair_queue  — очередь целиком и распределение: Руководитель (всегда) и Менеджер.
--                          Без него очередь открывается, но только своя.
--   orders:repair_report — отчёт по ремонтам: только Руководитель (всегда).
-- =============================================================================

insert into public.permissions (code, name) values
  ('orders:repair_queue', 'Заказы: очередь ремонта всех инженеров и распределение'),
  ('orders:repair_report', 'Заказы: отчёт по ремонтам')
on conflict (code) do update set name = excluded.name;

-- Менеджеру — очередь целиком. Только добавляем, ничего у ролей не снимаем.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'orders:repair_queue'
where r.code = 'manager'
on conflict do nothing;

-- Какие статусы считаются «в очереди» и «ремонт сделан». Коды статусов — из справочника.
-- Очередь: «В ремонт» (repair) и «В работе» (quality_check) — те же, что у сборки заказов.
-- Сделан: первый переход в «Готовые» или «Закрытые успешно», кроме «Отдан без ремонта».
create or replace function public.repair_queue_status_codes()
returns text[] language sql immutable as $$ select array['repair', 'quality_check']::text[] $$;

create or replace function public.repair_done_status_codes()
returns text[] language sql immutable as $$ select array['ready', 'serviceable_balance', 'paid_awaiting_shipment', 'issued_awaiting_payment', 'issued', 'issued_unpaid']::text[] $$;

-- Порядок в очереди инженера. Только для экрана очереди; меняется функцией set_repair_queue.
create table if not exists public.repair_queue_positions (
  order_id uuid primary key references public.orders (id) on delete cascade,
  position integer not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.repair_queue_positions enable row level security;

drop policy if exists repair_queue_positions_select on public.repair_queue_positions;
create policy repair_queue_positions_select on public.repair_queue_positions
  for select to authenticated
  using ((select public.has_permission('orders:read')));

revoke insert, update, delete on public.repair_queue_positions from anon, authenticated;

-- Список очереди. Права на чтение — как у списка заказов (внешний инженер видит только свои).
create or replace function public.list_repair_queue()
returns table (
  id uuid,
  number text,
  number_seq integer,
  device_label text,
  serial_number text,
  status_code text,
  status_name text,
  responsible_id uuid,
  responsible_name text,
  deadline date,
  deadline_state text,
  status_since timestamptz,
  queue_position integer
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    o.id,
    o.number,
    o.number_seq,
    o.device_label,
    o.serial_number,
    o.status_code,
    o.status_name,
    o.responsible_id,
    o.responsible_name,
    o.deadline,
    o.deadline_state,
    coalesce(
      (select max(e.created_at) from public.order_status_events e
        where e.order_id = o.id and e.to_status_id = o.status_id),
      o.created_at
    ) as status_since,
    q.position as queue_position
  from public.order_list_items o
  left join public.repair_queue_positions q on q.order_id = o.id
  where o.status_code = any (public.repair_queue_status_codes())
    and not o.is_terminal
    -- Без права на всю очередь — только свои приборы.
    and ((select public.has_permission('orders:repair_queue')) or o.responsible_id = (select auth.uid()))
  order by o.number_seq;
$$;

revoke all on function public.list_repair_queue() from public, anon;
grant execute on function public.list_repair_queue() to authenticated;

-- Очередь одного инженера целиком, в нужном порядке. Заказы, у которых ответственный
-- другой, переходят к этому инженеру через update_order: история, уведомление и проверки прав те же.
-- p_responsible = null — «Нераспределённые»: ответственный снимается, порядок не хранится.
create or replace function public.set_repair_queue(p_responsible uuid, p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_pos integer;
  v_current uuid;
begin
  if not public.has_permission('orders:repair_queue') then
    raise exception 'Распределять заказы в очереди может тот, у кого есть право «Очередь ремонта всех инженеров».';
  end if;

  for v_id, v_pos in
    select t.id, t.ord::integer from unnest(coalesce(p_order_ids, '{}'::uuid[])) with ordinality as t(id, ord)
  loop
    select o.responsible_id into v_current from public.orders o where o.id = v_id for update;
    if not found then
      raise exception 'Заказ не найден. Обновите страницу.';
    end if;
    if v_current is distinct from p_responsible then
      perform public.update_order(
        target_order_id => v_id,
        target_responsible_id => p_responsible,
        change_responsible => true
      );
    end if;
    if p_responsible is null then
      delete from public.repair_queue_positions where order_id = v_id;
    else
      insert into public.repair_queue_positions (order_id, position, updated_by, updated_at)
      values (v_id, v_pos, auth.uid(), now())
      on conflict (order_id) do update
        set position = excluded.position, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
    end if;
  end loop;
end;
$$;

revoke all on function public.set_repair_queue(uuid, uuid[]) from public, anon;
grant execute on function public.set_repair_queue(uuid, uuid[]) to authenticated;

-- Отчёт: заказы, у которых ремонт сделан за период. Дата — ПЕРВЫЙ переход в «сделанный» статус
-- (по московскому времени): Готов → Отдан не переносит ремонт на день выдачи.
-- Сумма — как в списке заказов, закупка — как в расчёте прибыли карточки заказа.
create or replace function public.repair_report(p_from date, p_to date)
returns table (
  order_id uuid,
  number text,
  number_seq integer,
  device_label text,
  responsible_id uuid,
  responsible_name text,
  done_at timestamptz,
  total numeric,
  purchase_cost numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_permission('orders:repair_report') then
    raise exception 'Отчёт по ремонтам доступен только с правом «Отчёт по ремонтам».';
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    raise exception 'Укажите период.';
  end if;

  return query
  with first_done as (
    select e.order_id, min(e.created_at) as done_at
    from public.order_status_events e
    join public.reference_items st on st.id = e.to_status_id
    where st.code = any (public.repair_done_status_codes())
    group by e.order_id
  ),
  done as (
    select f.order_id, f.done_at
    from first_done f
    join public.orders o on o.id = f.order_id
    join public.reference_items cur on cur.id = o.status_id
    where (f.done_at at time zone 'Europe/Moscow')::date between p_from and p_to
      -- Заказ вернули в работу или закрыли отказом — в отчёт не идёт.
      and (cur.code = any (public.repair_done_status_codes()))
  ),
  consumed as (
    select m.reference_id as order_id, sum(-m.quantity * b.purchase_price) as cost
    from public.inventory_movements m
    join public.inventory_batches b on b.id = m.batch_id
    where m.reference_type = 'order'
      and m.movement_type in ('repair_consumption', 'repair_return')
      and m.reference_id in (select d.order_id from done d)
    group by m.reference_id
  )
  select
    o.id,
    o.number,
    o.number_seq,
    coalesce(nullif(btrim(o.device_label), ''),
      (select l.device_label from public.order_list_items l where l.id = o.id), '') as device_label,
    o.responsible_id,
    coalesce(nullif(p.full_name, ''), p.email, '') as responsible_name,
    d.done_at,
    public.order_total_amount(o.id)::numeric as total,
    greatest(coalesce(c.cost, 0), 0)::numeric as purchase_cost
  from done d
  join public.orders o on o.id = d.order_id
  left join public.profiles p on p.id = o.responsible_id
  left join consumed c on c.order_id = o.id
  order by d.done_at desc;
end;
$$;

revoke all on function public.repair_report(date, date) from public, anon;
grant execute on function public.repair_report(date, date) to authenticated;

-- Инженеры для левой колонки очереди: активные сотрудники с инженерными ролями.
create or replace function public.list_repair_engineers()
returns table (id uuid, full_name text, role_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_permission('orders:read') then
    raise exception 'Недостаточно прав.';
  end if;

  return query
  select p.id,
    coalesce(nullif(p.full_name, ''), p.email, '') as full_name,
    string_agg(r.name, ', ' order by r.name) as role_name
  from public.profiles p
  join public.user_roles ur on ur.user_id = p.id
  join public.roles r on r.id = ur.role_id
  where p.is_active = true
    and r.code in ('chief_engineer', 'inzhener_diagnost', 'diagnostic_engineer', 'external_engineer')
  group by p.id, p.full_name, p.email
  order by 2;
end;
$$;

revoke all on function public.list_repair_engineers() from public, anon;
grant execute on function public.list_repair_engineers() to authenticated;

notify pgrst, 'reload schema';
