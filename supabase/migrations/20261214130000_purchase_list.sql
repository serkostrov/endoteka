-- =============================================================================
-- Список на закупку (14.12.2026).
--
-- Только ДОБАВЛЯЕТ новое: одну таблицу и четыре функции.
-- Таблица inventory_items и старые функции не меняются.
--
-- Строка в таблице = позиция стоит в списке на закупку
-- (галочка «Список на закупку» в карточке позиции).
-- Галочку сняли = строку удалили.
-- =============================================================================

create table if not exists public.inventory_purchase_requests (
  item_id uuid primary key references public.inventory_items(id) on delete cascade,
  quantity numeric not null default 1 check (quantity > 0),
  comment text not null default '',
  status text not null default 'to_buy' check (status in ('to_buy', 'ordered')),
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now(),
  ordered_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Прямого доступа нет: читаем и пишем только через функции ниже.
alter table public.inventory_purchase_requests enable row level security;
revoke all on table public.inventory_purchase_requests from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Одна позиция: стоит ли в списке и с какими данными (для карточки позиции).
-- -----------------------------------------------------------------------------
create or replace function public.get_item_purchase_request(target_item_id uuid)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result json;
begin
  if not public.can_read_inventory() then
    raise exception 'Недостаточно прав для просмотра склада.';
  end if;

  select json_build_object(
    'item_id', r.item_id,
    'quantity', r.quantity,
    'comment', r.comment,
    'status', r.status,
    'added_by', r.added_by,
    'added_by_name', coalesce(nullif(p.full_name, ''), p.email, ''),
    'added_at', r.added_at,
    'ordered_at', r.ordered_at
  )
  into result
  from public.inventory_purchase_requests r
  left join public.profiles p on p.id = r.added_by
  where r.item_id = target_item_id;

  return result;
end;
$$;

-- -----------------------------------------------------------------------------
-- Поставить / снять галочку, поменять количество и комментарий.
-- -----------------------------------------------------------------------------
create or replace function public.set_item_purchase_request(
  target_item_id uuid,
  in_list boolean,
  request_quantity numeric default 1,
  request_comment text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  safe_qty numeric := coalesce(request_quantity, 1);
begin
  if not public.has_permission('inventory:update') then
    raise exception 'Недостаточно прав для изменения позиции.';
  end if;

  if not exists (select 1 from public.inventory_items where id = target_item_id) then
    raise exception 'Позиция не найдена.';
  end if;

  if not coalesce(in_list, false) then
    delete from public.inventory_purchase_requests where item_id = target_item_id;
    return;
  end if;

  if safe_qty <= 0 then
    raise exception 'Количество для закупки должно быть больше нуля.';
  end if;

  insert into public.inventory_purchase_requests (item_id, quantity, comment, added_by)
  values (target_item_id, safe_qty, btrim(coalesce(request_comment, '')), auth.uid())
  on conflict (item_id) do update
    set quantity = excluded.quantity,
        comment = excluded.comment,
        updated_at = now();
end;
$$;

-- -----------------------------------------------------------------------------
-- Статус строки: «Купить» (to_buy) или «Заказано» (ordered).
-- -----------------------------------------------------------------------------
create or replace function public.set_purchase_request_status(
  target_item_id uuid,
  new_status text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_permission('inventory:update') then
    raise exception 'Недостаточно прав для изменения списка закупки.';
  end if;

  if new_status not in ('to_buy', 'ordered') then
    raise exception 'Неизвестный статус закупки.';
  end if;

  update public.inventory_purchase_requests
  set status = new_status,
      ordered_at = case when new_status = 'ordered' then now() else null end,
      updated_at = now()
  where item_id = target_item_id;

  if not found then
    raise exception 'Позиции нет в списке на закупку.';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Весь список для вкладки «Список на закупку».
-- -----------------------------------------------------------------------------
create or replace function public.list_purchase_requests()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  result json;
begin
  if not public.can_read_inventory() then
    raise exception 'Недостаточно прав для просмотра склада.';
  end if;

  select coalesce(json_agg(row_data order by sort_status, sort_name), '[]'::json)
  into result
  from (
    select
      case r.status when 'to_buy' then 0 else 1 end as sort_status,
      i.name as sort_name,
      json_build_object(
        'item_id', i.id,
        'name', i.name,
        'code', i.code,
        'article', i.article,
        'barcode', i.barcode,
        'unit_name', coalesce(u.name, ''),
        'stock_quantity', coalesce((
          select sum(b.remaining_quantity)
          from public.inventory_batches b
          where b.item_id = i.id
        ), 0),
        'cover_file_path', (
          select ph.file_path
          from public.inventory_item_photos ph
          where ph.item_id = i.id
          order by ph.sort_order, ph.created_at
          limit 1
        ),
        'quantity', r.quantity,
        'comment', r.comment,
        'status', r.status,
        'added_by', r.added_by,
        'added_by_name', coalesce(nullif(p.full_name, ''), p.email, ''),
        'added_by_avatar', p.avatar_path,
        'added_at', r.added_at,
        'ordered_at', r.ordered_at
      ) as row_data
    from public.inventory_purchase_requests r
    join public.inventory_items i on i.id = r.item_id
    left join public.reference_items u on u.id = i.unit_id
    left join public.profiles p on p.id = r.added_by
  ) rows;

  return result;
end;
$$;

revoke all on function public.get_item_purchase_request(uuid) from public, anon;
revoke all on function public.set_item_purchase_request(uuid, boolean, numeric, text) from public, anon;
revoke all on function public.set_purchase_request_status(uuid, text) from public, anon;
revoke all on function public.list_purchase_requests() from public, anon;

grant execute on function public.get_item_purchase_request(uuid) to authenticated;
grant execute on function public.set_item_purchase_request(uuid, boolean, numeric, text) to authenticated;
grant execute on function public.set_purchase_request_status(uuid, text) to authenticated;
grant execute on function public.list_purchase_requests() to authenticated;
