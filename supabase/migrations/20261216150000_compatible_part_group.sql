-- =============================================================================
-- Совместимость детали: группа запасных частей (16.12.2026).
--
-- 1) list_item_compatible_groups — в какой группе деталь стоит у каждого прибора.
-- 2) set_device_compatible_part_group — перенести деталь в другую группу прибора.
-- Таблицы и добавление (add_device_compatible_part) не меняются: сайт теперь
-- сам передаёт выбранную группу. Раньше не передавал — и деталь попадала в первую.
-- =============================================================================

create or replace function public.list_item_compatible_groups(target_item_id uuid)
returns table (link_id uuid, group_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (
    public.has_permission('devices:read')
    or public.has_permission('settings:update')
    or public.can_read_inventory()
    or public.has_permission('orders:read')
  ) then
    raise exception 'Недостаточно прав для просмотра подходящих приборов.';
  end if;

  return query
  select link.id, link.group_id
  from public.device_compatible_parts link
  where link.item_id = target_item_id;
end;
$$;

create or replace function public.set_device_compatible_part_group(
  target_reference_item_id uuid,
  target_item_id uuid,
  target_group_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  next_order integer;
begin
  if not public.has_permission('settings:update') then
    raise exception 'Недостаточно прав для изменения подходящих деталей.';
  end if;
  if not exists (select 1 from public.device_compatible_part_groups where id = target_group_id) then
    raise exception 'Группа не найдена.';
  end if;

  -- В новой группе деталь встаёт последней.
  select coalesce(max(p.sort_order), -1) + 1
    into next_order
  from public.device_compatible_parts p
  where p.reference_item_id = target_reference_item_id
    and p.group_id = target_group_id;

  update public.device_compatible_parts p
  set group_id = target_group_id,
      sort_order = next_order
  where p.reference_item_id = target_reference_item_id
    and p.item_id = target_item_id
    and p.group_id is distinct from target_group_id;

  if not found and not exists (
    select 1 from public.device_compatible_parts p
    where p.reference_item_id = target_reference_item_id and p.item_id = target_item_id
  ) then
    raise exception 'Эта деталь не привязана к прибору.';
  end if;
end;
$$;

revoke all on function public.list_item_compatible_groups(uuid) from public, anon;
revoke all on function public.set_device_compatible_part_group(uuid, uuid, uuid) from public, anon;
grant execute on function public.list_item_compatible_groups(uuid) to authenticated;
grant execute on function public.set_device_compatible_part_group(uuid, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
