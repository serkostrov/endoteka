import { publicAvatarUrl } from '@/features/auth/services/auth-service'
import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

import { signCoverPaths } from './inventory-service'

/** Статус строки в списке на закупку. */
export type PurchaseStatus = 'to_buy' | 'ordered'

/** Позиция стоит в списке на закупку (для карточки позиции). */
export type PurchaseRequest = {
  itemId: string
  quantity: number
  comment: string
  status: PurchaseStatus
  addedById: string | null
  addedByName: string
  addedAt: string
  orderedAt: string | null
}

/** Строка вкладки «Список на закупку». */
export type PurchaseListRow = PurchaseRequest & {
  name: string
  code: string
  article: string
  barcode: string
  unitName: string
  stockQuantity: number
  coverUrl: string | null
  addedByAvatarUrl: string | null
}

export type PurchaseRequestInput = {
  inList: boolean
  quantity: number
  comment: string
}

function asRecord(value: Json | undefined): Record<string, Json | undefined> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, Json | undefined>)
    : null
}

function asString(value: Json | undefined): string {
  return typeof value === 'string' ? value : ''
}

function asNumber(value: Json | undefined): number {
  const num = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(num) ? num : 0
}

function asStatus(value: Json | undefined): PurchaseStatus {
  return value === 'ordered' ? 'ordered' : 'to_buy'
}

function mapRequest(row: Record<string, Json | undefined>): PurchaseRequest {
  return {
    itemId: asString(row.item_id),
    quantity: asNumber(row.quantity),
    comment: asString(row.comment),
    status: asStatus(row.status),
    addedById: asString(row.added_by) || null,
    addedByName: asString(row.added_by_name),
    addedAt: asString(row.added_at),
    orderedAt: asString(row.ordered_at) || null,
  }
}

export async function getItemPurchaseRequest(itemId: string): Promise<PurchaseRequest | null> {
  const { data, error } = await getSupabase().rpc('get_item_purchase_request', {
    target_item_id: itemId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить данные закупки.')
  }
  const row = asRecord(data ?? undefined)
  return row ? mapRequest(row) : null
}

export async function setItemPurchaseRequest(itemId: string, input: PurchaseRequestInput): Promise<void> {
  const { error } = await getSupabase().rpc('set_item_purchase_request', {
    target_item_id: itemId,
    in_list: input.inList,
    request_quantity: input.quantity,
    request_comment: input.comment,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить список на закупку.')
  }
}

export async function setPurchaseRequestStatus(itemId: string, status: PurchaseStatus): Promise<void> {
  const { error } = await getSupabase().rpc('set_purchase_request_status', {
    target_item_id: itemId,
    new_status: status,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сменить статус закупки.')
  }
}

export async function listPurchaseRequests(): Promise<PurchaseListRow[]> {
  const { data, error } = await getSupabase().rpc('list_purchase_requests')
  if (error) {
    throw toAppError(error, 'Не удалось загрузить список на закупку.')
  }

  const rows = (Array.isArray(data) ? data : [])
    .map((value) => asRecord(value))
    .filter((row): row is Record<string, Json | undefined> => row !== null)

  const signedByPath = await signCoverPaths(
    rows.map((row) => asString(row.cover_file_path)).filter(Boolean),
  )

  return rows.map((row) => {
    const coverPath = asString(row.cover_file_path)
    return {
      ...mapRequest(row),
      name: asString(row.name),
      code: asString(row.code),
      article: asString(row.article),
      barcode: asString(row.barcode),
      unitName: asString(row.unit_name),
      stockQuantity: asNumber(row.stock_quantity),
      coverUrl: coverPath ? (signedByPath.get(coverPath) ?? null) : null,
      addedByAvatarUrl: publicAvatarUrl(asString(row.added_by_avatar) || null),
    }
  })
}
