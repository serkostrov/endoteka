-- =============================================================================
-- Рекомендованный ремонт сохраняется кнопкой «Сохранить» (17.12.2026).
--
-- Все правки — добавленные, изменённые, убранные позиции и галочка — приходят одним
-- вызовом: либо сохраняется всё, либо ничего. В истории заказа это одна запись со списком
-- позиций и ценами (цены видит только тот, кому они положены) вместо записи на каждую правку.
-- =============================================================================

-- Пока идёт общее сохранение, отдельные функции в историю не пишут:
-- endoteka.recommended_log = 'off' — молчат совсем, 'no_total' — без записи о сумме.
create or replace function public.log_recommended_event(
  p_order_id uuid, p_type text, p_summary text, p_old_total numeric default null, p_payload jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  mode text := coalesce(current_setting('endoteka.recommended_log', true), '');
  new_total numeric;
begin
  if mode = 'off' then
    return;
  end if;
  insert into public.order_journal_events (order_id, event_type, actor_id, summary, payload)
  values (p_order_id, p_type, auth.uid(), p_summary, p_payload);

  if p_old_total is null or mode = 'no_total' then
    return;
  end if;
  new_total := public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id));
  if p_old_total <> new_total then
    insert into public.order_journal_events (order_id, event_type, actor_id, summary, payload)
    values (p_order_id, 'total_changed', auth.uid(), 'Сумма заказа', jsonb_build_object(
      'old_total', p_old_total,
      'new_total', new_total,
      'changes', jsonb_build_array(jsonb_build_object(
        'field', 'total', 'label', 'Сумма заказа', 'from', p_old_total, 'to', new_total))
    ));
  end if;
end;
$$;

-- p_data: added [{kind, item_id, template_id, name, description, quantity, unit_price}],
--         updated [{id, quantity?, unit_price?}], removed [id], approved (если меняли галочку).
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
    select * into n from public.order_recommended_lines where id = l.id;
    if n.quantity <> l.quantity or n.unit_price <> l.unit_price then
      changes := changes || jsonb_build_object('action', 'updated', 'name', n.name,
        'quantity', n.quantity, 'unit_price', n.unit_price,
        'from_quantity', l.quantity, 'from_unit_price', l.unit_price);
    end if;
  end loop;

  for op in select value from jsonb_array_elements(coalesce(p_data -> 'added', '[]'::jsonb)) loop
    new_id := public.add_order_recommended_line(p_order_id, op);
    select * into n from public.order_recommended_lines where id = new_id;
    -- Внутри одной операции now() одинаков: сохраняем порядок, в котором позиции набирали.
    update public.order_recommended_lines set created_at = clock_timestamp() where id = n.id;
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

-- Цены внутри записи истории не отдаём тем, кому суммы не положены.
create or replace function public.visible_journal_payload(event_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  result jsonb := coalesce(event_payload, '{}'::jsonb);
begin
  if not public.can_see_order_prices() then
    result := result - array['unit_price', 'from_unit_price', 'to_unit_price', 'old_total', 'new_total'];
    if jsonb_typeof(result -> 'lines') = 'array' then
      result := jsonb_set(result, '{lines}', coalesce((
        select jsonb_agg(case when jsonb_typeof(c) = 'object' then c - array['unit_price', 'from_unit_price'] else c end)
        from jsonb_array_elements(result -> 'lines') as c
      ), '[]'::jsonb));
    end if;
  end if;
  if not public.can_see_customers() then
    result := result - array['customer_id', 'previous_customer_id', 'customer_name'];
  end if;
  if jsonb_typeof(result -> 'changes') = 'array' then
    result := jsonb_set(result, '{changes}', coalesce((
      select jsonb_agg(c)
      from jsonb_array_elements(result -> 'changes') as c
      where (public.can_see_order_prices() or coalesce(c ->> 'field', '') not in ('total', 'unit_price', 'price'))
        and (public.can_see_customers() or coalesce(c ->> 'field', '') <> 'customer_id')
    ), '[]'::jsonb));
  end if;
  return result;
end;
$$;

revoke all on function public.save_order_recommended(uuid, jsonb) from public, anon;
grant execute on function public.save_order_recommended(uuid, jsonb) to authenticated, service_role;

notify pgrst, 'reload schema';
