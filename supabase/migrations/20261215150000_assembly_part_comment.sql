-- =============================================================================
-- Комментарий к позиции сборки — сохраняется сразу (15.12.2026).
--
-- Раньше комментарий позиции попадал в черновик и сохранялся только кнопкой «Сохранить»
-- вместе со всем составом. Теперь при уходе из поля он сохраняется сразу,
-- и в историю сборки добавляется сообщение (event_type = 'comment', как обычный комментарий):
-- «К позиции «…» добавлен комментарий: …» (или «изменён»).
-- Права — как у сохранения состава сборки (orders:update).
-- =============================================================================

create or replace function public.set_order_assembly_part_comment(p_part_id uuid, p_comment text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  part public.order_assembly_parts%rowtype;
  next_comment text := btrim(coalesce(p_comment, ''));
  message text;
begin
  if not public.has_permission('orders:update') then
    raise exception 'Недостаточно прав для изменения сборки.';
  end if;
  if char_length(next_comment) > 4000 then
    raise exception 'Комментарий не должен превышать 4000 символов.';
  end if;

  select * into part from public.order_assembly_parts where id = p_part_id for update;
  if part.id is null then
    raise exception 'Позиция сборки не найдена.';
  end if;
  if part.comment = next_comment then
    return;
  end if;

  update public.order_assembly_parts
  set comment = next_comment, updated_at = now()
  where id = p_part_id;

  if next_comment <> '' then
    message := case when part.comment = '' then 'К позиции «' || part.name || '» добавлен комментарий: '
                    else 'К позиции «' || part.name || '» изменён комментарий: ' end
               || next_comment;
  else
    message := 'Комментарий к позиции «' || part.name || '» удалён';
  end if;

  insert into public.order_assembly_journal_events (order_id, event_type, actor_id, summary, payload)
  values (
    part.order_id,
    'comment',
    auth.uid(),
    message,
    jsonb_build_object('body', message, 'kind', 'part_comment', 'part_id', part.id, 'comment', next_comment)
  );
end;
$$;

revoke all on function public.set_order_assembly_part_comment(uuid, text) from public, anon;
grant execute on function public.set_order_assembly_part_comment(uuid, text) to authenticated;

notify pgrst, 'reload schema';
