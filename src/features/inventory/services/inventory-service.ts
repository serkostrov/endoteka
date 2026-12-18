import { AppError, toAppError } from '@/lib/errors'
import {
  InventoryReceiptStatus,
  InventoryWriteOffStatus,
  isInventoryMovementType,
  isInventoryReceiptStatus,
  isInventoryWriteOffStatus,
  type InventoryMovementType,
  type InventoryReceiptStatus as ReceiptStatus,
  type InventoryWriteOffStatus as WriteOffStatus,
} from '@/lib/constants/inventory'
import { THUMB_SUFFIX, thumbPathFor, uploadImageThumbnail } from '@/lib/image-thumbnail'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

export class InventoryDuplicateError extends AppError {
  readonly existingItemId: string | null

  constructor(existingItemId: string | null, cause?: unknown) {
    super('INVENTORY_DUPLICATE', 'Такое наименование уже в справочнике', cause)
    this.existingItemId = existingItemId
  }
}

export function isInventoryDuplicateError(error: unknown): error is InventoryDuplicateError {
  return error instanceof InventoryDuplicateError
}

export type InventoryItem = {
  id: string
  code: string
  article: string
  barcode: string
  barcodeType: string
  name: string
  description: string
  categoryId: string
  categoryName: string
  unitId: string
  unitName: string
  purchasePrice: number
  repairPrice: number
  retailPrice: number
  isPermanent: boolean
  stockQuantity: number
  coverUrl: string | null
  createdAt: string
  updatedAt: string
}

export type InventoryItemInput = {
  name: string
  code: string
  article: string
  barcode: string
  barcodeType: string
  description: string
  categoryId: string
  unitId: string
  purchasePrice: number
  repairPrice: number
  retailPrice: number
  isPermanent: boolean
}

export type InventoryListResult = {
  items: InventoryItem[]
  total: number
}

export type InventoryNameMatch = {
  id: string
  name: string
  code: string
}

export type InventoryBatch = {
  id: string
  receiptId: string | null
  supplier: string
  supplierId: string | null
  receiptDate: string
  purchasePrice: number
  quantity: number
  remainingQuantity: number
  createdAt: string
}

export type InventoryMovement = {
  id: string
  quantity: number
  unitPrice: number
  movementType: InventoryMovementType
  referenceType: string
  referenceId: string
  createdAt: string
  batchId: string
  batchReceiptDate: string
  batchSupplier: string
  actorName: string
  destination: string
  /** Заголовок документа для колонки «Документ», напр. «Заказ А0004». */
  documentTitle: string
  /** Клиент / поставщик / причина — для выделения в описании. */
  counterpartyName: string
  /** Короткий префикс описания без контрагента. */
  descriptionPrefix: string
}

export type InventoryItemCard = {
  item: InventoryItem
  batches: InventoryBatch[]
  movements: InventoryMovement[]
}

export type InventoryReceiptListItem = {
  id: string
  supplier: string
  supplierId: string | null
  receiptDate: string
  notes: string
  status: ReceiptStatus
  createdAt: string
  actorName: string
  lineCount: number
  totalQuantity: number
}

export type InventoryReceiptLine = {
  id: string
  itemId: string
  itemName: string
  itemCode: string
  itemArticle: string
  quantity: number
  unitPrice: number
  batchId: string | null
  remainingQuantity: number
  item?: InventoryItem
}

export type InventoryReceiptDetail = {
  id: string
  supplier: string
  supplierId: string | null
  receiptDate: string
  notes: string
  status: ReceiptStatus
  createdAt: string
  actorName: string
  lines: InventoryReceiptLine[]
}

export type ReceiptLineInput = {
  itemId: string
  quantity: number
  purchasePrice: number
}

export type InventoryAdjustmentListItem = {
  id: string
  reason: string
  createdAt: string
  actorName: string
  itemName: string
  quantity: number
}

export type OrderPartBatch = {
  receiptDate: string
  supplier: string
  quantity: number
}

export type OrderInventoryUsage = {
  id: string
  itemId: string | null
  itemName: string
  itemCode: string
  itemArticle: string
  itemBarcode: string
  unitName: string
  quantity: number
  unitPrice: number
  /** Свободный остаток на складе; null — произвольная позиция без номенклатуры. */
  stockQuantity: number | null
  batches: OrderPartBatch[]
  actorName: string
  createdAt: string
}

function asRecord(value: Json | null | undefined): Record<string, Json | undefined> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  return value
}

function asString(value: Json | undefined, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: Json | number | string | null | undefined): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : 0
  }
  return 0
}

