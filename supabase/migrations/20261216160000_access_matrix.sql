-- =============================================================================
-- Права доступа по матрице владельца от 16.12.2026.
--
-- 1) Новые права: слипшиеся разделены (цены, работы и детали, закрытые заказы,
--    история, карточки моделей, деньги, «видеть все заказы», «суммы ремонта»).
-- 2) Запись в заказы стерегут триггеры на таблицах: правило одно для всех экранов.
-- 3) Чтение: клиент, суммы и чужие заказы закрыты в базе, а не только на экране.
-- 4) Роли: нынешний «Гость» становится «Внешним инженером» (люди остаются в роли),
--    новая роль «Гость» видит всё и ничего не меняет.
-- 5) Карточка запчасти больше не переписывает закрытые заказы.
--
-- Всё в одной транзакции: при любой ошибке база остаётся как была.
-- Прежние права ролей сохраняются в role_permissions_backup_20261216.
-- =============================================================================
begin;

create table if not exists public.role_permissions_backup_20261216 as
select r.id as role_id, r.code as role_code, r.name as role_name, p.code as permission_code
from public.roles r
left join public.role_permissions rp on rp.role_id = r.id
left join public.permissions p on p.id = rp.permission_id;
alter table public.role_permissions_backup_20261216 enable row level security;
revoke all on table public.role_permissions_backup_20261216 from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Новые права
-- -----------------------------------------------------------------------------
insert into public.permissions (code, name) values
  ('orders:read_all', 'Заказы: видеть все, а не только свои'),
  ('orders:read_prices', 'Заказы: видеть суммы ремонта'),
  ('orders:edit_work', 'Заказы: работы и детали'),
  ('orders:edit_prices', 'Заказы: цены и сроки'),
  ('orders:edit_closed', 'Заказы: менять закрытые'),
  ('orders:comment', 'Заказы: комментарии и фото в истории'),
  ('devices:edit_models', 'Приборы: карточки моделей и подходящие запчасти'),
  ('tasks:read_all', 'Задачи: видеть все'),
  ('finance:read', 'Деньги: прибыль и сводка руководителя')
on conflict (code) do update set name = excluded.name;

-- -----------------------------------------------------------------------------
-- 2. Помощники
-- -----------------------------------------------------------------------------
-- Служебный процесс: сотрудника нет, и это не посетитель без входа.
create or replace function public.is_service_call()
returns boolean language sql stable security definer set search_path = public
as $$ select auth.uid() is null and coalesce(auth.role(), '') <> 'anon'; $$;

create or replace function public.order_scope_all()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_service_call() or public.has_permission('orders:read_all'); $$;

create or replace function public.can_see_customers()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_service_call() or public.has_permission('customers:read'); $$;

create or replace function public.can_see_order_prices()
returns boolean language sql stable security definer set search_path = public
as $$ select public.is_service_call() or public.has_permission('orders:read_prices'); $$;

create or replace function public.visible_customer(customer_name text)
returns text language sql stable security definer set search_path = public
as $$ select case when public.can_see_customers() then coalesce(customer_name, '') else '' end; $$;

