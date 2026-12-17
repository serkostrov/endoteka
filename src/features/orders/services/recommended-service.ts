import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

export type RecommendedLine = {
  id: string
  kind: 'part' | 'service'
  itemId: string | null
  templateId: string | null
  name: string
  code: string
  description: string
  quantity: number
  unitPrice: number
  unitName: string
  /** Запчасть уже списана со склада кладовщиком. */
  writtenOff: boolean
  stockQuantity: number | null
}

export type OrderRecommended = {
  /** Клиент согласовал рекомендованный ремонт: позиции входят в сумму заказа. */
  approved: boolean
  lines: RecommendedLine[]
}

export type RecommendedLineInput = {
  kind: 'part' | 'service'
  itemId?: string
  templateId?: string
  name?: string
  description?: string
  quantity: number
  unitPrice: number
}

/** Заказ, для которого нужно выбрать согласованный ремонт при смене статуса. */
export type RepairChoiceRequest = {
  orderId: string
  number: string
  fromStatus: string
  minimalCount: number
  recommendedCount: number
  /** null — сотруднику не показывают суммы. */
  minimalTotal: number | null
  recommendedTotal: number | null
}

type JsonRow = Record<string, unknown>

const rows = (value: unknown) => (Array.isArray(value) ? value : []).map((item) => (item ?? {}) as JsonRow)
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const textOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null)
const numberOrNull = (value: unknown) => (value === null || value === undefined ? null : Number(value))

export async function getOrderRecommended(orderId: string): Promise<OrderRecommended> {
  const { data, error } = await getSupabase().rpc('get_order_recommended', { p_order_id: orderId })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить рекомендованный ремонт.')
  }
  const root = (data ?? {}) as JsonRow
  return {
    approved: root.approved === true,
    lines: rows(root.lines).map((row) => ({
      id: text(row.id),
      kind: row.kind === 'service' ? 'service' : 'part',
      itemId: textOrNull(row.item_id),
      templateId: textOrNull(row.template_id),
      name: text(row.name),
      code: text(row.code),
      description: text(row.description),
      quantity: Number(row.quantity ?? 0),
      unitPrice: Number(row.unit_price ?? 0),
      unitName: text(row.unit_name) || 'шт',
      writtenOff: row.written_off === true,
      stockQuantity: numberOrNull(row.stock_quantity),
    })),
  }
}

export async function addRecommendedLine(orderId: string, input: RecommendedLineInput): Promise<void> {
  const payload: Json = {
    kind: input.kind,
    item_id: input.itemId ?? null,
    template_id: input.templateId ?? null,
    name: input.name ?? '',
    description: input.description ?? '',
    quantity: input.quantity,
    unit_price: input.unitPrice,
  }
  const { error } = await getSupabase().rpc('add_order_recommended_line', { p_order_id: orderId, p_data: payload })
  if (error) {
    throw toAppError(error, 'Не удалось добавить позицию.')
  }
}

export async function updateRecommendedLine(id: string, quantity: number, unitPrice: number): Promise<void> {
  const { error } = await getSupabase().rpc('update_order_recommended_line', {
    p_line_id: id,
    p_quantity: quantity,
    p_unit_price: unitPrice,
  })
  if (error) {
    throw toAppError(error, 'Не удалось изменить позицию.')
  }
}

export async function removeRecommendedLine(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('remove_order_recommended_line', { p_line_id: id })
  if (error) {
    throw toAppError(error, 'Не удалось убрать позицию.')
  }
}

export async function writeOffRecommendedLine(id: string): Promise<void> {
  const { error } = await getSupabase().rpc('write_off_order_recommended_line', { p_line_id: id })
  if (error) {
    throw toAppError(error, 'Не удалось списать запчасть.')
  }
}

/** confirmed — ответ в окошке при смене статуса; без него — просто галочка в составе работы. */
export async function setRepairChoice(orderId: string, approved: boolean, confirmed: boolean): Promise<void> {
  const { error } = await getSupabase().rpc('set_order_repair_choice', {
    p_order_id: orderId,
    p_approved: approved,
    p_confirmed: confirmed,
  })
  if (error) {
    throw toAppError(error, 'Не удалось отметить согласованный ремонт.')
  }
}

export async function listRepairChoiceRequests(orderIds: string[], statusId: string): Promise<RepairChoiceRequest[]> {
  const { data, error } = await getSupabase().rpc('orders_need_repair_choice', {
    p_order_ids: orderIds,
    p_status_id: statusId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось проверить согласованный ремонт.')
  }
  return rows(data).map((row) => ({
    orderId: text(row.order_id),
    number: text(row.number),
    fromStatus: text(row.from_status),
    minimalCount: Number(row.minimal_count ?? 0),
    recommendedCount: Number(row.recommended_count ?? 0),
    minimalTotal: numberOrNull(row.minimal_total),
    recommendedTotal: numberOrNull(row.recommended_total),
  }))
}