function asId(value: Json | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function readHint(error: unknown) {
  if (typeof error === 'object' && error !== null && 'hint' in error && typeof error.hint === 'string') {
    return error.hint
  }
  return ''
}

function throwIfDuplicate(error: unknown, fallback: string): never {
  const message = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
    ? error.message
    : ''
  if (message.includes('Такое наименование уже в справочнике')) {
    throw new InventoryDuplicateError(readHint(error) || null, error)
  }
  throw toAppError(error, fallback)
}

function mapItem(row: {
  id: string
  code: string
  article: string
  barcode: string
  barcode_type?: string
  name: string
  category_id: string
  category_name: string
  unit_id: string
  unit_name: string
  purchase_price: number | string
  repair_price: number | string
  retail_price: number | string
  stock_quantity: number | string
  cover_file_path?: string | null
  cover_url?: string | null
  created_at: string
  updated_at: string
}): InventoryItem {
  return {
    id: row.id,
    code: row.code,
    article: row.article,
    barcode: row.barcode,
    barcodeType: row.barcode_type || 'code128',
    name: row.name,
    description: '',
    categoryId: row.category_id,
    categoryName: row.category_name,
    unitId: row.unit_id,
    unitName: row.unit_name,
    purchasePrice: asNumber(row.purchase_price),
    repairPrice: asNumber(row.repair_price),
    retailPrice: asNumber(row.retail_price),
    isPermanent: true,
    stockQuantity: asNumber(row.stock_quantity),
    coverUrl: row.cover_url ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapItemFromCard(value: Json | undefined): InventoryItem | null {
  const row = asRecord(value)
  if (!row || typeof row.id !== 'string') {
    return null
  }

  return {
    id: row.id,
    code: asString(row.code),
    article: asString(row.article),
    barcode: asString(row.barcode),
    barcodeType: asString(row.barcode_type) || 'code128',
    name: asString(row.name),
    description: asString(row.description),
    categoryId: asString(row.category_id),
    categoryName: asString(row.category_name),
    unitId: asString(row.unit_id),
    unitName: asString(row.unit_name),
    purchasePrice: asNumber(row.purchase_price),
    repairPrice: asNumber(row.repair_price),
    retailPrice: asNumber(row.retail_price),
    isPermanent: row.is_permanent !== false,
    stockQuantity: asNumber(row.stock_quantity),
    coverUrl: null,
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  }
}

function mapBatch(value: Json): InventoryBatch | null {
  const row = asRecord(value)
  if (!row || typeof row.id !== 'string') {
    return null
  }

  return {
    id: row.id,
    receiptId: asId(row.receipt_id),
    supplier: asString(row.supplier),
    supplierId: asId(row.supplier_id),
    receiptDate: asString(row.receipt_date),
    purchasePrice: asNumber(row.purchase_price),
    quantity: asNumber(row.quantity),
    remainingQuantity: asNumber(row.remaining_quantity),
    createdAt: asString(row.created_at),
  }
}

function mapMovement(value: Json): InventoryMovement | null {
  const row = asRecord(value)
  if (!row || typeof row.id !== 'string') {
    return null
  }

  const movementType = asString(row.movement_type)
  if (!isInventoryMovementType(movementType)) {
    return null
  }

  const destination = asString(row.destination)
  const documentTitle = asString(row.document_title) || destination
  const counterpartyName = asString(row.counterparty_name)
  const descriptionPrefix = asString(row.description_prefix)

  return {
    id: row.id,
    quantity: asNumber(row.quantity),
    unitPrice: asNumber(row.unit_price),
    movementType,
    referenceType: asString(row.reference_type),
    referenceId: asString(row.reference_id),
    createdAt: asString(row.created_at),
    batchId: asString(row.batch_id),
    batchReceiptDate: asString(row.batch_receipt_date),
    batchSupplier: asString(row.batch_supplier),
    actorName: asString(row.actor_name),
    destination,
    documentTitle,
    counterpartyName,
    descriptionPrefix,
  }
}

export async function searchInventoryItems(
  search: string,
  page: number,
  pageSize: number,
  stockFilter = 'all',
  categoryId: string | null = null,
): Promise<InventoryListResult> {
  const { data, error } = await getSupabase().rpc('search_inventory_items', {
    search_query: search,
    page_number: page,
    page_size: pageSize,
    stock_filter: stockFilter,
    ...(categoryId ? { category_filter: categoryId } : {}),
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить склад.')
  }

  const rows = data ?? []
  const signedByPath = await signCoverPaths(
    rows
      .map((row) => ('cover_file_path' in row ? row.cover_file_path : null))
      .filter((path): path is string => Boolean(path)),
  )

  return {
    items: rows.map((row) => {
      const path = 'cover_file_path' in row ? row.cover_file_path : null
      return mapItem({
        ...row,
        cover_url: path ? (signedByPath.get(path) ?? null) : null,
      })
    }),
    total: Number(rows[0]?.total_count ?? 0),
  }
}

export type InventoryStockExportFilters = {
  search?: string
  stockFilter?: string
  categoryId?: string | null
}

export type InventoryStockExportLine = {
  itemCode: string
  itemArticle: string
  manufacturerCode: string
  itemBarcode: string
  itemName: string
  categoryName: string
  description: string
  stockQuantity: number
  orderedQuantity: number
  unitCode: string
  expiresAt: string
  serialNumbers: string
  purchasePrice: number
  repairPrice: number
  retailPrice: number
}

export async function exportInventoryStockItems(
  filters: InventoryStockExportFilters = {},
): Promise<InventoryStockExportLine[]> {
  const { data, error } = await getSupabase().rpc('export_inventory_stock_items', {
    search_query: filters.search ?? '',
    stock_filter: filters.stockFilter && filters.stockFilter !== 'all' ? filters.stockFilter : 'all',
    ...(filters.categoryId ? { category_filter: filters.categoryId } : {}),
  })

  if (error) {
    throw toAppError(error, 'Не удалось выгрузить остатки.')
  }

  return (data ?? []).map((row) => ({
    itemCode: row.item_code ?? '',
    itemArticle: row.item_article ?? '',
    manufacturerCode: row.manufacturer_code ?? '',
    itemBarcode: row.item_barcode ?? '',
    itemName: row.item_name ?? '',
    categoryName: row.category_name ?? '',
    description: row.description ?? '',
    stockQuantity: asNumber(row.stock_quantity),
    orderedQuantity: asNumber(row.ordered_quantity),
    unitCode: row.unit_code || 'pcs',
    expiresAt: row.expires_at ?? '',
    serialNumbers: row.serial_numbers ?? '',
    purchasePrice: asNumber(row.purchase_price),
    repairPrice: asNumber(row.repair_price),
    retailPrice: asNumber(row.retail_price),
  }))
}

export type InventoryRegistryFolder = {
  key: string
  id: string | null
  name: string
  count: number
}

function sanitizeInventorySearch(value: string) {
  return value.replace(/[%_,]/g, '').trim()
}

/** Фрагменты через пробел: каждый должен встретиться (порядок не важен). */
function inventorySearchTokens(value: string) {
  const cleaned = sanitizeInventorySearch(value)
  if (!cleaned) {
    return []
  }
  return cleaned.split(/\s+/).filter(Boolean)
}

function folderKey(id: string | null | undefined) {
  return id?.trim() || 'none'
}

function applyInventoryItemSearch<T extends { or: (filter: string) => T }>(query: T, search: string) {
  const tokens = inventorySearchTokens(search)
  let next = query
  for (const token of tokens) {
    next = next.or(
      `name.ilike.%${token}%,code.ilike.%${token}%,article.ilike.%${token}%,barcode.ilike.%${token}%`,
    )
  }
  return next
}

/**
 * Ссылки на главные фото для списков. Сначала берётся уменьшенная копия (десятки КБ),
 * если её ещё нет — оригинал. Ключ в ответе — путь оригинала.
 */
export async function signCoverPaths(paths: string[]) {
  const unique = [...new Set(paths.filter(Boolean))]
  const signedByPath = new Map<string, string>()
  if (unique.length === 0) {
    return signedByPath
  }
  const bucket = getSupabase().storage.from(ITEM_PHOTOS_BUCKET)
  const { data: thumbs } = await bucket.createSignedUrls(unique.map(thumbPathFor), 3600)
  for (const [index, entry] of (thumbs ?? []).entries()) {
    const original = entry.path?.endsWith(THUMB_SUFFIX) ? entry.path.slice(0, -THUMB_SUFFIX.length) : unique[index]
    if (original && entry.signedUrl && !entry.error) {
      signedByPath.set(original, entry.signedUrl)
    }
  }
  const missing = unique.filter((path) => !signedByPath.has(path))
  if (missing.length === 0) {
    return signedByPath
  }
  const { data: signed } = await bucket.createSignedUrls(missing, 3600)
  for (const entry of signed ?? []) {
    if (entry.path && entry.signedUrl && !entry.error) {
      signedByPath.set(entry.path, entry.signedUrl)
    }
  }
  return signedByPath
}

async function loadReferenceNames(ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))]
  const names = new Map<string, string>()
  if (unique.length === 0) {
    return names
  }
  const { data, error } = await getSupabase()
    .from('reference_items')
    .select('id, name')
    .in('id', unique)
  if (error) {
    throw toAppError(error, 'Не удалось загрузить справочник.')
  }
  for (const row of data ?? []) {
    names.set(row.id, row.name)
  }
  return names
}

const REGISTRY_PAGE_SIZE = 1000

async function loadCoverPathsByItem(itemIds: string[]) {
  const covers = new Map<string, string>()
  if (itemIds.length === 0) {
    return covers
  }
  for (let offset = 0; offset < itemIds.length; offset += REGISTRY_PAGE_SIZE) {
    const chunk = itemIds.slice(offset, offset + REGISTRY_PAGE_SIZE)
    const { data, error } = await getSupabase()
      .from('inventory_item_photos')
      .select('item_id, file_path, sort_order, created_at')
      .in('item_id', chunk)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) {
      throw toAppError(error, 'Не удалось загрузить обложки.')
    }
    for (const row of data ?? []) {
      if (!covers.has(row.item_id)) {
        covers.set(row.item_id, row.file_path)
      }
    }
  }
  return covers
}

