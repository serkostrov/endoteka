-- =============================================================================
-- Рекомендованный ремонт: смена названия и описания позиции (18.12.2026).
--
-- Позиции «только для заказа» в рекомендованном ремонте теперь можно переименовать
-- в той же панели справа, что и в минимальном ремонте. Название уходит общей кнопкой
-- «Сохранить» вместе с количеством и ценой. В истории — «было → стало».
-- Меняется только функция save_order_recommended; таблицы и права не трогаются.
-- Повторный запуск безопасен.
-- =============================================================================

-- p_data: added [{kind, item_id, template_id, name, description, quantity, unit_price}],
--         updated [{id, quantity?, unit_price?, name?, description?}], removed [id], approved (если меняли галочку).
-- Название и описание меняются только у позиций «только для заказа» (не из справочника).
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
