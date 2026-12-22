-- =============================================================================
-- Повторная выдача заказа с гарантией (22.12.2026).
--
-- На заказ в базе хранится одна гарантия, а смена статуса каждый раз пыталась добавить
-- новую. Если заказ уже выдавали с гарантией и вернули в «Готов», выдать его снова было
-- нельзя: «Не удалось сменить статус». Теперь при повторной выдаче срок обновляется,
-- а прежние даты остаются в журнале действий.
-- Второй случай с той же ошибкой: карточку прибора удалили, гарантию записать не к чему.
-- Теперь сообщение говорит, что сделать.
-- Меняются только эти места функции, права и остальное прежние. Запускать повторно безопасно.
-- =============================================================================
begin;

do $do$
declare
  sig constant regprocedure := 'public.change_order_status(uuid, uuid, date, date)'::regprocedure;
  src text := replace(pg_get_functiondef(sig), E'\r', '');
  marks constant text[] := array[
    $q$  needs_warranty boolean := false;
begin$q$,
    $q$      raise exception 'Дата окончания гарантии не может быть раньше начала.';
    end if;
$q$,
    $q$    values (current_row.device_id, target_order_id, warranty_start, warranty_end, auth.uid());
$q$,
    $q$    jsonb_build_object('from', current_row.status_id, 'to', target_status_id, 'to_code', to_code)
$q$
  ];
  fixed constant text[] := array[
    $q$  needs_warranty boolean := false;
  previous_warranty jsonb;
begin$q$,
    $q$      raise exception 'Дата окончания гарантии не может быть раньше начала.';
    end if;
    if current_row.device_id is null then
      raise exception 'Карточка прибора этого заказа удалена, гарантию записать не к чему. Выберите прибор в заказе заново и повторите выдачу.';
    end if;
    select jsonb_build_object('previous_warranty_start', w.starts_on, 'previous_warranty_end', w.ends_on)
      into previous_warranty
    from public.device_warranties w
    where w.order_id = target_order_id;
$q$,
    $q$    values (current_row.device_id, target_order_id, warranty_start, warranty_end, auth.uid())
    on conflict (order_id) do update
      set device_id = excluded.device_id,
          starts_on = excluded.starts_on,
          ends_on = excluded.ends_on,
          created_by = excluded.created_by;
$q$,
    $q$    jsonb_build_object('from', current_row.status_id, 'to', target_status_id, 'to_code', to_code)
      || coalesce(previous_warranty, '{}'::jsonb)
$q$
  ];
  i integer;
begin
  if position('previous_warranty jsonb;' in src) > 0 then
    raise notice 'Уже применено.';
    return;
  end if;
  for i in 1 .. array_length(marks, 1) loop
    if (length(src) - length(replace(src, marks[i], ''))) <> length(marks[i]) then
      raise exception 'В функции change_order_status не найдено место % для замены.', i;
    end if;
    src := replace(src, marks[i], fixed[i]);
  end loop;
  execute src;
end;
$do$;

notify pgrst, 'reload schema';
commit;
