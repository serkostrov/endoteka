-- =============================================================================
-- Минимальный и рекомендованный ремонт в заказе (17.12.2026).
--
-- Минимальный ремонт — обычные позиции заказа, они не меняются.
-- Рекомендованный — дополнительные позиции в отдельной таблице order_recommended_lines.
-- Пока клиент не согласовал рекомендованный ремонт, эти позиции не входят в сумму заказа,
-- прибыль и печатные документы, а запчасти со склада не списываются.
-- После согласования позиции входят в сумму, а запчасти списывает кладовщик (кнопка «Списать»).
-- Сняли согласование — списанные запчасти возвращаются на склад.
--
-- order_repair_choice: approved — что согласовал клиент, confirmed — ответили ли на вопрос
-- при переходе из согласования в работу. Без ответа статус не меняется (проверка в базе).
-- =============================================================================

create table if not exists public.order_recommended_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  kind text not null check (kind in ('part', 'service')),
  item_id uuid references public.inventory_items (id) on delete restrict,
  template_id uuid references public.service_templates (id) on delete set null,
  name text not null check (btrim(name) <> ''),
  description text not null default '',
  quantity numeric not null check (quantity > 0),
  unit_price numeric not null default 0 check (unit_price >= 0),
  written_off boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_recommended_lines_written_off_check check (not written_off or item_id is not null)
);

create index if not exists order_recommended_lines_order_idx
  on public.order_recommended_lines (order_id, created_at);
create index if not exists order_recommended_lines_item_idx
  on public.order_recommended_lines (item_id);

create table if not exists public.order_repair_choice (
  order_id uuid primary key references public.orders (id) on delete cascade,
  approved boolean not null default false,
  confirmed boolean not null default false,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz not null default now()
);

alter table public.order_recommended_lines enable row level security;
alter table public.order_repair_choice enable row level security;
-- Прямого доступа нет: чтение и запись только через функции ниже.
revoke all on public.order_recommended_lines from anon, authenticated;
revoke all on public.order_repair_choice from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Служебные функции (экранам не нужны)
-- -----------------------------------------------------------------------------
create or replace function public.order_recommended_approved(p_order_id uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select coalesce((select c.approved from public.order_repair_choice c where c.order_id = p_order_id), false);
$$;

create or replace function public.order_lines_sum(p_order_id uuid, p_with_recommended boolean)
returns numeric language sql stable security definer set search_path = public
as $$
  select (
    coalesce((select sum(l.quantity * l.unit_price) from public.order_part_lines l where l.order_id = p_order_id), 0)
    + coalesce((select sum(l.quantity * l.unit_price) from public.order_service_lines l where l.order_id = p_order_id), 0)
    + case when p_with_recommended then
        coalesce((select sum(l.quantity * l.unit_price) from public.order_recommended_lines l where l.order_id = p_order_id), 0)
      else 0 end
  )::numeric(14, 2);
$$;

create or replace function public.log_recommended_event(
  p_order_id uuid, p_type text, p_summary text, p_old_total numeric default null, p_payload jsonb default '{}'::jsonb
)
returns void language plpgsql security definer set search_path = public
as $$
declare
  new_total numeric := public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id));
begin
  insert into public.order_journal_events (order_id, event_type, actor_id, summary, payload)
  values (p_order_id, p_type, auth.uid(), p_summary, p_payload);

  if p_old_total is not null and p_old_total <> new_total then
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

create or replace function public.assert_recommended_edit(p_order_id uuid)
returns void language plpgsql stable security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.orders where id = p_order_id) then
    raise exception 'Заказ не найден.';
  end if;
  perform public.assert_order_access(p_order_id);
  if not public.has_permission('orders:edit_work') then
    raise exception 'Недостаточно прав, чтобы менять работы и детали.';
  end if;
  if public.order_is_closed(p_order_id) and not public.has_permission('orders:edit_closed') then
    raise exception 'Заказ закрыт. Изменить его может менеджер или руководитель.';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Чтение
