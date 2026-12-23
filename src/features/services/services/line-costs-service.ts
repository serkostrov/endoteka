import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

/** Закупочная стоимость за единицу по id строки заказа. */
export type OrderLineCosts = Record<string, number>

export async function getOrderLineCosts(orderId: string): Promise<OrderLineCosts> {
  const { data, error } = await getSupabase().rpc('get_order_line_costs', { p_order_id: orderId })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить закупочную стоимость.')
  }
  const rows = data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  return Object.fromEntries(Object.entries(rows).map(([id, cost]) => [id, Number(cost ?? 0)]))
}

/** 0 — убрать стоимость. */
export async function setOrderLineCosts(
  orderId: string,
  costs: { lineId: string; unitCost: number }[],
): Promise<void> {
  if (costs.length === 0) {
    return
  }
  const { error } = await getSupabase().rpc('set_order_line_costs', {
    p_order_id: orderId,
    p_costs: costs.map((cost) => ({ line_id: cost.lineId, unit_cost: cost.unitCost })),
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить закупочную стоимость.')
  }
}
