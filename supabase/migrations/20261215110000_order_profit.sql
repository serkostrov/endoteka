-- =============================================================================
-- Расчётная прибыль заказа (15.12.2026).
--
-- Закупочная стоимость запчастей заказа — по тем партиям склада, с которых
-- они реально списаны (FIFO уже работает при списании: inventory_movements.batch_id).
-- Закупка = Σ (списано − возвращено) × закупочная цена партии.
-- Цену берём из inventory_batches.purchase_price, а не из movements.unit_price
-- (там у списания может стоять цена для клиента).
--
-- Только чтение. Видит только роль «Руководитель» (director); остальным — ошибка.
-- parts_without_cost — сколько строк запчастей в заказе списаны со склада
-- не полностью (например, старые заказы до учёта партий): их закупка не учтена.
-- =============================================================================

create or replace function public.get_order_profit(target_order_id uuid)
returns table (
  purchase_cost numeric,
  parts_without_cost integer
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_role('director') then
    raise exception 'Расчётная прибыль доступна только руководителю.';
  end if;

  return query
  with consumed as (
    select
      m.item_id,
      sum(-m.quantity) as qty,
      sum(-m.quantity * b.purchase_price) as cost
    from public.inventory_movements m
    join public.inventory_batches b on b.id = m.batch_id
    where m.reference_type = 'order'
      and m.reference_id = target_order_id
      and m.movement_type in ('repair_consumption', 'repair_return')
    group by m.item_id
  )
  select
    coalesce((select sum(greatest(c.cost, 0)) from consumed c), 0)::numeric as purchase_cost,
    (
      select count(*)::integer
      from public.order_part_lines l
      left join consumed c on c.item_id = l.item_id
      where l.order_id = target_order_id
        and coalesce(c.qty, 0) < l.quantity
    ) as parts_without_cost;
end;
$$;

revoke all on function public.get_order_profit(uuid) from public, anon;
grant execute on function public.get_order_profit(uuid) to authenticated;

notify pgrst, 'reload schema';