-- -----------------------------------------------------------------------------
create or replace function public.get_order_recommended(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  see_prices boolean := public.can_see_order_prices();
begin
  perform public.assert_order_access(p_order_id);
  if not public.has_permission('orders:read') then
    raise exception 'Недостаточно прав для состава заказа.';
  end if;

  return jsonb_build_object(
    'approved', public.order_recommended_approved(p_order_id),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id,
        'kind', l.kind,
        'item_id', l.item_id,
        'template_id', l.template_id,
        'name', l.name,
        'code', concat_ws(' ', nullif(i.code, ''), nullif(i.article, '')),
        'description', l.description,
        'quantity', l.quantity,
        'unit_price', case when see_prices then l.unit_price else 0 end,
        'unit_name', coalesce(u.name, 'шт'),
        'written_off', l.written_off,
        'stock_quantity', case when l.item_id is null then null else coalesce((
          select sum(b.remaining_quantity) from public.inventory_batches b where b.item_id = l.item_id), 0) end,
        'actor_name', coalesce(p.full_name, '')
      ) order by l.created_at, l.id)
      from public.order_recommended_lines l
      left join public.inventory_items i on i.id = l.item_id
      left join public.reference_items u on u.id = i.unit_id
      left join public.profiles p on p.id = l.created_by
      where l.order_id = p_order_id
    ), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Позиции
