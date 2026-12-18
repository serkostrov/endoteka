import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'

export type RepairQueueOrder = {
  id: string
  number: string
  numberSeq: number
  deviceLabel: string
  serialNumber: string
  statusCode: string
  statusName: string
  responsibleId: string | null
  responsibleName: string
  deadline: string | null
  /** overdue, approaching, normal, none — как в списке заказов. */
  deadlineState: string
  /** С какого момента заказ в текущем статусе. */
  statusSince: string
  queuePosition: number | null
}

export type RepairEngineer = {
  id: string
  fullName: string
  roleName: string
}

export type RepairReportRow = {
  orderId: string
  number: string
  numberSeq: number
  deviceLabel: string
  responsibleId: string | null
  responsibleName: string
  doneAt: string
  total: number
  purchaseCost: number
}

export async function listRepairQueue(): Promise<RepairQueueOrder[]> {
  const { data, error } = await getSupabase().rpc('list_repair_queue')
  if (error) {
    throw toAppError(error, 'Не удалось загрузить очередь ремонта.')
  }
  return (data ?? []).map((row) => ({
    id: row.id,
    number: row.number,
    numberSeq: row.number_seq,
    deviceLabel: row.device_label,
    serialNumber: row.serial_number,
    statusCode: row.status_code,
    statusName: row.status_name,
    responsibleId: row.responsible_id,
    responsibleName: row.responsible_name,
    deadline: row.deadline,
    deadlineState: row.deadline_state,
    statusSince: row.status_since,
    queuePosition: row.queue_position,
  }))
}

export async function listRepairEngineers(): Promise<RepairEngineer[]> {
  const { data, error } = await getSupabase().rpc('list_repair_engineers')
  if (error) {
    throw toAppError(error, 'Не удалось загрузить инженеров.')
  }
  return (data ?? []).map((row) => ({ id: row.id, fullName: row.full_name, roleName: row.role_name }))
}

/** Очередь инженера целиком, по порядку. null — «Нераспределённые»: ответственный снимается. */
export async function setRepairQueue(responsibleId: string | null, orderIds: string[]): Promise<void> {
  const { error } = await getSupabase().rpc('set_repair_queue', {
    p_responsible: responsibleId,
    p_order_ids: orderIds,
  })
  if (error) {
    throw toAppError(error, 'Не удалось изменить очередь.')
  }
}

export async function getRepairReport(from: string, to: string): Promise<RepairReportRow[]> {
  const { data, error } = await getSupabase().rpc('repair_report', { p_from: from, p_to: to })
  if (error) {
    throw toAppError(error, 'Не удалось построить отчёт.')
  }
  return (data ?? []).map((row) => ({
    orderId: row.order_id,
    number: row.number,
    numberSeq: row.number_seq,
    deviceLabel: row.device_label,
    responsibleId: row.responsible_id,
    responsibleName: row.responsible_name,
    doneAt: row.done_at,
    total: Number(row.total ?? 0),
    purchaseCost: Number(row.purchase_cost ?? 0),
  }))
}