create or replace function public.can_read_order(target_order_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.order_scope_all()
    or exists (
      select 1 from public.orders o
      where o.id = target_order_id and o.responsible_id = auth.uid()
    );
$$;

-- Для путей в хранилище: первая папка — id заказа.
create or replace function public.can_read_order_folder(folder text)
returns boolean language plpgsql stable security definer set search_path = public
as $$
begin
  return public.can_read_order(folder::uuid);
exception
  when invalid_text_representation then
    return false;
end;
$$;

create or replace function public.can_read_device(target_device_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select public.is_service_call()
    or public.has_permission('devices:read')
    or exists (
      select 1 from public.orders o
      where o.device_id = target_device_id
        and public.has_permission('orders:read')
        and (public.has_permission('orders:read_all') or o.responsible_id = auth.uid())
    );
$$;

create or replace function public.assert_order_access(target_order_id uuid)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  -- Несуществующий заказ отсеет сама вызывающая функция.
  if not public.can_read_order(target_order_id)
     and exists (select 1 from public.orders where id = target_order_id) then
    raise exception 'Этот заказ вам недоступен.';
  end if;
end;
$$;

create or replace function public.order_is_closed(target_order_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((
    select m.is_terminal
    from public.orders o
    join public.order_status_meta m on m.status_id = o.status_id
    where o.id = target_order_id
  ), false);
$$;

-- -----------------------------------------------------------------------------
-- 3. Сторожа записи на таблицах заказа
-- -----------------------------------------------------------------------------
create or replace function public.guard_order_update()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  was_closed boolean;
begin
  if auth.uid() is null or current_setting('app.skip_order_guard', true) = 'on' then
    return new;
  end if;

  if (new.deadline is distinct from old.deadline or new.ready_date is distinct from old.ready_date)
     and not public.has_permission('orders:edit_prices') then
    raise exception 'Недостаточно прав, чтобы менять сроки заказа.';
  end if;

  if new.responsible_id is distinct from old.responsible_id
     and not public.has_permission('orders:assign') then
    raise exception 'Недостаточно прав для назначения ответственного.';
  end if;

  if new.customer_id is distinct from old.customer_id
     and not public.has_permission('customers:read') then
    raise exception 'Недостаточно прав, чтобы менять клиента.';
  end if;

  select coalesce(m.is_terminal, false) into was_closed
  from public.order_status_meta m where m.status_id = old.status_id;

  -- Снимок прибора (device_*, serial_number) обновляется сам, его не считаем правкой заказа.
  if coalesce(was_closed, false)
     and not public.has_permission('orders:edit_closed')
     and (
       new.status_id is distinct from old.status_id
       or new.customer_id is distinct from old.customer_id
       or new.device_id is distinct from old.device_id
       or new.claimed_malfunction is distinct from old.claimed_malfunction
       or new.completeness is distinct from old.completeness
       or new.external_condition is distinct from old.external_condition
       or new.deadline is distinct from old.deadline
       or new.ready_date is distinct from old.ready_date
       or new.responsible_id is distinct from old.responsible_id
     ) then
    raise exception 'Заказ закрыт. Изменить его может менеджер или руководитель.';
  end if;

  return new;
end;
$$;

drop trigger if exists orders_guard_update on public.orders;
create trigger orders_guard_update before update on public.orders
  for each row execute function public.guard_order_update();

create or replace function public.guard_order_insert()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and new.responsible_id is not null
     and new.responsible_id <> auth.uid()
     and not public.has_permission('orders:assign') then
    raise exception 'Недостаточно прав для назначения ответственного. Оставьте поле пустым.';
  end if;
  return new;
end;
$$;

drop trigger if exists orders_guard_insert on public.orders;
create trigger orders_guard_insert before insert on public.orders
  for each row execute function public.guard_order_insert();

-- Состав работ: услуги и детали заказа.
create or replace function public.guard_order_lines()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  line_order_id uuid;
  base_price numeric;
begin
  if tg_op = 'DELETE' then
    line_order_id := old.order_id;
  else
    line_order_id := new.order_id;
  end if;

  if auth.uid() is null or current_setting('app.skip_order_guard', true) = 'on' then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  if not public.has_permission('orders:edit_work') then
    raise exception 'Недостаточно прав, чтобы менять работы и детали.';
  end if;

  if public.order_is_closed(line_order_id) and not public.has_permission('orders:edit_closed') then
    raise exception 'Заказ закрыт. Изменить его может менеджер или руководитель.';
  end if;

  if not public.has_permission('orders:edit_prices') then
    if tg_op = 'UPDATE' and new.unit_price is distinct from old.unit_price then
      raise exception 'Недостаточно прав, чтобы менять цены в заказе.';
    end if;
    if tg_op = 'INSERT' then
      -- Без права на цены строка добавляется по цене справочника.
      if tg_table_name = 'order_part_lines' and to_jsonb(new) ->> 'item_id' is not null then
        select i.repair_price into base_price from public.inventory_items i
        where i.id = (to_jsonb(new) ->> 'item_id')::uuid;
      elsif tg_table_name = 'order_service_lines' and to_jsonb(new) ->> 'template_id' is not null then
        select t.unit_price into base_price from public.service_templates t
        where t.id = (to_jsonb(new) ->> 'template_id')::uuid;
      end if;
      if base_price is not null then
        new.unit_price := base_price;
      elsif coalesce(new.unit_price, 0) <> 0 then
        raise exception 'Строку со своей ценой может добавить менеджер, главный инженер или руководитель. Выберите позицию из справочника.';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists order_part_lines_guard on public.order_part_lines;
create trigger order_part_lines_guard before insert or update or delete on public.order_part_lines
  for each row execute function public.guard_order_lines();
drop trigger if exists order_service_lines_guard on public.order_service_lines;
create trigger order_service_lines_guard before insert or update or delete on public.order_service_lines
  for each row execute function public.guard_order_lines();

-- Сборка: список деталей под ремонт, цен в нём нет.
create or replace function public.guard_order_assembly_parts()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and not public.has_permission('orders:edit_work') then
    raise exception 'Недостаточно прав, чтобы менять сборку.';
  end if;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;

drop trigger if exists order_assembly_parts_guard on public.order_assembly_parts;
create trigger order_assembly_parts_guard before insert or update or delete on public.order_assembly_parts
  for each row execute function public.guard_order_assembly_parts();

-- -----------------------------------------------------------------------------
-- 4. Карточка запчасти и услуги: обновляем только то, что изменилось, и только в открытых заказах.
-- Раньше любое сохранение карточки переписывало цену во всех заказах, включая закрытые.
-- -----------------------------------------------------------------------------
create or replace function public.sync_item_to_open_orders()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.skip_order_guard', 'on', true);
  update public.order_part_lines l
  set name = case when new.name is distinct from old.name then new.name else l.name end,
      unit_price = case when new.repair_price is distinct from old.repair_price then new.repair_price else l.unit_price end
  where l.item_id = new.id
    and not public.order_is_closed(l.order_id);
  perform set_config('app.skip_order_guard', 'off', true);
  return new;
end;
$$;

drop trigger if exists inventory_items_sync_orders on public.inventory_items;
create trigger inventory_items_sync_orders after update of name, repair_price on public.inventory_items
  for each row when (new.name is distinct from old.name or new.repair_price is distinct from old.repair_price)
  execute function public.sync_item_to_open_orders();

create or replace function public.sync_service_to_open_orders()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  perform set_config('app.skip_order_guard', 'on', true);
  update public.order_service_lines l
  set name = case when new.name is distinct from old.name then new.name else l.name end,
      description = case when new.description is distinct from old.description then new.description else l.description end,
      unit_price = case when new.unit_price is distinct from old.unit_price then new.unit_price else l.unit_price end
  where l.template_id = new.id
    and not public.order_is_closed(l.order_id);
  perform set_config('app.skip_order_guard', 'off', true);
  return new;
end;
$$;

drop trigger if exists service_templates_sync_orders on public.service_templates;
create trigger service_templates_sync_orders after update of name, description, unit_price on public.service_templates
  for each row when (
    new.name is distinct from old.name
    or new.description is distinct from old.description
    or new.unit_price is distinct from old.unit_price
  )
  execute function public.sync_service_to_open_orders();

-- -----------------------------------------------------------------------------
-- 5. Точечные замены внутри существующих функций.
-- Берём действующий текст функции, меняем одно место, остальное не трогаем.
-- Не нашли нужное место — ошибка, и вся миграция откатывается.
-- -----------------------------------------------------------------------------
create or replace function pg_temp.patch(fn text, old_text text, new_text text)
returns void language plpgsql as $$
declare
  f record;
  src text;
  hits integer := 0;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname = fn
  loop
    src := replace(pg_get_functiondef(f.oid), E'\r', '');
    if position(old_text in src) > 0 then
      execute replace(src, old_text, new_text);
      hits := hits + 1;
    elsif position(new_text in src) > 0 then
      hits := hits + 1; -- уже заменено (повторный запуск)
    end if;
  end loop;
  if hits = 0 then
    raise exception 'Права: в функции % не найдено место для замены: %', fn, left(old_text, 120);
  end if;
end;
$$;

-- Доступ к конкретному заказу: первой строкой во всех функциях, куда приходит target_order_id.
do $do$
declare
  f record;
  src text;
begin
  for f in
    select p.oid, p.proname
    from pg_proc p
    join pg_language l on l.oid = p.prolang and l.lanname = 'plpgsql'
    where p.pronamespace = 'public'::regnamespace
      and 'target_order_id' = any (p.proargnames)
      and p.prosrc ~ 'has_permission|has_role|assert_'
      and p.proname not in ('assert_order_access')
  loop
    src := replace(pg_get_functiondef(f.oid), E'\r', '');
    if position('public.assert_order_access(' in src) = 0 then
      execute regexp_replace(src, E'\nbegin\n', E'\nbegin\n  perform public.assert_order_access(target_order_id);\n');
    end if;
  end loop;
end;
$do$;

-- История заказа: отдельное право вместо «менять заказ».
select pg_temp.patch(fn,
  $q$(public.has_permission('orders:update') or public.has_permission('orders:create'))$q$,
  $q$public.has_permission('orders:comment')$q$)
from unnest(array[
  'add_order_journal_note', 'add_order_assembly_journal_note',
  'add_order_attachment_url', 'add_order_assembly_attachment_url',
  'register_order_file', 'register_order_assembly_file'
]) as fn;
select pg_temp.patch('delete_journal_comment',
  $q$can_write := public.has_permission('orders:update') or public.has_permission('orders:create');$q$,
  $q$can_write := public.has_permission('orders:comment');$q$);

-- Файлы: свой удаляет автор, чужой — тот, кому можно удалять заказы.
select pg_temp.patch('delete_order_attachment',
  $q$  if not public.has_permission('orders:update') then
    raise exception 'Недостаточно прав для удаления файла.';
  end if;
$q$,
  $q$  if not public.has_permission('orders:delete') and not exists (
    select 1 from public.order_attachments a
    where a.id = target_attachment_id and a.created_by = auth.uid() and public.has_permission('orders:comment')
  ) then
    raise exception 'Удалить файл может тот, кто его добавил, или руководитель.';
  end if;
$q$);
select pg_temp.patch('delete_order_assembly_attachment',
  $q$  if not public.has_permission('orders:update') then
    raise exception 'Недостаточно прав для удаления файла.';
  end if;
$q$,
  $q$  if not public.has_permission('orders:delete') and not exists (
    select 1 from public.order_assembly_attachments a
    where a.id = target_attachment_id and a.created_by = auth.uid() and public.has_permission('orders:comment')
  ) then
    raise exception 'Удалить файл может тот, кто его добавил, или руководитель.';
  end if;
$q$);

-- Приход и списание: автор отменяет в течение суток, дальше — только руководитель.
select pg_temp.patch('delete_inventory_receipt',
  $q$  if current_row.reversed_at is not null then$q$,
  $q$  if not public.has_permission('inventory:delete') then
    if current_row.created_by is distinct from auth.uid()
       or greatest(current_row.created_at, (
         select max(m.created_at) from public.inventory_movements m
         where m.reference_type = 'receipt' and m.reference_id = target_receipt_id and m.movement_type = 'receipt'
       )) < now() - interval '24 hours' then
      raise exception 'Отменить приход может тот, кто его оформил, в течение суток. Позже — только руководитель.';
    end if;
    if delete_mode = 'hide' then
      raise exception 'Скрыть приход без отмены может только руководитель.';
    end if;
  end if;

  if current_row.reversed_at is not null then$q$);
select pg_temp.patch('delete_inventory_write_off',
  $q$  if current_row.reversed_at is not null then$q$,
  $q$  if not public.has_permission('inventory:delete') then
    if current_row.created_by is distinct from auth.uid()
       or greatest(current_row.created_at, (
         select max(m.created_at) from public.inventory_movements m
         where m.reference_type = 'inventory_write_off' and m.reference_id = target_write_off_id
       )) < now() - interval '24 hours' then
      raise exception 'Отменить списание может тот, кто его оформил, в течение суток. Позже — только руководитель.';
    end if;
    if delete_mode = 'hide' then
      raise exception 'Скрыть списание без отмены может только руководитель.';
    end if;
  end if;

  if current_row.reversed_at is not null then$q$);

-- Карточки моделей приборов и совместимость: отдельно от «Настроек».
select pg_temp.patch(fn, $q$public.has_permission('settings:update')$q$, $q$public.has_permission('devices:edit_models')$q$)
from unnest(array[
  'add_device_compatible_part', 'remove_device_compatible_part', 'reorder_device_compatible_parts',
  'set_device_compatible_part_group', 'register_reference_item_photo', 'delete_reference_item_photo',
  'set_reference_item_photo_cover'
]) as fn;
select pg_temp.patch('save_dynamic_field_values',
  $q$      or public.has_permission('settings:update')$q$,
  $q$      or public.has_permission('devices:edit_models')$q$);
select pg_temp.patch('upsert_reference_item',
  $q$can_write_settings := public.has_permission('settings:update');$q$,
  $q$can_write_settings := public.has_permission('settings:update')
    or (
      public.has_permission('devices:edit_models')
      and set_code in ('device_groups', 'device_brands', 'device_models', 'device_modifications')
    )
    or (
      target_id is null
      and public.has_permission('inventory:update')
      and set_code in ('inventory_categories', 'units_of_measure')
    );$q$);

-- Поля карточки заказа: только доступный заказ; поля состава работ — с правом на работы.
select pg_temp.patch('save_dynamic_field_values',
  $q$  elsif target_entity_code = 'order_work' then
    permission_code := 'orders:update';$q$,
  $q$  elsif target_entity_code = 'order_work' then
    permission_code := 'orders:edit_work';$q$);
select pg_temp.patch('save_dynamic_field_values',
  $q$  if jsonb_typeof(coalesce(field_values, '{}'::jsonb)) <> 'object' then$q$,
  $q$  if target_entity_code in ('orders', 'order_work', 'diagnostics') then
    perform public.assert_order_access(target_record_id);
  end if;
  if target_entity_code in ('orders', 'order_work')
     and public.order_is_closed(target_record_id)
     and not public.has_permission('orders:edit_closed') then
    raise exception 'Заказ закрыт. Изменить его может менеджер или руководитель.';
  end if;

  if jsonb_typeof(coalesce(field_values, '{}'::jsonb)) <> 'object' then$q$);
select pg_temp.patch('list_dynamic_field_values',
  $q$  return query$q$,
  $q$  if target_entity_code in ('orders', 'order_work', 'diagnostics') then
    perform public.assert_order_access(target_record_id);
  end if;

  return query$q$);

-- Обновление заказов из карточек теперь делают триггеры выше.
select pg_temp.patch('update_inventory_item',
  $q$  update public.order_part_lines
  set
    name = clean_name,
    unit_price = clean_repair
  where item_id = target_item_id;
$q$, $q$  -- Заказы обновляет триггер inventory_items_sync_orders.
$q$);
select pg_temp.patch('update_service_template',
  $q$  update public.order_service_lines
  set
    name = clean_name,
    description = clean_description,
    unit_price = clean_price
  where template_id = target_id;
$q$, $q$  -- Заказы обновляет триггер service_templates_sync_orders.
$q$);

-- Деньги: право вместо жёсткой привязки к роли.
select pg_temp.patch('get_order_profit', $q$public.has_role('director')$q$, $q$public.has_permission('finance:read')$q$);
select pg_temp.patch('get_director_dashboard', $q$public.has_role('director')$q$, $q$public.has_permission('finance:read')$q$);

-- Цены и клиент в ответах функций.
select pg_temp.patch('get_order_service_lines', $q$'unit_price', l.unit_price,$q$,
  $q$'unit_price', case when public.can_see_order_prices() then l.unit_price else 0 end,$q$);
select pg_temp.patch('get_order_inventory_usage', $q$        l.unit_price,
$q$, $q$        case when public.can_see_order_prices() then l.unit_price else 0 end as unit_price,
$q$);
select pg_temp.patch('get_order_inventory_usage', $q$            'supplier', b.supplier,$q$,
  $q$            'supplier', case when public.can_read_inventory() then b.supplier else '' end,$q$);
select pg_temp.patch('list_device_compatible_parts', $q$    i.purchase_price,
    i.repair_price,$q$, $q$    case when public.can_read_inventory() then i.purchase_price else 0 end as purchase_price,
    i.repair_price,$q$);
select pg_temp.patch('device_repairs_json', $q$'customer_id', o.customer_id,
          'customer_name', c.name,$q$,
  $q$'customer_id', case when public.can_see_customers() then o.customer_id end,
          'customer_name', public.visible_customer(c.name),$q$);
select pg_temp.patch('list_tasks', $q$coalesce(cu.name, '') as customer_name$q$, $q$public.visible_customer(cu.name) as customer_name$q$);
select pg_temp.patch('task_json', $q$'customer_name', coalesce(cu.name, '')$q$, $q$'customer_name', public.visible_customer(cu.name)$q$);
select pg_temp.patch('task_orders_json', $q$'customer_name', coalesce(cu.name, '')$q$, $q$'customer_name', public.visible_customer(cu.name)$q$);
select pg_temp.patch('get_operational_dashboard', $q$c.name as customer_name,$q$, $q$public.visible_customer(c.name) as customer_name,$q$);
select pg_temp.patch('get_operational_dashboard', $q$      where not coalesce(meta.is_terminal, false)$q$,
  $q$      where not coalesce(meta.is_terminal, false)
        and (o.responsible_id = auth.uid() or (select public.order_scope_all()))$q$);

-- Задачи: видит все — тот, кому дано; менять чужие по-прежнему отдельное право.
select pg_temp.patch('can_view_task', $q$public.has_tasks_manage_others()$q$,
  $q$public.has_permission('tasks:read_all') or public.has_permission('tasks:manage_others')$q$);
select pg_temp.patch('list_tasks', $q$manage_others boolean := public.has_tasks_manage_others();$q$,
  $q$manage_others boolean := public.has_tasks_manage_others() or public.has_permission('tasks:read_all');$q$);
select pg_temp.patch('list_task_subtasks', $q$    and public.has_permission('tasks:read')$q$,
  $q$    and public.has_permission('tasks:read')
    and exists (
      select 1 from public.tasks t
      where t.id = s.task_id and public.can_view_task(t.assignee_id, t.created_by)
    )$q$);
select pg_temp.patch('create_task', $q$  insert into public.tasks ($q$, $q$  if p_order_id is not null then
    perform public.assert_order_access(p_order_id);
  end if;

  insert into public.tasks ($q$);
select pg_temp.patch('apply_task_orders', $q$  select coalesce(array_agg(s.oid), '{}'::uuid[])
    into prev_ids$q$, $q$  perform public.assert_order_access(u.oid) from unnest(next_ids) as u (oid);

  select coalesce(array_agg(s.oid), '{}'::uuid[])
    into prev_ids$q$);

-- Приборы: карточка доступна и тому, у кого этот прибор в своём заказе.
select pg_temp.patch('get_device_card',
  $q$(public.has_permission('devices:read') or public.has_permission('orders:read'))$q$,
  $q$public.can_read_device(target_device_id)$q$);
select pg_temp.patch('search_device_serial',
  $q$public.has_permission('devices:read') or public.has_permission('orders:read') or$q$,
  $q$public.has_permission('devices:read') or$q$);

-- Поиск клиентов и склада: без права на раздел — нельзя, «видит заказы» больше не хватает.
select pg_temp.patch('search_customers', $q$    or public.has_permission('orders:read')
$q$, '');
select pg_temp.patch(fn, $q$    or public.has_permission('orders:read')
$q$, '') from unnest(array['search_inventory_items', 'export_inventory_stock_items']) as fn;
select pg_temp.patch(fn, $q$    or public.has_permission('orders:update')
$q$, '') from unnest(array['search_inventory_items', 'export_inventory_stock_items', 'find_inventory_items_by_barcode']) as fn;

-- Инвентаризация: посмотреть может и тот, кто видит склад; вести — по-прежнему отдельное право.
select pg_temp.patch(fn, $q$  perform public.assert_inventory_count_permission();$q$,
  $q$  if not public.has_permission('inventory:read') then
    perform public.assert_inventory_count_permission();
  end if;$q$)
from unnest(array[
  'list_inventory_counts', 'get_inventory_count', 'list_inventory_count_lines', 'get_inventory_count_statement'
]) as fn;

-- Менеджер приглашает всех, кроме руководителя и гостя: гость видит деньги.
select pg_temp.patch('can_assign_role', $q$target_code not in ('director', 'chief_engineer')$q$,
  $q$target_code not in ('director', 'guest')$q$);

-- Итог заказа: без права на суммы — пусто.
create or replace function public.order_total_amount(target_order_id uuid)
returns numeric language sql stable security definer set search_path = public
as $$
  select case when public.can_see_order_prices() then (
    coalesce((select sum(l.quantity * l.unit_price) from public.order_part_lines l where l.order_id = target_order_id), 0)
    + coalesce((select sum(l.quantity * l.unit_price) from public.order_service_lines l where l.order_id = target_order_id), 0)
  )::numeric(14, 2) end;
$$;

-- История: без права на суммы убираем цены, без права на клиентов — смену клиента.
create or replace function public.visible_journal_payload(event_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  result jsonb := coalesce(event_payload, '{}'::jsonb);
begin
  if not public.can_see_order_prices() then
    result := result - array['unit_price', 'from_unit_price', 'to_unit_price', 'old_total', 'new_total'];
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
select pg_temp.patch('get_order_journal', $q$    src.payload,
    src.created_at
  from ($q$, $q$    public.visible_journal_payload(src.payload),
    src.created_at
  from ($q$);
select pg_temp.patch('get_order_journal', $q$  ) as src
  order by$q$, $q$  ) as src
  where (src.event_type <> 'total_changed' or public.can_see_order_prices())
    and (src.event_type <> 'customer_changed' or public.can_see_customers())
  order by$q$);

-- Документы: для тех, кто не видит клиента, поля клиента в документе пустые.
create or replace function public.visible_document_context(context jsonb)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  masked jsonb;
begin
  if context is null or jsonb_typeof(context -> 'values') <> 'object' then
    return context;
  end if;
  if public.can_see_customers() and public.can_see_order_prices() then
    return context;
  end if;
  select coalesce(jsonb_object_agg(v.key, case
      when not public.can_see_customers() and (v.key like 'customer.%' or v.key like 'customers.%' or v.key = 'sale.customerName') then '""'::jsonb
      when not public.can_see_order_prices() and v.key in ('order.total', 'part.price', 'line.price', 'line.amount', 'sale.total') then '""'::jsonb
      else v.value
    end), '{}'::jsonb)
    into masked
  from jsonb_each(context -> 'values') as v;
  context := jsonb_set(context, '{values}', masked);
  if not public.can_see_order_prices() then
    context := jsonb_set(context, '{parts}', coalesce((
      select jsonb_agg(p - 'part.price') from jsonb_array_elements(context -> 'parts') as p
    ), '[]'::jsonb));
  end if;
  return context;
end;
$$;
select pg_temp.patch('get_document', $q$'context', d.context,$q$, $q$'context', public.visible_document_context(d.context),$q$);
select pg_temp.patch('get_document_context', $q$return public.build_document_context(p_source_type, p_source_id, '', '');$q$,
  $q$if p_source_type = 'order' then
    perform public.assert_order_access(p_source_id);
  end if;
  return public.visible_document_context(public.build_document_context(p_source_type, p_source_id, '', ''));$q$);

-- -----------------------------------------------------------------------------
-- 6. Представление списка заказов: клиент, сумма и охват — по правам смотрящего.
-- -----------------------------------------------------------------------------
create or replace view public.order_list_items with (security_invoker = true) as
SELECT o.id,
    o.number,
    o.number_seq,
    o.customer_id,
    CASE WHEN (SELECT public.can_see_customers()) THEN COALESCE(c.name, ''::text) ELSE ''::text END AS customer_name,
    o.device_id,
    o.serial_number,
    d.group_id AS device_group_id,
    d.brand_id AS device_brand_id,
    d.model_id AS device_model_id,
    COALESCE(NULLIF(btrim(o.device_brand), ''::text), brand.name, ''::text) AS device_brand,
    COALESCE(NULLIF(btrim(o.device_model), ''::text), model.name, ''::text) AS device_model,
    COALESCE(NULLIF(btrim(o.device_label), ''::text), device_display_name(grp.name, brand.name, model.name), ''::text) AS device_label,
    o.status_id,
    st.code AS status_code,
    st.name AS status_name,
    COALESCE(meta.is_terminal, false) AS is_terminal,
    o.responsible_id,
    COALESCE(NULLIF(p.full_name, ''::text), p.email, ''::text) AS responsible_name,
    o.deadline,
        CASE
            WHEN COALESCE(meta.is_terminal, false) THEN 'closed'::text
            WHEN o.deadline IS NULL THEN 'none'::text
            WHEN o.deadline < CURRENT_DATE THEN 'overdue'::text
            WHEN o.deadline <= (CURRENT_DATE + COALESCE(( SELECT (app_settings.value ->> 'approaching_days'::text)::integer AS int4
               FROM app_settings
              WHERE app_settings.key = 'deadline'::text), 2)) THEN 'approaching'::text
            ELSE 'normal'::text
        END AS deadline_state,
    o.claimed_malfunction,
    o.created_at,
    o.updated_at,
    order_total_amount(o.id)::numeric(14,2) AS total_amount
   FROM orders o
     LEFT JOIN customers c ON c.id = o.customer_id
     LEFT JOIN devices d ON d.id = o.device_id
     JOIN reference_items st ON st.id = o.status_id
     LEFT JOIN order_status_meta meta ON meta.status_id = o.status_id
     LEFT JOIN profiles p ON p.id = o.responsible_id
     LEFT JOIN reference_items grp ON grp.id = d.group_id
     LEFT JOIN reference_items brand ON brand.id = d.brand_id
     LEFT JOIN reference_items model ON model.id = d.model_id
  WHERE (SELECT public.order_scope_all()) OR o.responsible_id = (SELECT auth.uid());

-- -----------------------------------------------------------------------------
-- 7. Политики чтения таблиц
-- -----------------------------------------------------------------------------
alter policy orders_select on public.orders using (
  (select public.has_permission('orders:read'))
  and ((select public.order_scope_all()) or responsible_id = (select auth.uid()))
);
alter policy order_attachments_select on public.order_attachments using (
  (select public.has_permission('orders:read')) and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy order_assembly_attachments_select on public.order_assembly_attachments using (
  (select public.has_permission('orders:read')) and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy order_assembly_parts_select on public.order_assembly_parts using (
  (select public.has_permission('orders:read')) and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy order_assembly_journal_select on public.order_assembly_journal_events using (
  (select public.has_permission('orders:read')) and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy order_status_events_select on public.order_status_events using (
  (select public.has_permission('orders:read')) and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy order_diagnostics_select on public.order_diagnostics using (
  ((select public.has_permission('diagnostics:read')) or (select public.has_permission('orders:read')))
  and ((select public.order_scope_all()) or public.can_read_order(order_id)));
alter policy journal_comment_deletions_select on public.journal_comment_deletions using (
  ((select public.has_permission('orders:read')) or (journal = 'order' and (select public.has_permission('diagnostics:read'))))
  and ((select public.order_scope_all()) or public.can_read_order(order_id)));
-- Здесь лежат цены и имена клиентов; экраны берут историю и состав через функции.
alter policy order_journal_events_select on public.order_journal_events using (
  (select public.has_permission('orders:read')) and (select public.order_scope_all())
  and (select public.can_see_order_prices()) and (select public.can_see_customers()));
alter policy order_part_lines_select on public.order_part_lines using (
  ((select public.has_permission('orders:read')) and (select public.order_scope_all()) and (select public.can_see_order_prices()))
  or (select public.can_read_inventory()));

alter policy customers_select on public.customers using ((select public.has_permission('customers:read')));
alter policy devices_select on public.devices using (
  (select public.has_permission('devices:read')) or public.can_read_device(id));
alter policy device_warranties_select on public.device_warranties using (
  (select public.has_permission('devices:read')) or public.can_read_device(device_id));

-- Закупочные цены: таблицы склада видит тот, у кого есть «Склад» или «Продажи».
alter policy inventory_items_select on public.inventory_items using (
  (select public.can_read_inventory()) or (select public.has_permission('sales:read')));
alter policy inventory_batches_select on public.inventory_batches using ((select public.can_read_inventory()));
alter policy inventory_movements_select on public.inventory_movements using ((select public.can_read_inventory()));

alter policy tasks_select on public.tasks using (
  (select public.has_permission('tasks:read')) and public.can_view_task(assignee_id, created_by));
alter policy task_subtasks_select on public.task_subtasks using (
  (select public.has_permission('tasks:read'))
  and exists (select 1 from public.tasks t where t.id = task_id));

alter policy documents_select on public.documents using (
  (select public.can_see_customers())
  and (
    (select public.has_permission('documents:read')) or (select public.has_permission('documents:create'))
    or (select public.has_permission('documents:print')) or (select public.has_permission('documents:edit_templates'))
  ));

alter policy dynamic_field_values_select_entity_read on public.dynamic_field_values using (
  (select public.is_active_user())
  and ((select public.has_permission('settings:read')) or public.has_permission(public.dynamic_field_entity_read_permission(entity_code)))
  and (entity_code not in ('orders', 'order_work', 'diagnostics') or (select public.order_scope_all()) or public.can_read_order(record_id)));

-- Хранилище файлов
alter policy order_attachments_insert on storage.objects with check (
  bucket_id = 'order-attachments' and public.has_permission('orders:comment')
  and coalesce(array_length(storage.foldername(name), 1), 0) = 1
  and public.can_read_order_folder((storage.foldername(name))[1]));
alter policy order_attachments_delete on storage.objects using (
  bucket_id = 'order-attachments'
  and (public.has_permission('orders:delete') or (owner_id = auth.uid()::text and public.has_permission('orders:comment'))));
alter policy order_assembly_attachments_storage_insert on storage.objects with check (
  bucket_id = 'order-assembly-attachments' and public.has_permission('orders:comment')
  and coalesce(array_length(storage.foldername(name), 1), 0) = 1
  and public.can_read_order_folder((storage.foldername(name))[1]));
alter policy order_assembly_attachments_storage_delete on storage.objects using (
  bucket_id = 'order-assembly-attachments'
  and (public.has_permission('orders:delete') or (owner_id = auth.uid()::text and public.has_permission('orders:comment'))));
alter policy order_assembly_attachments_storage_select on storage.objects using (
  bucket_id = 'order-assembly-attachments' and public.has_permission('orders:read')
  and public.can_read_order_folder((storage.foldername(name))[1]));
alter policy customer_media_select on storage.objects using (
  bucket_id = 'customer-media' and public.has_permission('customers:read'));
alter policy reference_item_photos_insert on storage.objects with check (
  bucket_id = 'reference-item-photos' and public.has_permission('devices:edit_models'));
alter policy reference_item_photos_delete on storage.objects using (
  bucket_id = 'reference-item-photos' and public.has_permission('devices:edit_models'));

-- -----------------------------------------------------------------------------
-- 8. Роли и их права. Роли находим по названию, как их видит владелец.
-- -----------------------------------------------------------------------------
update public.roles
set code = 'external_engineer',
    name = 'Внешний инженер',
    description = 'Видит только заказы, где он ответственный. Без клиента и сумм.'
where lower(btrim(name)) = 'гость' and code <> 'guest'
  and not exists (select 1 from public.roles where code = 'external_engineer');

insert into public.roles (code, name, description, is_system)
values
  ('external_engineer', 'Внешний инженер', 'Видит только заказы, где он ответственный. Без клиента и сумм.', false),
  ('guest', 'Гость', 'Видит все разделы и деньги, ничего не меняет. Выдаёт только руководитель.', false)
on conflict (code) do nothing;

do $do$
declare
  spec record;
  target_role uuid;
  missing text;
begin
  for spec in
    select * from (values
      ('Менеджер', array[
        'customers:create', 'customers:read', 'customers:update', 'dashboard:read',
        'devices:create', 'devices:read', 'devices:update', 'devices:edit_models',
        'diagnostics:read', 'diagnostics:update', 'documents:create', 'documents:print', 'documents:read',
        'inventory:read', 'inventory:receive', 'inventory:update', 'notifications:read',
        'orders:assign', 'orders:change_status', 'orders:comment', 'orders:create', 'orders:edit_closed',
        'orders:edit_prices', 'orders:edit_work', 'orders:read', 'orders:read_all', 'orders:read_prices', 'orders:update',
        'sales:create', 'sales:read', 'sales:update',
        'tasks:create', 'tasks:manage_others', 'tasks:read', 'tasks:read_all', 'tasks:update',
        'users:invite', 'users:read'
      ]),
      ('Кладовщик', array[
        'customers:create', 'customers:read', 'customers:update', 'dashboard:read',
        'devices:create', 'devices:read', 'devices:update', 'devices:edit_models',
        'diagnostics:read', 'diagnostics:update',
        'documents:create', 'documents:edit_templates', 'documents:print', 'documents:read',
        'inventory:inventory_count', 'inventory:read', 'inventory:receive', 'inventory:update', 'inventory:write_off',
        'notifications:read',
        'orders:change_status', 'orders:comment', 'orders:create', 'orders:edit_work',
        'orders:read', 'orders:read_all', 'orders:read_prices', 'orders:update',
        'sales:create', 'sales:read', 'sales:update', 'settings:read',
        'tasks:create', 'tasks:read', 'tasks:update', 'users:read'
      ]),
      ('Главный инженер', array[
        'customers:read', 'dashboard:read',
        'devices:create', 'devices:read', 'devices:update', 'devices:edit_models',
        'diagnostics:read', 'diagnostics:update', 'documents:create', 'documents:print', 'documents:read',
        'inventory:read', 'inventory:write_off', 'notifications:read',
        'orders:assign', 'orders:change_status', 'orders:comment', 'orders:create', 'orders:edit_prices',
        'orders:edit_work', 'orders:read', 'orders:read_all', 'orders:read_prices', 'orders:update',
        'tasks:create', 'tasks:delete', 'tasks:manage_others', 'tasks:read', 'tasks:read_all', 'tasks:update',
        'users:read'
      ]),
      ('Инженер-диагност', array[
        'dashboard:read', 'devices:read', 'diagnostics:read', 'diagnostics:update', 'documents:read',
        'notifications:read', 'orders:change_status', 'orders:comment', 'orders:read', 'orders:read_all',
        'orders:read_prices', 'orders:update', 'tasks:create', 'tasks:read', 'tasks:update'
      ]),
      ('Инженер', array[
        'dashboard:read', 'devices:read', 'diagnostics:read', 'diagnostics:update', 'documents:read',
        'notifications:read', 'orders:comment', 'orders:read', 'orders:read_all', 'orders:read_prices',
        'tasks:create', 'tasks:read', 'tasks:update'
      ]),
      ('Внешний инженер', array[
        'dashboard:read', 'diagnostics:read', 'diagnostics:update', 'notifications:read',
        'orders:comment', 'orders:read', 'tasks:create', 'tasks:read', 'tasks:update'
      ]),
      ('Гость', array[
        'audit:read', 'customers:read', 'dashboard:read', 'devices:read', 'diagnostics:read', 'documents:read',
        'finance:read', 'inventory:read', 'notifications:read', 'orders:read', 'orders:read_all', 'orders:read_prices',
        'roles:read', 'sales:read', 'settings:read', 'tasks:read', 'tasks:read_all', 'users:read'
      ])
    ) as v (role_name, codes)
  loop
    select id into target_role from public.roles where lower(btrim(name)) = lower(spec.role_name);
    if target_role is null then
      raise notice 'Роль «%» не найдена, её права не менялись.', spec.role_name;
      continue;
    end if;

    select string_agg(c, ', ') into missing
    from unnest(spec.codes) as c
    where not exists (select 1 from public.permissions p where p.code = c);
    if missing is not null then
      raise exception 'Нет таких прав: %', missing;
    end if;

    delete from public.role_permissions where role_id = target_role;
    insert into public.role_permissions (role_id, permission_id)
    select target_role, p.id from public.permissions p where p.code = any (spec.codes);
  end loop;

  -- Руководитель может всё.
  insert into public.role_permissions (role_id, permission_id)
  select r.id, p.id from public.roles r cross join public.permissions p
  where r.code = 'director'
  on conflict do nothing;
end;
$do$;

-- -----------------------------------------------------------------------------
-- 9. Кому можно вызывать новые функции
-- -----------------------------------------------------------------------------
do $do$
declare
  f text;
begin
  foreach f in array array[
    'is_service_call()', 'order_scope_all()', 'can_see_customers()', 'can_see_order_prices()', 'visible_customer(text)',
    'can_read_order(uuid)', 'can_read_order_folder(text)', 'can_read_device(uuid)', 'assert_order_access(uuid)',
    'order_is_closed(uuid)', 'visible_journal_payload(jsonb)', 'visible_document_context(jsonb)',
    'guard_order_update()', 'guard_order_insert()', 'guard_order_lines()', 'guard_order_assembly_parts()',
    'sync_item_to_open_orders()', 'sync_service_to_open_orders()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  -- Политики чтения вызывают их от имени сотрудника.
  grant execute on function public.can_read_inventory() to authenticated, service_role;
  grant execute on function public.can_view_task(uuid, uuid) to authenticated, service_role;
  grant execute on function public.has_permission(text) to authenticated, service_role;
end;
$do$;

-- -----------------------------------------------------------------------------
-- 10. Служебные функции. Их вызывают другие функции и сервер, экранам они не нужны.
-- Раньше любой вошедший сотрудник мог вызвать их напрямую, например изменить остаток.
-- -----------------------------------------------------------------------------
do $do$
declare
  f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = any (array[
        'apply_inventory_quantity_delta', 'apply_order_device_snapshot', 'build_document_context', 'claim_notification_deliveries',
        'collect_event_recipients', 'confirm_telegram_link', 'consume_inventory_fifo', 'device_payload',
        'device_repairs_json', 'device_warranty_json', 'document_dynamic_field_values', 'emit_domain_event',
        'ensure_order_status', 'fanout_notification', 'lock_inventory_count', 'lock_sale',
        'mark_inventory_count_in_progress', 'next_order_number', 'next_sale_invoice_number', 'notification_channel_settings',
        'order_diagnostics_conclusion', 'process_domain_event', 'process_pending_domain_events', 'record_notification_delivery',
        'refresh_sale_total', 'replace_dynamic_field_options', 'return_inventory_from_order', 'settle_inventory_shortage',
        'sync_order_status_transitions', 'task_json', 'write_task_context_journal', 'write_task_order_journal'
      ])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.signature);
    execute format('grant execute on function %s to service_role', f.signature);
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
commit;
