-- =============================================================================
-- Полная изоляция заказов от справочника (23.12.2026).
--
-- Решение владельца: правка услуги или запчасти в справочнике не меняет уже созданные заказы.
-- Раньше она переписывала название, описание и цену во всех незакрытых заказах, без записи в истории.
--
-- 1. Убраны триггеры, которые переписывали строки заказов.
-- 2. Название складской детали и описание услуги раньше не записывались в заказ, а читались из справочника
--    на лету (в том числе в закрытых заказах). Теперь строка запоминает их при добавлении.
-- 3. Уже созданным строкам записано то, что они показывают сегодня: на экране ничего не меняется.
--
-- Цены, количество и суммы заказов не трогаются. Повторный запуск безопасен.
-- =============================================================================

drop trigger if exists inventory_items_sync_orders on public.inventory_items;
drop trigger if exists service_templates_sync_orders on public.service_templates;
drop function if exists public.sync_item_to_open_orders();
drop function if exists public.sync_service_to_open_orders();

-- Новая строка заказа запоминает название и описание из справочника.
create or replace function public.freeze_order_part_line()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.item_id is not null and btrim(coalesce(new.name, '')) = '' then
    select i.name into new.name from public.inventory_items i where i.id = new.item_id;
    new.name := coalesce(new.name, '');
  end if;
  return new;
end;
$$;

create or replace function public.freeze_order_service_line()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.template_id is not null and btrim(coalesce(new.description, '')) = '' then
    select t.description into new.description from public.service_templates t where t.id = new.template_id;
    new.description := coalesce(new.description, '');
  end if;
  return new;
end;
$$;

revoke all on function public.freeze_order_part_line() from public, anon, authenticated;
revoke all on function public.freeze_order_service_line() from public, anon, authenticated;

drop trigger if exists order_part_lines_freeze on public.order_part_lines;
create trigger order_part_lines_freeze before insert on public.order_part_lines
  for each row execute function public.freeze_order_part_line();
drop trigger if exists order_service_lines_freeze on public.order_service_lines;
create trigger order_service_lines_freeze before insert on public.order_service_lines
  for each row execute function public.freeze_order_service_line();

-- Существующие строки: записываем то, что показывается сейчас.
update public.order_part_lines l
set name = i.name
from public.inventory_items i
where i.id = l.item_id and btrim(coalesce(l.name, '')) = '';

update public.order_service_lines l
set description = t.description
from public.service_templates t
where t.id = l.template_id and btrim(coalesce(l.description, '')) = '' and btrim(coalesce(t.description, '')) <> '';

-- Описание услуги — только из самой строки заказа.
create or replace function public.get_order_service_lines(target_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_order_access(target_order_id);
  if not public.has_permission('orders:read') then
    raise exception 'Недостаточно прав для состава заказа.';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id,
      'order_id', l.order_id,
      'template_id', l.template_id,
      'name', l.name,
      'description', coalesce(l.description, ''),
      'quantity', l.quantity,
      'unit_price', case when public.can_see_order_prices() then l.unit_price else 0 end,
      'actor_name', coalesce(p.full_name, p.email, ''),
      'created_at', l.created_at
    ) order by l.created_at)
    from public.order_service_lines l
    left join public.profiles p on p.id = l.created_by
    where l.order_id = target_order_id
  ), '[]'::jsonb);
end;
$$;

notify pgrst, 'reload schema';
