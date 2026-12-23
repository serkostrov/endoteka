-- =============================================================================
-- Закупочная стоимость услуг и позиций «только для заказа» (23.12.2026).
--
-- Раньше прибыль учитывала только запчасти, списанные со склада. Теперь у услуги и у товара
-- «только для заказа» можно указать закупочную стоимость за единицу: она входит в расчётную
-- прибыль заказа и в отчёт по ремонтам. У складских деталей закупка, как и раньше, из партий.
--
-- Стоимость лежит в отдельной закрытой таблице: видят и меняют её только те, кому доступны
-- закупочные цены. В историю заказа она не пишется, запись есть в журнале действий.
-- Прежние функции добавления и правки строк не меняются. Повторный запуск безопасен.
-- =============================================================================

create table if not exists public.order_line_costs (
  line_id uuid primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  unit_cost numeric(14, 2) not null check (unit_cost >= 0),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
create index if not exists order_line_costs_order_idx on public.order_line_costs (order_id);

alter table public.order_line_costs enable row level security;
-- Прямого доступа нет: чтение и запись только через функции ниже.
revoke all on public.order_line_costs from public, anon, authenticated;

-- Убрали строку из заказа — убираем и её стоимость.
create or replace function public.drop_order_line_cost()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  delete from public.order_line_costs where line_id = old.id;
  return old;
end;
$$;
revoke all on function public.drop_order_line_cost() from public, anon, authenticated;

drop trigger if exists order_part_lines_drop_cost on public.order_part_lines;
create trigger order_part_lines_drop_cost after delete on public.order_part_lines
  for each row execute function public.drop_order_line_cost();
drop trigger if exists order_service_lines_drop_cost on public.order_service_lines;
create trigger order_service_lines_drop_cost after delete on public.order_service_lines
  for each row execute function public.drop_order_line_cost();
drop trigger if exists order_recommended_lines_drop_cost on public.order_recommended_lines;
create trigger order_recommended_lines_drop_cost after delete on public.order_recommended_lines
  for each row execute function public.drop_order_line_cost();

-- Указанная вручную закупка заказа. Рекомендованный ремонт — только после согласования, как в сумме заказа.
create or replace function public.order_manual_cost(p_order_id uuid)
returns numeric language sql stable security definer set search_path = public
as $$
  select coalesce(sum(c.unit_cost * l.quantity), 0)::numeric
  from public.order_line_costs c
  join (
    select id, quantity from public.order_part_lines where order_id = p_order_id and item_id is null
    union all
    select id, quantity from public.order_service_lines where order_id = p_order_id
    union all
    select id, quantity from public.order_recommended_lines
    where order_id = p_order_id and item_id is null and public.order_recommended_approved(p_order_id)
  ) l on l.id = c.line_id
  where c.order_id = p_order_id;
$$;
revoke all on function public.order_manual_cost(uuid) from public, anon, authenticated;

-- {id строки: стоимость за единицу}. Кому закупочные цены не положены — пусто.
create or replace function public.get_order_line_costs(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  perform public.assert_order_access(p_order_id);
  if not public.has_permission('orders:read') then
    raise exception 'Недостаточно прав для состава заказа.';
  end if;
  if not public.can_read_inventory() then
    return '{}'::jsonb;
  end if;
  return coalesce((
    select jsonb_object_agg(c.line_id, c.unit_cost) from public.order_line_costs c where c.order_id = p_order_id
  ), '{}'::jsonb);
end;
$$;
revoke all on function public.get_order_line_costs(uuid) from public, anon;
grant execute on function public.get_order_line_costs(uuid) to authenticated;

-- p_costs: [{line_id, unit_cost}]; пусто или 0 — убрать стоимость.
create or replace function public.set_order_line_costs(p_order_id uuid, p_costs jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  op jsonb;
  v_line uuid;
  v_cost numeric;
  v_old numeric;
  v_name text;
  v_item uuid;
begin
  perform public.assert_recommended_edit(p_order_id); -- доступ к заказу, право на состав работ, закрытый заказ
  if not public.can_read_inventory() then
    raise exception 'Недостаточно прав, чтобы менять закупочную стоимость.';
  end if;

  for op in select value from jsonb_array_elements(coalesce(p_costs, '[]'::jsonb)) loop
    v_line := (op ->> 'line_id')::uuid;
    v_cost := round(coalesce((op ->> 'unit_cost')::numeric, 0), 2);
    if v_cost < 0 then
      raise exception 'Закупочная стоимость не может быть отрицательной.';
    end if;

    v_name := null;
    select x.name, x.item_id into v_name, v_item from (
      select id, name, item_id from public.order_part_lines where order_id = p_order_id
      union all
      select id, name, null::uuid from public.order_service_lines where order_id = p_order_id
      union all
      select id, name, item_id from public.order_recommended_lines where order_id = p_order_id
    ) x where x.id = v_line;
    if v_name is null then
      raise exception 'Позиция в заказе не найдена. Обновите заказ.';
    end if;
    if v_item is not null then
      raise exception 'Закупка складской детали берётся из прихода, здесь её менять нельзя.';
    end if;

    v_old := coalesce((select c.unit_cost from public.order_line_costs c where c.line_id = v_line), 0);
    continue when v_old = v_cost;

    if v_cost = 0 then
      delete from public.order_line_costs where line_id = v_line;
    else
      insert into public.order_line_costs (line_id, order_id, unit_cost, updated_by)
      values (v_line, p_order_id, v_cost, auth.uid())
      on conflict (line_id) do update
        set unit_cost = excluded.unit_cost, updated_by = excluded.updated_by, updated_at = now();
    end if;

    perform public.record_audit('orders.line_cost_updated', 'order', p_order_id::text,
      jsonb_build_object('line_id', v_line, 'name', v_name, 'from', v_old, 'to', v_cost));
  end loop;
end;
$$;
revoke all on function public.set_order_line_costs(uuid, jsonb) from public, anon;
grant execute on function public.set_order_line_costs(uuid, jsonb) to authenticated;

-- Прибыль заказа и отчёт по ремонтам: прибавляем закупку, указанную вручную.
CREATE OR REPLACE FUNCTION public.get_order_profit(target_order_id uuid)
 RETURNS TABLE(purchase_cost numeric, parts_without_cost integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.assert_order_access(target_order_id);
  if not public.has_permission('finance:read') then
    raise exception 'Расчётная прибыль доступна только руководителю.';
  end if;

  return query
  with consumed as (
    select
      m.item_id,
      sum(-m.quantity) as qty,
      sum(-m.quantity * b.purchase_price) as cost
    from public.inventory_movements m
    join public.inventory_batches b on b.id = m.batch_id
    where m.reference_type = 'order'
      and m.reference_id = target_order_id
      and m.movement_type in ('repair_consumption', 'repair_return')
    group by m.item_id
  )
  select
    (coalesce((select sum(greatest(c.cost, 0)) from consumed c), 0) + coalesce((
      select sum(r.quantity * coalesce(i.purchase_price, 0))
      from public.order_recommended_lines r join public.inventory_items i on i.id = r.item_id
      where r.order_id = target_order_id and not r.written_off
        and public.order_recommended_approved(target_order_id)
    ), 0) + public.order_manual_cost(target_order_id))::numeric as purchase_cost,
    (
      select count(*)::integer
      from public.order_part_lines l
      left join consumed c on c.item_id = l.item_id
      where l.order_id = target_order_id
        and coalesce(c.qty, 0) < l.quantity
    ) as parts_without_cost;
end;
$function$;

CREATE OR REPLACE FUNCTION public.repair_report(p_from date, p_to date)
 RETURNS TABLE(order_id uuid, number text, number_seq integer, device_label text, responsible_id uuid, responsible_name text, done_at timestamp with time zone, total numeric, purchase_cost numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    (greatest(coalesce(c.cost, 0), 0) + public.order_manual_cost(o.id))::numeric as purchase_cost
  from done d
  join public.orders o on o.id = d.order_id
  left join public.profiles p on p.id = o.responsible_id
  left join consumed c on c.order_id = o.id
  order by d.done_at desc;
end;
$function$;

-- Рекомендованный ремонт: у позиций added и updated может прийти unit_cost.
create or replace function public.save_order_recommended(p_order_id uuid, p_data jsonb)
returns void language plpgsql security definer set search_path = public
as $$
declare
  op jsonb;
  l public.order_recommended_lines%rowtype;
  n public.order_recommended_lines%rowtype;
  v_approved boolean := (p_data ->> 'approved')::boolean;
  new_id uuid;
  old_total numeric;
  v_name text;
  v_description text;
  changes jsonb := '[]'::jsonb;
begin
  -- Два одновременных сохранения одного заказа идут по очереди.
  perform 1 from public.orders where id = p_order_id for update;
  if not found then raise exception 'Заказ не найден.'; end if;
  perform public.assert_order_access(p_order_id);
  old_total := public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id));

  perform set_config('endoteka.recommended_log', 'off', true);

  for op in select value from jsonb_array_elements(coalesce(p_data -> 'removed', '[]'::jsonb)) loop
    select * into l from public.order_recommended_lines where id = (op #>> '{}')::uuid and order_id = p_order_id;
    continue when l.id is null; -- уже убрал другой сотрудник
    perform public.remove_order_recommended_line(l.id);
    changes := changes || jsonb_build_object('action', 'removed', 'name', l.name,
      'quantity', l.quantity, 'unit_price', l.unit_price);
  end loop;

  for op in select value from jsonb_array_elements(coalesce(p_data -> 'updated', '[]'::jsonb)) loop
    select * into l from public.order_recommended_lines where id = (op ->> 'id')::uuid and order_id = p_order_id;
    if l.id is null then
      raise exception 'Позицию рекомендованного ремонта уже убрал другой сотрудник. Обновите заказ.';
    end if;
    perform public.update_order_recommended_line(
      l.id, coalesce((op ->> 'quantity')::numeric, l.quantity), coalesce((op ->> 'unit_price')::numeric, l.unit_price));

    -- Название и описание: только у позиций «только для заказа», права — как на правку рекомендованного ремонта.
    v_name := case when op ? 'name' then btrim(coalesce(op ->> 'name', '')) else l.name end;
    v_description := case when op ? 'description' then btrim(coalesce(op ->> 'description', '')) else l.description end;
    if v_name is distinct from l.name or v_description is distinct from l.description then
      perform public.assert_recommended_edit(p_order_id);
      if l.item_id is not null or l.template_id is not null then
        raise exception 'Название позиции из справочника меняется в самом справочнике.';
      end if;
      if v_name = '' then
        raise exception 'Укажите наименование.';
      end if;
      update public.order_recommended_lines
        set name = v_name, description = coalesce(v_description, ''), updated_at = now()
        where id = l.id;
    end if;

    -- Закупочная стоимость: в историю заказа не пишем, её видят не все (запись есть в журнале действий).
    if op ? 'unit_cost' then
      perform public.set_order_line_costs(p_order_id,
        jsonb_build_array(jsonb_build_object('line_id', l.id, 'unit_cost', op -> 'unit_cost')));
    end if;

    select * into n from public.order_recommended_lines where id = l.id;
    if n.quantity <> l.quantity or n.unit_price <> l.unit_price
       or n.name is distinct from l.name or n.description is distinct from l.description then
      changes := changes || (jsonb_build_object('action', 'updated', 'name', n.name,
        'quantity', n.quantity, 'unit_price', n.unit_price,
        'from_quantity', l.quantity, 'from_unit_price', l.unit_price)
        || case when n.name is distinct from l.name then jsonb_build_object('from_name', l.name) else '{}'::jsonb end);
    end if;
  end loop;

  for op in select value from jsonb_array_elements(coalesce(p_data -> 'added', '[]'::jsonb)) loop
    new_id := public.add_order_recommended_line(p_order_id, op);
    select * into n from public.order_recommended_lines where id = new_id;
    -- Внутри одной операции now() одинаков: сохраняем порядок, в котором позиции набирали.
    update public.order_recommended_lines set created_at = clock_timestamp() where id = n.id;
    if op ? 'unit_cost' then
      perform public.set_order_line_costs(p_order_id,
        jsonb_build_array(jsonb_build_object('line_id', new_id, 'unit_cost', op -> 'unit_cost')));
    end if;
    changes := changes || jsonb_build_object('action', 'added', 'name', n.name,
      'quantity', n.quantity, 'unit_price', n.unit_price);
  end loop;

  if jsonb_array_length(changes) > 0 then
    perform set_config('endoteka.recommended_log', case when v_approved is null then '' else 'no_total' end, true);
    perform public.log_recommended_event(p_order_id, 'recommended_updated', 'Изменён рекомендованный ремонт',
      old_total, jsonb_build_object('lines', changes));
  end if;

  if v_approved is not null then
    perform set_config('endoteka.recommended_log', 'no_total', true);
    perform public.set_order_repair_choice(p_order_id, v_approved, false);
    -- Одна запись о сумме на всё сохранение.
    if public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id)) <> old_total then
      insert into public.order_journal_events (order_id, event_type, actor_id, summary, payload)
      select p_order_id, 'total_changed', auth.uid(), 'Сумма заказа', jsonb_build_object(
        'old_total', old_total, 'new_total', s.total,
        'changes', jsonb_build_array(jsonb_build_object(
          'field', 'total', 'label', 'Сумма заказа', 'from', old_total, 'to', s.total)))
      from (select public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id)) as total) s;
    end if;
  end if;

  perform set_config('endoteka.recommended_log', '', true);
end;
$$;

notify pgrst, 'reload schema';