async function fetchAllInventoryRows<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += REGISTRY_PAGE_SIZE) {
    const to = from + REGISTRY_PAGE_SIZE - 1
    const { data, error } = await build(from, to)
    if (error) {
      throw error
    }
    const chunk = data ?? []
    rows.push(...chunk)
    if (chunk.length < REGISTRY_PAGE_SIZE) {
      break
    }
  }
  return rows
}

/** Категории номенклатуры для дерева (лёгкая выборка + агрегация). */
export async function listInventoryRegistryCategories(
  search: string,
): Promise<InventoryRegistryFolder[]> {
  type CategoryRow = { category_id: string }
  let rows: CategoryRow[]
  try {
    rows = await fetchAllInventoryRows<CategoryRow>(async (from, to) => {
      let query = getSupabase().from('inventory_items').select('category_id')
      query = applyInventoryItemSearch(query, search)
      return query.range(from, to)
    })
  } catch (error) {
    throw toAppError(error, 'Не удалось загрузить категории.')
  }

  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = folderKey(row.category_id)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  const names = await loadReferenceNames(
    [...counts.keys()].filter((key) => key !== 'none'),
  )

  return [...counts.entries()]
    .map(([key, count]) => ({
      key,
      id: key === 'none' ? null : key,
      name: (key === 'none' ? '' : names.get(key) ?? '').trim() || 'Без категории',
      count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}

/** Позиции внутри категории. */
export async function listInventoryRegistryItems(
  search: string,
  categoryKey: string,
): Promise<InventoryItem[]> {
  type ItemRow = {
    id: string
    code: string
    article: string
    barcode: string
    barcode_type: string
    name: string
    category_id: string
    unit_id: string
    purchase_price: number
    repair_price: number
    retail_price: number
    created_at: string
    updated_at: string
  }

  let rows: ItemRow[]
  try {
    rows = await fetchAllInventoryRows<ItemRow>(async (from, to) => {
      let query = getSupabase()
        .from('inventory_items')
        .select(
          'id, code, article, barcode, barcode_type, name, category_id, unit_id, purchase_price, repair_price, retail_price, created_at, updated_at',
        )
        .order('name', { ascending: true })
      query = applyInventoryItemSearch(query, search)
      query =
        categoryKey === 'none' ? query.is('category_id', null) : query.eq('category_id', categoryKey)
      return query.range(from, to)
    })
  } catch (error) {
    throw toAppError(error, 'Не удалось загрузить номенклатуру.')
  }

  const refNames = await loadReferenceNames([
    ...rows.map((row) => row.category_id),
    ...rows.map((row) => row.unit_id),
  ])
  // Обложки в дереве только для небольших папок — иначе подпись URL тормозит UI.
  const coverPaths =
    rows.length <= 80 ? await loadCoverPathsByItem(rows.map((row) => row.id)) : new Map<string, string>()
  const signedByPath = await signCoverPaths([...coverPaths.values()])

  return rows.map((row) => {
    const path = coverPaths.get(row.id) ?? null
    return mapItem({
      id: row.id,
      code: row.code,
      article: row.article,
      barcode: row.barcode,
      barcode_type: row.barcode_type,
      name: row.name,
      category_id: row.category_id,
      category_name: refNames.get(row.category_id) ?? '',
      unit_id: row.unit_id,
      unit_name: refNames.get(row.unit_id) ?? '',
      purchase_price: row.purchase_price,
      repair_price: row.repair_price,
      retail_price: row.retail_price,
      stock_quantity: 0,
      cover_url: path ? (signedByPath.get(path) ?? null) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })
  })
}

export async function findInventoryItemByName(name: string, excludeId?: string): Promise<InventoryNameMatch[]> {
  const { data, error } = await getSupabase().rpc('find_inventory_item_by_name', {
    name_query: name,
    exclude_id: excludeId ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось проверить наименование.')
  }

  return (data ?? []).map((row) => ({ id: row.id, name: row.name, code: row.code }))
}

export async function findInventoryItemsByBarcode(barcode: string): Promise<InventoryItem[]> {
  const { data, error } = await getSupabase().rpc('find_inventory_items_by_barcode', {
    barcode_query: barcode,
  })

  if (error) {
    throw toAppError(error, 'Не удалось найти позицию по штрихкоду.')
  }

  return (data ?? []).map(mapItem)
}

export async function getInventoryItemCard(id: string): Promise<InventoryItemCard | null> {
  const { data, error } = await getSupabase().rpc('get_inventory_item_card', {
    target_item_id: id,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить карточку позиции.')
  }

  const payload = asRecord(data)
  const item = mapItemFromCard(payload?.item)
  if (!item) {
    return null
  }

  return {
    item,
    batches: Array.isArray(payload?.batches)
      ? payload.batches
          .flatMap((row) => {
            const batch = mapBatch(row)
            return batch ? [batch] : []
          })
          .sort((a, b) => {
            const byDate = b.receiptDate.localeCompare(a.receiptDate)
            if (byDate !== 0) {
              return byDate
            }
            return b.createdAt.localeCompare(a.createdAt)
          })
      : [],
    movements: Array.isArray(payload?.movements) ? payload.movements.flatMap((row) => {
      const movement = mapMovement(row)
      return movement ? [movement] : []
    }) : [],
  }
}

export async function createInventoryItem(input: InventoryItemInput): Promise<string> {
  // Явно передаём item_barcode_type / item_min_stock — иначе PostgREST
  // путает перегрузки create_inventory_item с разными default-хвостами.
  const { data, error } = await getSupabase().rpc('create_inventory_item', {
    item_name: input.name,
    item_code: input.code,
    item_article: input.article,
    item_barcode: input.barcode,
    item_category_id: input.categoryId,
    item_unit_id: input.unitId,
    item_purchase_price: input.purchasePrice,
    item_repair_price: input.repairPrice,
    item_retail_price: input.retailPrice,
    item_description: input.description,
    item_is_permanent: input.isPermanent,
    item_min_stock: 0,
    item_barcode_type: input.barcodeType || 'code128',
  })

  if (error) {
    throwIfDuplicate(error, 'Не удалось создать позицию.')
  }

  return data
}

export async function updateInventoryItem(itemId: string, input: InventoryItemInput): Promise<void> {
  const { error } = await getSupabase().rpc('update_inventory_item', {
    target_item_id: itemId,
    item_name: input.name,
    item_code: input.code,
    item_article: input.article,
    item_barcode: input.barcode,
    item_category_id: input.categoryId,
    item_unit_id: input.unitId,
    item_purchase_price: input.purchasePrice,
    item_repair_price: input.repairPrice,
    item_retail_price: input.retailPrice,
    item_description: input.description,
    item_is_permanent: input.isPermanent,
    item_barcode_type: input.barcodeType || 'code128',
  })

  if (error) {
    throwIfDuplicate(error, 'Не удалось сохранить позицию.')
  }
}

export async function deleteInventoryItem(itemId: string): Promise<void> {
  const { error } = await getSupabase().rpc('delete_inventory_item', {
    target_item_id: itemId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить позицию.')
  }
}

export async function receiveInventory(input: {
  supplier: string
  supplierId?: string | null
  receiptDate: string
  notes: string
  lines: ReceiptLineInput[]
  draftId?: string | null
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('receive_inventory', {
    supplier_name: input.supplier,
    doc_receipt_date: input.receiptDate,
    doc_notes: input.notes,
    lines: input.lines.map((line) => ({
      item_id: line.itemId,
      quantity: line.quantity,
      purchase_price: line.purchasePrice,
    })),
    supplier_customer_id: input.supplierId ?? null,
    draft_receipt_id: input.draftId ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось оформить приход.')
  }

  return data
}

export async function saveInventoryReceiptDraft(input: {
  draftId?: string | null
  supplier: string
  supplierId?: string | null
  receiptDate: string
  notes: string
  lines: ReceiptLineInput[]
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('save_inventory_receipt_draft', {
    target_receipt_id: input.draftId ?? null,
    supplier_name: input.supplier,
    doc_receipt_date: input.receiptDate,
    doc_notes: input.notes,
    lines: input.lines.map((line) => ({
      item_id: line.itemId,
      quantity: line.quantity,
      purchase_price: line.purchasePrice,
    })),
    supplier_customer_id: input.supplierId ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось сохранить черновик прихода.')
  }

  return data
}

export async function consumeInventoryForOrder(
  orderId: string,
  itemId: string,
  quantity: number,
  unitPrice?: number,
): Promise<void> {
  const { error } = await getSupabase().rpc('consume_inventory_for_order', {
    target_order_id: orderId,
    target_item_id: itemId,
    consume_quantity: quantity,
    line_unit_price: unitPrice ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось списать позицию в заказ.')
  }
}

export async function addOrderCustomPartLine(
  orderId: string,
  input: { name: string; quantity: number; unitPrice: number },
): Promise<string> {
  const { data, error } = await getSupabase().rpc('add_order_custom_part_line', {
    target_order_id: orderId,
    line_name: input.name,
    line_quantity: input.quantity,
    line_unit_price: input.unitPrice,
  })

  if (error) {
    throw toAppError(error, 'Не удалось добавить позицию в заказ.')
  }

  return data
}

export async function updateOrderCustomPartLine(
  lineId: string,
  input: { name: string; quantity: number; unitPrice: number },
): Promise<void> {
  const { error } = await getSupabase().rpc('update_order_custom_part_line', {
    target_line_id: lineId,
    line_name: input.name,
    line_quantity: input.quantity,
    line_unit_price: input.unitPrice,
  })

  if (error) {
    throw toAppError(error, 'Не удалось сохранить позицию заказа.')
  }
}

export async function setOrderPartLine(
  lineId: string,
  quantity: number,
  unitPrice: number,
): Promise<void> {
  const { error } = await getSupabase().rpc('set_order_part_line', {
    target_line_id: lineId,
    line_quantity: quantity,
    line_unit_price: unitPrice,
  })

  if (error) {
    throw toAppError(error, 'Не удалось изменить запчасть в заказе.')
  }
}

export async function removeOrderPartLine(lineId: string): Promise<void> {
  const { error } = await getSupabase().rpc('remove_order_part_line', {
    target_line_id: lineId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить запчасть из заказа.')
  }
}

export async function adjustInventory(input: {
  itemId: string
  quantityDelta: number
  reason: string
}): Promise<string> {
  const { error, data } = await getSupabase().rpc('adjust_inventory', {
    target_item_id: input.itemId,
    quantity_delta: input.quantityDelta,
    reason_text: input.reason,
  })

  if (error) {
    throw toAppError(error, 'Не удалось выполнить корректировку.')
  }

  return data
}

export type InventoryReceiptSortColumn =
  | 'date'
  | 'status'
  | 'supplier'
  | 'lines'
  | 'qty'
  | 'actor'
  | 'created'

export type InventoryReceiptListFilters = {
  status?: string
  createdFrom?: string | null
  createdTo?: string | null
  sort?: InventoryReceiptSortColumn
  direction?: 'asc' | 'desc'
}

export type InventoryWriteOffSortColumn =
  | 'date'
  | 'status'
  | 'reason'
  | 'lines'
  | 'qty'
  | 'amount'
  | 'actor'
  | 'created'

export type InventoryWriteOffListFilters = {
  status?: string
  sort?: InventoryWriteOffSortColumn
  direction?: 'asc' | 'desc'
}

export async function listInventoryReceipts(
  page: number,
  pageSize: number,
  filters: InventoryReceiptListFilters = {},
) {
  const { data, error } = await getSupabase().rpc('list_inventory_receipts', {
    page_number: page,
    page_size: pageSize,
    status_filter: filters.status && filters.status !== 'all' ? filters.status : 'all',
    created_from: filters.createdFrom ?? null,
    created_to: filters.createdTo ?? null,
    sort_by: filters.sort ?? 'created',
    sort_dir: filters.direction ?? 'desc',
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить приходы.')
  }

  const rows = data ?? []
  return {
    items: rows.map((row) => ({
      id: row.id,
      supplier: row.supplier,
      supplierId: row.supplier_id ?? null,
      receiptDate: row.receipt_date,
      notes: row.notes,
      status: isInventoryReceiptStatus(row.status) ? row.status : InventoryReceiptStatus.Posted,
      createdAt: row.created_at,
      actorName: row.actor_name,
      lineCount: Number(row.line_count ?? 0),
      totalQuantity: asNumber(row.total_quantity),
    })),
    total: rows[0]?.total_count ?? 0,
  }
}

export type InventoryReceiptExportLine = {
  receiptNumber: string
  createdAt: string
  createdByName: string
  updatedAt: string | null
  updatedByName: string
  supplier: string
  invoiceNumber: string
  warehouseName: string
  categoryName: string
  itemCode: string
  itemArticle: string
  itemBarcode: string
  itemName: string
  supplierWarranty: number
  warrantyPeriod: string
  expiresAt: string
  serialNumber: string
  quantity: number
  unitCode: string
  unitPrice: number
  lineAmount: number
  taxAmount: number
}

export async function exportInventoryReceiptLines(
  filters: InventoryReceiptListFilters = {},
): Promise<InventoryReceiptExportLine[]> {
  const { data, error } = await getSupabase().rpc('export_inventory_receipt_lines', {
    status_filter: filters.status && filters.status !== 'all' ? filters.status : 'all',
    created_from: filters.createdFrom ?? null,
    created_to: filters.createdTo ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось выгрузить приходы.')
  }

  return (data ?? []).map((row) => ({
    receiptNumber: row.receipt_number,
    createdAt: row.created_at,
    createdByName: row.created_by_name,
    updatedAt: row.updated_at,
    updatedByName: row.updated_by_name ?? '',
    supplier: row.supplier,
    invoiceNumber: row.invoice_number ?? '',
    warehouseName: row.warehouse_name,
    categoryName: row.category_name ?? '',
    itemCode: row.item_code ?? '',
    itemArticle: row.item_article ?? '',
    itemBarcode: row.item_barcode ?? '',
    itemName: row.item_name ?? '',
    supplierWarranty: asNumber(row.supplier_warranty),
    warrantyPeriod: row.warranty_period ?? 'дн',
    expiresAt: row.expires_at ?? '',
    serialNumber: row.serial_number ?? '',
    quantity: asNumber(row.quantity),
    unitCode: row.unit_code || 'pcs',
    unitPrice: asNumber(row.unit_price),
    lineAmount: asNumber(row.line_amount),
    taxAmount: asNumber(row.tax_amount),
  }))
}

export async function getInventoryReceipt(id: string): Promise<InventoryReceiptDetail | null> {
  const { data, error } = await getSupabase().rpc('get_inventory_receipt', {
    target_receipt_id: id,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить приход.')
  }

  const row = asRecord(data)
  if (!row || typeof row.id !== 'string') {
    return null
  }

  const status = isInventoryReceiptStatus(asString(row.status))
    ? (asString(row.status) as ReceiptStatus)
    : InventoryReceiptStatus.Posted

  return {
    id: row.id,
    supplier: asString(row.supplier),
    supplierId: asId(row.supplier_id),
    receiptDate: asString(row.receipt_date),
    notes: asString(row.notes),
    status,
    createdAt: asString(row.created_at),
    actorName: asString(row.actor_name),
    lines: Array.isArray(row.lines)
      ? row.lines.flatMap((line) => {
          const item = asRecord(line)
          if (!item || typeof item.id !== 'string') {
            return []
          }
          const itemId = asString(item.item_id)
          const mappedItem: InventoryItem | undefined =
            status === InventoryReceiptStatus.Draft && itemId
              ? {
                  id: itemId,
                  code: asString(item.item_code),
                  article: asString(item.item_article),
                  barcode: asString(item.item_barcode),
                  barcodeType: '',
                  name: asString(item.item_name),
                  description: '',
                  categoryId: asString(item.category_id),
                  categoryName: asString(item.category_name),
                  unitId: asString(item.unit_id),
                  unitName: asString(item.unit_name),
                  purchasePrice: asNumber(item.item_purchase_price),
                  repairPrice: asNumber(item.repair_price),
                  retailPrice: asNumber(item.retail_price),
                  isPermanent: true,
                  stockQuantity: asNumber(item.stock_quantity),
                  coverUrl: null,
                  createdAt: asString(item.item_created_at),
                  updatedAt: asString(item.item_updated_at),
                }
              : undefined
          return [
            {
              id: item.id,
              itemId,
              itemName: asString(item.item_name),
              itemCode: asString(item.item_code),
              itemArticle: asString(item.item_article),
              quantity: asNumber(item.quantity),
              unitPrice: asNumber(item.unit_price),
              batchId: asId(item.batch_id),
              remainingQuantity: asNumber(item.remaining_quantity),
              item: mappedItem,
            },
          ]
        })
      : [],
  }
}

export type InventoryReceiptDeleteMode = 'hide' | 'reverse'

export type InventoryWriteOffListItem = {
  id: string
  writeOffDate: string
  reason: string
  notes: string
  status: WriteOffStatus
  createdAt: string
  actorName: string
  lineCount: number
  totalQuantity: number
  totalAmount: number
}

export type InventoryWriteOffLine = {
  id: string
  itemId: string
  itemName: string
  itemCode: string
  itemArticle: string
  unitName: string
  quantity: number
  unitPrice: number
  amount: number
  item?: InventoryItem
}

export type InventoryWriteOffDetail = {
  id: string
  writeOffDate: string
  reason: string
  notes: string
  status: WriteOffStatus
  createdAt: string
  actorName: string
  lines: InventoryWriteOffLine[]
}

export type WriteOffLineInput = {
  itemId: string
  quantity: number
}

export type InventoryWriteOffDeleteMode = 'hide' | 'reverse'

export async function deleteInventoryReceipt(
  receiptId: string,
  mode: InventoryReceiptDeleteMode,
): Promise<void> {
  const { error } = await getSupabase().rpc('delete_inventory_receipt', {
    target_receipt_id: receiptId,
    delete_mode: mode,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить приход.')
  }
}

export async function createInventoryWriteOff(input: {
  writeOffDate: string
  reason: string
  notes: string
  lines: WriteOffLineInput[]
  draftId?: string | null
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('create_inventory_write_off', {
    doc_write_off_date: input.writeOffDate,
    reason_text: input.reason,
    notes_text: input.notes,
    lines: input.lines.map((line) => ({
      item_id: line.itemId,
      quantity: line.quantity,
    })),
    draft_write_off_id: input.draftId ?? null,
  })

  if (error) {
    throw toAppError(error, 'Не удалось оформить списание.')
  }

  return data
}

export async function saveInventoryWriteOffDraft(input: {
  draftId?: string | null
  writeOffDate: string
  reason: string
  notes: string
  lines: WriteOffLineInput[]
}): Promise<string> {
  const { data, error } = await getSupabase().rpc('save_inventory_write_off_draft', {
    target_write_off_id: input.draftId ?? null,
    doc_write_off_date: input.writeOffDate,
    reason_text: input.reason,
    notes_text: input.notes,
    lines: input.lines.map((line) => ({
      item_id: line.itemId,
      quantity: line.quantity,
    })),
  })

  if (error) {
    throw toAppError(error, 'Не удалось сохранить черновик списания.')
  }

  return data
}

export async function listInventoryWriteOffs(
  page: number,
  pageSize: number,
  filters: InventoryWriteOffListFilters = {},
) {
  const { data, error } = await getSupabase().rpc('list_inventory_write_offs', {
    page_number: page,
    page_size: pageSize,
    sort_by: filters.sort ?? 'created',
    sort_dir: filters.direction ?? 'desc',
    status_filter: filters.status && filters.status !== 'all' ? filters.status : 'all',
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить списания.')
  }

  const rows = data ?? []
  return {
    items: rows.map((row) => ({
      id: row.id,
      writeOffDate: row.write_off_date,
      reason: row.reason,
      notes: row.notes,
      status: isInventoryWriteOffStatus(row.status) ? row.status : InventoryWriteOffStatus.Posted,
      createdAt: row.created_at,
      actorName: row.actor_name,
      lineCount: Number(row.line_count ?? 0),
      totalQuantity: asNumber(row.total_quantity),
      totalAmount: asNumber(row.total_amount),
    })),
    total: rows[0]?.total_count ?? 0,
  }
}

export async function getInventoryWriteOff(id: string): Promise<InventoryWriteOffDetail | null> {
  const { data, error } = await getSupabase().rpc('get_inventory_write_off', {
    target_write_off_id: id,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить списание.')
  }

  const row = asRecord(data)
  if (!row || typeof row.id !== 'string') {
    return null
  }

  const status = isInventoryWriteOffStatus(asString(row.status))
    ? (asString(row.status) as WriteOffStatus)
    : InventoryWriteOffStatus.Posted

  return {
    id: row.id,
    writeOffDate: asString(row.write_off_date),
    reason: asString(row.reason),
    notes: asString(row.notes),
    status,
    createdAt: asString(row.created_at),
    actorName: asString(row.actor_name),
    lines: Array.isArray(row.lines)
      ? row.lines.flatMap((line) => {
          const item = asRecord(line)
          if (!item || typeof item.id !== 'string') {
            return []
          }
          const itemId = asString(item.item_id)
          const mappedItem: InventoryItem | undefined =
            status === InventoryWriteOffStatus.Draft && itemId
              ? {
                  id: itemId,
                  code: asString(item.item_code),
                  article: asString(item.item_article),
                  barcode: asString(item.item_barcode),
                  barcodeType: '',
                  name: asString(item.item_name),
                  description: '',
                  categoryId: asString(item.category_id),
                  categoryName: asString(item.category_name),
                  unitId: asString(item.unit_id),
                  unitName: asString(item.unit_name),
                  purchasePrice: asNumber(item.item_purchase_price),
                  repairPrice: asNumber(item.repair_price),
                  retailPrice: asNumber(item.retail_price),
                  isPermanent: true,
                  stockQuantity: asNumber(item.stock_quantity),
                  coverUrl: null,
                  createdAt: asString(item.item_created_at),
                  updatedAt: asString(item.item_updated_at),
                }
              : undefined
          return [
            {
              id: item.id,
              itemId,
              itemName: asString(item.item_name),
              itemCode: asString(item.item_code),
              itemArticle: asString(item.item_article),
              unitName: asString(item.unit_name) || 'шт',
              quantity: asNumber(item.quantity),
              unitPrice: asNumber(item.unit_price),
              amount: asNumber(item.amount),
              item: mappedItem,
            },
          ]
        })
      : [],
  }
}

export async function deleteInventoryWriteOff(
  writeOffId: string,
  mode: InventoryWriteOffDeleteMode,
): Promise<void> {
  const { error } = await getSupabase().rpc('delete_inventory_write_off', {
    target_write_off_id: writeOffId,
    delete_mode: mode,
  })

  if (error) {
    throw toAppError(error, 'Не удалось удалить списание.')
  }
}

export async function listInventoryAdjustments(page: number, pageSize: number) {
  const { data, error } = await getSupabase().rpc('list_inventory_adjustments', {
    page_number: page,
    page_size: pageSize,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить инвентаризацию.')
  }

  const rows = data ?? []
  return {
    items: rows.map((row) => ({
      id: row.id,
      reason: row.reason,
      createdAt: row.created_at,
      actorName: row.actor_name,
      itemName: row.item_name,
      quantity: asNumber(row.quantity),
    })),
    total: rows[0]?.total_count ?? 0,
  }
}

export async function getOrderInventoryUsage(orderId: string): Promise<OrderInventoryUsage[]> {
  const { data, error } = await getSupabase().rpc('get_order_inventory_usage', {
    target_order_id: orderId,
  })

  if (error) {
    throw toAppError(error, 'Не удалось загрузить списания по заказу.')
  }

  if (!Array.isArray(data)) {
    return []
  }

  return data.flatMap((row) => {
    const item = asRecord(row)
    if (!item || typeof item.id !== 'string') {
      return []
    }

    return [
      {
        id: item.id,
        itemId: asId(item.item_id),
        itemName: asString(item.item_name),
        itemCode: asString(item.item_code),
        itemArticle: asString(item.item_article),
        itemBarcode: asString(item.item_barcode),
        unitName: asString(item.unit_name) || 'шт',
        quantity: asNumber(item.quantity),
        unitPrice: asNumber(item.unit_price),
        stockQuantity:
          item.item_id == null
            ? null
            : typeof item.stock_quantity === 'number' || typeof item.stock_quantity === 'string'
              ? asNumber(item.stock_quantity)
              : null,
        batches: Array.isArray(item.batches)
          ? item.batches.flatMap((batch) => {
              const row = asRecord(batch)
              if (!row) {
                return []
              }
              return [
                {
                  receiptDate: asString(row.receipt_date),
                  supplier: asString(row.supplier),
                  quantity: asNumber(row.quantity),
                },
              ]
            })
          : [],
        actorName: asString(item.actor_name),
        createdAt: asString(item.created_at),
      },
    ]
  })
}

const ITEM_PHOTOS_BUCKET = 'inventory-item-photos'
const ITEM_PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/jpg']
const ITEM_PHOTO_MAX_BYTES = 10 * 1024 * 1024

export type InventoryItemPhoto = {
  id: string
  filePath: string
  fileName: string
  mimeType: string
  fileSize: number
  sortOrder: number
  createdAt: string
  signedUrl: string | null
  /** Уменьшенная копия для превью; null — копии нет, показывать оригинал. */
  thumbUrl: string | null
}

export async function setInventoryItemLabel(
  itemId: string,
  barcode: string,
  barcodeType: string,
): Promise<void> {
  const { error } = await getSupabase().rpc('set_inventory_item_label', {
    target_item_id: itemId,
    item_barcode: barcode,
    item_barcode_type: barcodeType,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сохранить этикетку.')
  }
}

export async function listInventoryItemPhotos(itemId: string): Promise<InventoryItemPhoto[]> {
  const { data, error } = await getSupabase().rpc('list_inventory_item_photos', {
    target_item_id: itemId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось загрузить фото.')
  }

  const rows = data ?? []
  if (rows.length === 0) {
    return []
  }
  const bucket = getSupabase().storage.from(ITEM_PHOTOS_BUCKET)
  const paths = rows.map((row) => row.file_path)
  const [originals, thumbs] = await Promise.all([
    bucket.createSignedUrls(paths, 3600),
    bucket.createSignedUrls(paths.map(thumbPathFor), 3600),
  ])
  return rows.map((row, index) => {
    const original = originals.data?.[index]
    const thumb = thumbs.data?.[index]
    return {
      id: row.id,
      filePath: row.file_path,
      fileName: row.file_name,
      mimeType: row.mime_type,
      fileSize: row.file_size,
      sortOrder: row.sort_order,
      createdAt: row.created_at,
      signedUrl: original && !original.error ? original.signedUrl : null,
      thumbUrl: thumb && !thumb.error ? thumb.signedUrl : null,
    }
  })
}

export function validateInventoryItemPhoto(file: File): void {
  if (file.size > ITEM_PHOTO_MAX_BYTES) {
    throw toAppError({ message: 'Фото больше 10 МБ.' }, 'Фото больше 10 МБ.')
  }
  const mime = resolvePhotoMime(file)
  if (!mime) {
    throw toAppError(
      { message: 'Можно загрузить только JPEG, PNG или WebP.' },
      'Можно загрузить только JPEG, PNG или WebP.',
    )
  }
}

function resolvePhotoMime(file: File): string | null {
  const type = file.type.trim().toLowerCase()
  if (ITEM_PHOTO_MIME.includes(type)) {
    return type === 'image/jpg' ? 'image/jpeg' : type
  }
  const name = file.name.toLowerCase()
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (name.endsWith('.png')) {
    return 'image/png'
  }
  if (name.endsWith('.webp')) {
    return 'image/webp'
  }
  return null
}

export async function uploadInventoryItemPhoto(itemId: string, file: File): Promise<void> {
  validateInventoryItemPhoto(file)
  const mime = resolvePhotoMime(file) ?? 'image/jpeg'
  const extension = file.name.includes('.')
    ? file.name.slice(file.name.lastIndexOf('.'))
    : mime === 'image/png'
      ? '.png'
      : mime === 'image/webp'
        ? '.webp'
        : '.jpg'
  const path = `${itemId}/${crypto.randomUUID()}${extension}`
  const payload = new File([file], file.name || `photo${extension}`, { type: mime })
  const supabase = getSupabase()
  const { error: uploadError } = await supabase.storage.from(ITEM_PHOTOS_BUCKET).upload(path, payload, {
    contentType: mime,
    upsert: false,
    cacheControl: '3600',
  })
  if (uploadError) {
    throw toAppError(uploadError, 'Не удалось загрузить фото.')
  }

  const { error } = await supabase.rpc('register_inventory_item_photo', {
    target_item_id: itemId,
    file_path: path,
    file_name: file.name || `photo${extension}`,
    mime_type: mime,
    file_size: file.size,
  })
  if (error) {
    await supabase.storage.from(ITEM_PHOTOS_BUCKET).remove([path])
    throw toAppError(error, 'Не удалось сохранить фото.')
  }
  await uploadImageThumbnail(supabase.storage.from(ITEM_PHOTOS_BUCKET), path, file)
}

export async function deleteInventoryItemPhoto(photoId: string, filePath: string | null): Promise<void> {
  const supabase = getSupabase()
  const { data, error } = await supabase.rpc('delete_inventory_item_photo', {
    target_photo_id: photoId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось удалить фото.')
  }
  const path = filePath || data
  if (path) {
    await supabase.storage.from(ITEM_PHOTOS_BUCKET).remove([path, thumbPathFor(path)])
  }
}

export async function setInventoryItemPhotoCover(photoId: string): Promise<void> {
  const { error } = await getSupabase().rpc('set_inventory_item_photo_cover', {
    target_photo_id: photoId,
  })
  if (error) {
    throw toAppError(error, 'Не удалось сделать фото главным.')
  }
}

export const INVENTORY_ITEM_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/jpg,.jpg,.jpeg,.png,.webp'