-- -----------------------------------------------------------------------------
create or replace function public.add_order_recommended_line(p_order_id uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public
as $$
declare
  v_item uuid := nullif(p_data ->> 'item_id', '')::uuid;
  v_template uuid := nullif(p_data ->> 'template_id', '')::uuid;
  v_kind text := case when p_data ->> 'kind' = 'service' then 'service' else 'part' end;
  v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_description text := btrim(coalesce(p_data ->> 'description', ''));
  v_qty numeric := coalesce((p_data ->> 'quantity')::numeric, 1);
  v_price numeric := (p_data ->> 'unit_price')::numeric;
  catalog_price numeric;
  old_total numeric;
  new_id uuid;
begin
  perform public.assert_recommended_edit(p_order_id);
  if v_qty <= 0 then
    raise exception 'Количество должно быть больше нуля.';
  end if;

  if v_item is not null then
    v_kind := 'part';
    select i.name, i.repair_price into v_name, catalog_price from public.inventory_items i where i.id = v_item;
    if not found then raise exception 'Позиция не найдена.'; end if;
  elsif v_template is not null then
    v_kind := 'service';
    select t.name, t.unit_price, t.description into v_name, catalog_price, v_description
    from public.service_templates t where t.id = v_template and t.is_active;
    if not found then raise exception 'Услуга не найдена.'; end if;
  elsif v_name = '' then
    raise exception 'Укажите наименование.';
  end if;

  if public.has_permission('orders:edit_prices') then
    v_price := coalesce(v_price, catalog_price, 0);
  elsif catalog_price is not null then
    v_price := catalog_price; -- без права на цены — только цена справочника
  elsif coalesce(v_price, 0) <> 0 then
    raise exception 'Строку со своей ценой может добавить менеджер, главный инженер или руководитель. Выберите позицию из справочника.';
  else
    v_price := 0;
  end if;
  if v_price < 0 then
    raise exception 'Цена не может быть отрицательной.';
  end if;

  old_total := public.order_lines_sum(p_order_id, public.order_recommended_approved(p_order_id));
  insert into public.order_recommended_lines (
    order_id, kind, item_id, template_id, name, description, quantity, unit_price, created_by
  ) values (
    p_order_id, v_kind, v_item, v_template, v_name, coalesce(v_description, ''), v_qty, v_price, auth.uid()
  ) returning id into new_id;

  perform public.log_recommended_event(p_order_id, 'recommended_updated',
    'В рекомендованный ремонт добавлено: ' || v_name || ' × ' || public.format_quantity_label(v_qty), old_total);
  return new_id;
end;
$$;

create or replace function public.update_order_recommended_line(p_line_id uuid, p_quantity numeric, p_unit_price numeric)
returns void language plpgsql security definer set search_path = public
as $$
declare
  l public.order_recommended_lines%rowtype;
  old_total numeric;
  delta numeric;
begin
  select * into l from public.order_recommended_lines where id = p_line_id for update;
  if l.id is null then raise exception 'Позиция не найдена.'; end if;
  perform public.assert_recommended_edit(l.order_id);
  if p_quantity is null or p_quantity <= 0 then raise exception 'Количество должно быть больше нуля.'; end if;
  if p_unit_price is null or p_unit_price < 0 then raise exception 'Цена не может быть отрицательной.'; end if;
  if p_unit_price <> l.unit_price and not public.has_permission('orders:edit_prices') then
    raise exception 'Недостаточно прав, чтобы менять цены в заказе.';
  end if;
  if p_quantity = l.quantity and p_unit_price = l.unit_price then return; end if;

  delta := p_quantity - l.quantity;
  if l.written_off and delta <> 0 then
    if not public.has_permission('inventory:write_off') then
      raise exception 'Запчасть уже списана со склада. Количество меняет кладовщик.';
    end if;
    if delta > 0 then
      perform public.consume_inventory_fifo(l.item_id, delta, 'repair_consumption', 'order', l.order_id, false);
    else
      perform public.return_inventory_from_order(l.order_id, l.item_id, -delta);
    end if;
  end if;

  old_total := public.order_lines_sum(l.order_id, public.order_recommended_approved(l.order_id));
  update public.order_recommended_lines
    set quantity = p_quantity, unit_price = p_unit_price, updated_at = now()
    where id = l.id;
  perform public.log_recommended_event(l.order_id, 'recommended_updated',
    'В рекомендованном ремонте изменено: ' || l.name || ' × ' || public.format_quantity_label(p_quantity), old_total);
end;
$$;

create or replace function public.remove_order_recommended_line(p_line_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  l public.order_recommended_lines%rowtype;
  old_total numeric;
begin
  select * into l from public.order_recommended_lines where id = p_line_id for update;
  if l.id is null then raise exception 'Позиция не найдена.'; end if;
  perform public.assert_recommended_edit(l.order_id);
  if l.written_off then
    if not public.has_permission('inventory:write_off') then
      raise exception 'Запчасть уже списана со склада. Убрать её может кладовщик.';
    end if;
    perform public.return_inventory_from_order(l.order_id, l.item_id, l.quantity);
  end if;
  old_total := public.order_lines_sum(l.order_id, public.order_recommended_approved(l.order_id));
  delete from public.order_recommended_lines where id = l.id;
  perform public.log_recommended_event(l.order_id, 'recommended_updated',
    'Из рекомендованного ремонта убрано: ' || l.name || ' × ' || public.format_quantity_label(l.quantity), old_total);
end;
$$;

-- -----------------------------------------------------------------------------
-- Что согласовал клиент
-- -----------------------------------------------------------------------------
-- p_confirmed = true — ответ в окошке при смене статуса; false — просто поставили или сняли галочку.
create or replace function public.set_order_repair_choice(p_order_id uuid, p_approved boolean, p_confirmed boolean default false)
returns void language plpgsql security definer set search_path = public
as $$
declare
  was_approved boolean;
  was_confirmed boolean;
  old_total numeric;
  l record;
  returned integer := 0;
begin
  perform 1 from public.orders where id = p_order_id for update;
  if not found then raise exception 'Заказ не найден.'; end if;
  perform public.assert_order_access(p_order_id);
  if not (public.has_permission('orders:edit_work') or public.has_permission('orders:change_status')) then
    raise exception 'Недостаточно прав, чтобы отметить согласованный ремонт.';
  end if;
  if public.order_is_closed(p_order_id) and not public.has_permission('orders:edit_closed') then
    raise exception 'Заказ закрыт. Изменить его может менеджер или руководитель.';
  end if;
  if p_approved and not exists (select 1 from public.order_recommended_lines where order_id = p_order_id) then
    raise exception 'В заказе нет позиций рекомендованного ремонта.';
  end if;

  select c.approved, c.confirmed into was_approved, was_confirmed
  from public.order_repair_choice c where c.order_id = p_order_id;
  if coalesce(was_approved, false) = p_approved
     and (not p_confirmed or coalesce(was_confirmed, false)) then
    return;
  end if;

  old_total := public.order_lines_sum(p_order_id, coalesce(was_approved, false));

  if not p_approved then
    for l in select * from public.order_recommended_lines where order_id = p_order_id and written_off loop
      perform public.return_inventory_from_order(p_order_id, l.item_id, l.quantity);
      update public.order_recommended_lines set written_off = false, updated_at = now() where id = l.id;
      returned := returned + 1;
    end loop;
  end if;

  insert into public.order_repair_choice (order_id, approved, confirmed, decided_by, decided_at)
  values (p_order_id, p_approved, p_confirmed, auth.uid(), now())
  on conflict (order_id) do update set
    approved = excluded.approved,
    confirmed = public.order_repair_choice.confirmed or excluded.confirmed,
    decided_by = excluded.decided_by,
    decided_at = excluded.decided_at;

  perform public.log_recommended_event(
    p_order_id, 'repair_choice',
    case
      when p_approved then 'Клиент согласовал рекомендованный ремонт'
      when p_confirmed then 'Клиент согласовал минимальный ремонт'
      else 'Снята отметка «Рекомендованный ремонт»'
    end || case when returned > 0 then '. Запчасти вернулись на склад' else '' end,
    old_total, jsonb_build_object('approved', p_approved));
end;
$$;

-- Списать со склада запчасть согласованного рекомендованного ремонта.
create or replace function public.write_off_order_recommended_line(p_line_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare
  l public.order_recommended_lines%rowtype;
begin
  select * into l from public.order_recommended_lines where id = p_line_id for update;
  if l.id is null then raise exception 'Позиция не найдена.'; end if;
  perform public.assert_recommended_edit(l.order_id);
  if not public.has_permission('inventory:write_off') then
    raise exception 'Недостаточно прав для списания в ремонт.';
  end if;
  if l.item_id is null then raise exception 'Этой позиции нет на складе, списывать нечего.'; end if;
  if l.written_off then return; end if;
  if not public.order_recommended_approved(l.order_id) then
    raise exception 'Клиент ещё не согласовал рекомендованный ремонт.';
  end if;
  perform public.consume_inventory_fifo(l.item_id, l.quantity, 'repair_consumption', 'order', l.order_id, false);
  update public.order_recommended_lines set written_off = true, updated_at = now() where id = l.id;
  perform public.record_audit('inventory.consumed_repair', 'order', l.order_id::text,
    jsonb_build_object('item_id', l.item_id, 'quantity', l.quantity, 'recommended', true));
end;
$$;

-- -----------------------------------------------------------------------------
-- Смена статуса: из согласования в работу — только с ответом, какой ремонт согласован
-- -----------------------------------------------------------------------------
create or replace function public.status_needs_repair_choice(p_from uuid, p_to uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  with cfg as (
    select coalesce((select s.value -> 'stages' from public.app_settings s where s.key = 'director_dashboard'), '{}'::jsonb) as st
  ),
  codes as (
    select (select i.code from public.reference_items i where i.id = p_from) as f,
           (select i.code from public.reference_items i where i.id = p_to) as t
  )
  select coalesce(
    codes.f in (select jsonb_array_elements_text(coalesce(cfg.st -> 'approval', '["requires_approval","waiting_approval"]')))
    and (
      codes.t in ('issued', 'issued_unpaid')
      or codes.t in (select jsonb_array_elements_text(coalesce(cfg.st -> 'repair', '["quality_check","repair","waiting_parts"]')))
      or codes.t in (select jsonb_array_elements_text(coalesce(cfg.st -> 'ready', '["ready"]')))
      or codes.t in (select jsonb_array_elements_text(coalesce(cfg.st -> 'awaiting_payment', '["issued_awaiting_payment"]')))
    ), false)
  from cfg, codes;
$$;

-- Какие из заказов спросят «Какой ремонт согласовал клиент?» при переходе в этот статус.
create or replace function public.orders_need_repair_choice(p_order_ids uuid[], p_status_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  see_prices boolean := public.can_see_order_prices();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'order_id', o.id,
      'number', o.number,
      'from_status', st.name,
      'minimal_count', (select count(*) from public.order_part_lines l where l.order_id = o.id)
        + (select count(*) from public.order_service_lines l where l.order_id = o.id),
      'recommended_count', (select count(*) from public.order_recommended_lines l where l.order_id = o.id),
      'minimal_total', case when see_prices then public.order_lines_sum(o.id, false) end,
      'recommended_total', case when see_prices then public.order_lines_sum(o.id, true) end
    ) order by o.number)
    from public.orders o
    join public.reference_items st on st.id = o.status_id
    where o.id = any (p_order_ids)
      and public.can_read_order(o.id)
      and public.status_needs_repair_choice(o.status_id, p_status_id)
      and exists (select 1 from public.order_recommended_lines l where l.order_id = o.id)
  ), '[]'::jsonb);
end;
$$;

create or replace function public.guard_order_repair_choice()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
     and public.status_needs_repair_choice(old.status_id, new.status_id)
     and exists (select 1 from public.order_recommended_lines l where l.order_id = new.id)
     and not coalesce((select c.confirmed from public.order_repair_choice c where c.order_id = new.id), false) then
    raise exception 'Выберите, какой ремонт согласовал клиент: минимальный или рекомендованный. Обновите страницу и смените статус ещё раз.';
  end if;
  -- Ответ действует на один переход: вернули на согласование — спросим снова.
  update public.order_repair_choice set confirmed = false where order_id = new.id and confirmed;
  return new;
end;
$$;

drop trigger if exists orders_guard_repair_choice on public.orders;
create trigger orders_guard_repair_choice
  before update of status_id on public.orders
  for each row when (old.status_id is distinct from new.status_id)
  execute function public.guard_order_repair_choice();

-- -----------------------------------------------------------------------------
-- Сумма заказа, прибыль и печать: согласованный рекомендованный ремонт входит
-- -----------------------------------------------------------------------------
create or replace function public.order_total_amount(target_order_id uuid)
returns numeric language sql stable security definer set search_path = public
as $$
  select case when public.can_see_order_prices() then
    public.order_lines_sum(target_order_id, public.order_recommended_approved(target_order_id))
  end;
$$;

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
    if position(new_text in src) > 0 then
      hits := hits + 1; -- уже заменено (повторный запуск)
    elsif position(old_text in src) > 0 then
      execute replace(src, old_text, new_text);
      hits := hits + 1;
    end if;
  end loop;
  if hits = 0 then
    raise exception 'Рекомендованный ремонт: в функции % не найдено место для замены: %', fn, left(old_text, 120);
  end if;
end;
$$;

-- Прибыль: согласованные, но ещё не списанные запчасти считаем по закупочной цене из карточки.
select pg_temp.patch('get_order_profit',
  $q$coalesce((select sum(greatest(c.cost, 0)) from consumed c), 0)::numeric as purchase_cost,$q$,
  $q$(coalesce((select sum(greatest(c.cost, 0)) from consumed c), 0) + coalesce((
      select sum(r.quantity * coalesce(i.purchase_price, 0))
      from public.order_recommended_lines r join public.inventory_items i on i.id = r.item_id
      where r.order_id = target_order_id and not r.written_off
        and public.order_recommended_approved(target_order_id)
    ), 0))::numeric as purchase_cost,$q$);

select pg_temp.patch('build_document_context',
  $q$      where l.order_id = p_source_id
    ) x;$q$,
  $q$      where l.order_id = p_source_id
      union all
      select
        r.name,
        coalesce(i.code, ''),
        coalesce(i.article, ''),
        trim(to_char(r.quantity, '999999990.999')),
        coalesce(u.name, 'шт'),
        trim(to_char(r.unit_price, '999999990.99')),
        r.created_at
      from public.order_recommended_lines r
      left join public.inventory_items i on i.id = r.item_id
      left join public.reference_items u on u.id = i.unit_id
      where r.order_id = p_source_id
        and r.kind = 'part'
        and public.order_recommended_approved(p_source_id)
    ) x;$q$);

-- -----------------------------------------------------------------------------
-- Кому что можно вызывать
-- -----------------------------------------------------------------------------
do $do$
declare
  f text;
begin
  foreach f in array array[
    'order_recommended_approved(uuid)', 'order_lines_sum(uuid, boolean)',
    'log_recommended_event(uuid, text, text, numeric, jsonb)', 'assert_recommended_edit(uuid)',
    'status_needs_repair_choice(uuid, uuid)', 'guard_order_repair_choice()'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'get_order_recommended(uuid)', 'add_order_recommended_line(uuid, jsonb)',
    'update_order_recommended_line(uuid, numeric, numeric)', 'remove_order_recommended_line(uuid)',
    'set_order_repair_choice(uuid, boolean, boolean)', 'write_off_order_recommended_line(uuid)',
    'orders_need_repair_choice(uuid[], uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
end;
$do$;

notify pgrst, 'reload schema';
