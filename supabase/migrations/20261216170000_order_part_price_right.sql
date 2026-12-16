-- =============================================================================
-- Цена складской детали в заказе (16.12.2026).
-- По матрице цены меняет тот, у кого есть право «Цены и сроки» (менеджер, главный
-- инженер, руководитель). Функция же требовала право на списание даже ради одной цены.
-- Количество складской детали и её удаление по-прежнему только со списанием.
-- Нужна миграция 20261216160000.
-- =============================================================================
begin;

do $do$
declare
  src text;
  old_text text := $q$  elsif not public.has_permission('inventory:write_off') then
    raise exception 'Недостаточно прав для изменения запчастей заказа.';$q$;
  new_text text := $q$  elsif not public.has_permission('inventory:write_off')
     and not (line_quantity = current_row.quantity and public.has_permission('orders:edit_prices')) then
    raise exception 'Количество складской детали меняет тот, кто списывает со склада. Вам доступна только цена.';$q$;
begin
  if not exists (select 1 from public.permissions where code = 'orders:edit_prices') then
    raise exception 'Сначала примените миграцию 20261216160000_access_matrix.sql.';
  end if;
  src := replace(pg_get_functiondef('public.set_order_part_line(uuid, numeric, numeric)'::regprocedure), E'\r', '');
  if position(new_text in src) > 0 then
    return; -- уже применено
  end if;
  if position(old_text in src) = 0 then
    raise exception 'В функции set_order_part_line не найдено место для замены.';
  end if;
  execute replace(src, old_text, new_text);
end;
$do$;

notify pgrst, 'reload schema';
commit;
