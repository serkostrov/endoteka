import { useMemo, useState } from 'react'

import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable } from '@/components/shared/DataTable'
import { ErrorState } from '@/components/shared/ErrorState'
import { keepSheetOnInlineEscape } from '@/components/shared/InlineEditField'
import { KeepAliveTab } from '@/components/shared/KeepAliveTab'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageTabs } from '@/components/shared/PageTabs'
import { SectionCard } from '@/components/shared/SectionCard'
import { SheetEntityToolbar } from '@/components/shared/SheetEntityToolbar'
import { SupplierLink } from '@/components/shared/SupplierLink'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  useSheetDirty,
  useSheetExitPresence,
} from '@/components/ui/sheet'
import { DynamicFieldRenderer, DynamicFieldValue, DynamicFieldsGrid, saveDynamicFieldValues } from '@/features/dynamic-fields'
import { emptyFieldValue } from '@/features/dynamic-fields/schemas'
import { useDynamicFieldValues, useDynamicFields } from '@/features/dynamic-fields/hooks/use-fields'
import { useHasPermission } from '@/features/auth'
import { FieldEntity, fieldLayoutWidthClass } from '@/lib/constants/fields'
import {
  formatMoney,
  formatQuantity,
} from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { formatDate } from '@/lib/utils/date'
import { cn } from '@/lib/utils'
import type { DynamicFieldValueData } from '@/features/dynamic-fields/services/fields-service'

import { useInventoryItemCompatibleTypes } from '@/features/devices/hooks/use-compatible-parts'

import { ItemCompatibleTypesTab } from './ItemCompatibleTypesTab'
import {
  ItemDataSection,
  ItemHeading,
  ItemPricesSection,
  ItemPurchaseSection,
  useSaveItemPatch,
} from './ItemCardSections'
import { ItemHistorySection } from './ItemHistorySection'
import { ItemLabelPrintButton } from './ItemLabelPrintButton'
import { ItemMediaSection } from './ItemMediaLabel'
import { ItemPurchasePrices } from './ItemPurchasePrices'
import {
  useDeleteInventoryItem,
  useInventoryItemCard,
} from '../hooks/use-inventory'
import { ItemLabelPrintProvider } from '../lib/item-label-print-context'
import { toPrintableItemLabel } from '../lib/print-item-labels'
import type { InventoryBatch, InventoryItem, InventoryMovement } from '../services/inventory-service'

type ItemTab = 'card' | 'batches' | 'compatible' | 'history'

export function InventoryItemSheet({
  itemId,
  open,
  onOpenChange,
}: {
  itemId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Сохранено для совместимости: правка по клику, без режима редактирования. */
  initialEditing?: boolean
}) {
  const presence = useSheetExitPresence(open, itemId)
  return (
    <Sheet open={presence.open} onOpenChange={onOpenChange}>
      {presence.id ? (
        <InventoryItemSheetContent
          key={presence.id}
          itemId={presence.id}
          onClose={() => onOpenChange(false)}
        />
      ) : null}
    </Sheet>
  )
}

function InventoryItemSheetContent({
  itemId,
  onClose,
}: {
  itemId: string
  onClose: () => void
}) {
  const cardQuery = useInventoryItemCard(itemId)
  const canDelete = useHasPermission(Permission.InventoryDelete)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const remove = useDeleteInventoryItem()

  async function handleDelete() {
    try {
      await remove.mutateAsync(itemId)
      toast.success('Позиция удалена')
      setDeleteOpen(false)
      onClose()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  const item = cardQuery.data?.item

  return (
    <ItemLabelPrintProvider>
      <SheetContent
        onEscapeKeyDown={keepSheetOnInlineEscape}
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,44rem)]"
        onOpenAutoFocus={(event) => event.preventDefault()}
        actions={
          item ? (
            <SheetEntityToolbar onDelete={canDelete ? () => setDeleteOpen(true) : undefined} />
          ) : null
        }
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Позиция склада</SheetTitle>
          <SheetDescription>
            Изменения карточки обновляют цены и название во всех заказах, где эта позиция из справочника.
          </SheetDescription>
        </SheetHeader>
        {cardQuery.isLoading ? (
          <div className="space-y-4 overflow-y-auto p-4 pr-14">
            <LoadingState label="Загрузка позиции" className="min-h-40" />
          </div>
        ) : cardQuery.error ? (
          <div className="space-y-4 overflow-y-auto p-4 pr-14">
            <ErrorState description={getErrorMessage(cardQuery.error)} />
          </div>
        ) : !cardQuery.data ? (
          <div className="space-y-4 overflow-y-auto p-4 pr-14">
            <ErrorState description="Позиция не найдена." />
          </div>
        ) : (
          <ItemCardBody
            item={cardQuery.data.item}
            batches={cardQuery.data.batches}
            movements={cardQuery.data.movements}
          />
        )}
        <ConfirmDialog
          open={deleteOpen}
          title="Удалить позицию"
          description={
            item
              ? `${item.name} будет удалена. Если по ней есть партии, движения или документы, удаление не пройдёт.`
              : ''
          }
          confirmLabel="Удалить"
          isPending={remove.isPending}
          onOpenChange={setDeleteOpen}
          onConfirm={() => void handleDelete()}
        />
      </SheetContent>
    </ItemLabelPrintProvider>
  )
}

function ItemCardBody({
  item,
  batches,
  movements,
}: {
  item: InventoryItem
  batches: InventoryBatch[]
  movements: InventoryMovement[]
}) {
  const canUpdate = useHasPermission(Permission.InventoryUpdate)
  const saveItem = useSaveItemPatch(item.id)
  const [tab, setTab] = useState<ItemTab>('card')
  const compatibleTypesQuery = useInventoryItemCompatibleTypes(item.id)
  const compatibleCount = compatibleTypesQuery.data?.length ?? 0

  const sortedBatches = useMemo(
    () =>
      [...batches].sort((a, b) => {
        const byDate = a.receiptDate.localeCompare(b.receiptDate)
        if (byDate !== 0) {
          return byDate
        }
        return a.createdAt.localeCompare(b.createdAt)
      }),
    [batches],
  )

  const tabItems = useMemo(
    () => [
      { id: 'card' as const, label: 'Карточка' },
      { id: 'batches' as const, label: 'Партии', count: sortedBatches.length },
      { id: 'compatible' as const, label: 'Совместимость', count: compatibleCount },
      { id: 'history' as const, label: 'История', count: movements.length },
    ],
    [compatibleCount, movements.length, sortedBatches.length],
  )

  const stockEmpty = item.stockQuantity <= 0
  const stockLine =
    item.stockQuantity < 0
      ? `Недостача ${formatQuantity(-item.stockQuantity)} ${item.unitName}`
      : stockEmpty
        ? 'Нет на складе'
        : `На складе ${formatQuantity(item.stockQuantity)} ${item.unitName}`

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 pr-14">
      <ItemHeading item={item} canEdit={canUpdate} save={saveItem} />
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'mr-auto inline-flex h-8 items-center rounded-lg px-3 text-[13px] font-semibold tabular-nums',
            stockEmpty ? 'bg-[#FDECEC] text-[#9B2C22]' : 'bg-[#E6F4EA] text-[#1E6B30]',
          )}
        >
          {stockLine}
        </span>
        <ItemLabelPrintButton fallback={toPrintableItemLabel(item)} text="Этикетка" />
      </div>

      <PageTabs aria-label="Разделы карточки позиции" value={tab} onChange={setTab} items={tabItems} />

      <KeepAliveTab active={tab === 'card'}>
        <div className="grid gap-4">
          <ItemMediaSection item={item} canEdit={canUpdate} />
          <ItemDataSection item={item} canEdit={canUpdate} save={saveItem} />
          <ItemPurchaseSection item={item} canEdit={canUpdate} save={saveItem} />
          <ItemPricesSection item={item} canEdit={canUpdate} save={saveItem}>
            <ItemPurchasePrices batches={sortedBatches} onShowBatches={() => setTab('batches')} />
          </ItemPricesSection>
          <ItemFieldsSection itemId={item.id} canEdit={canUpdate} />
        </div>
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'batches'}>
        <ItemBatchesSection batches={sortedBatches} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'compatible'}>
        <ItemCompatibleTypesTab itemId={item.id} itemName={item.name} />
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'history'}>
        <ItemHistorySection movements={movements} />
      </KeepAliveTab>
    </div>
  )
}

function ItemBatchesSection({ batches }: { batches: InventoryBatch[] }) {
  return (
    <SectionCard title="Остаток по партиям" description="Списание со склада — с самых ранних.">
      {batches.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          Партий нет. Появятся после прихода или положительной инвентаризации.
        </p>
      ) : (
        <>
          <div className="space-y-2 md:hidden">
            {batches.map((row) => (
              <div
                key={row.id}
                className={cn(
                  'rounded-lg border px-3 py-2.5 text-sm',
                  (row.remainingQuantity <= 0 || row.supplier === 'Недостача') &&
                    'text-muted-foreground',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium tabular-nums">{formatDate(row.receiptDate)}</p>
                    <p className="mt-0.5 truncate">
                      {row.supplier === 'Недостача' ? (
                        'Недостача'
                      ) : (
                        <SupplierLink name={row.supplier} customerId={row.supplierId} />
                      )}
                    </p>
                  </div>
                  <p
                    className={cn(
                      'shrink-0 tabular-nums',
                      row.remainingQuantity < 0
                        ? 'font-medium text-destructive'
                        : row.remainingQuantity > 0
                          ? 'font-medium'
                          : undefined,
                    )}
                  >
                    ост. {formatQuantity(row.remainingQuantity)}
                  </p>
                </div>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                  пришло {formatQuantity(row.quantity)} по {formatMoney(row.purchasePrice)}
                </p>
              </div>
            ))}
          </div>
          <div className="hidden md:block">
            <DataTable
              caption="Партии"
              dense
              framed={false}
              maxVisibleRows={8}
              data={batches}
              getRowId={(row) => row.id}
              emptyTitle="Партий нет"
              emptyDescription="Появятся после прихода или положительной инвентаризации."
              rowClassName={(row) =>
                row.remainingQuantity <= 0 || row.supplier === 'Недостача'
                  ? 'text-muted-foreground'
                  : undefined
              }
              columns={[
                {
                  id: 'date',
                  header: 'Дата',
                  className: 'w-[6.5rem]',
                  cell: (row) => formatDate(row.receiptDate),
                },
                {
                  id: 'supplier',
                  header: 'Поставщик',
                  cell: (row) =>
                    row.supplier === 'Недостача' ? (
                      <span>Недостача</span>
                    ) : (
                      <SupplierLink name={row.supplier} customerId={row.supplierId} />
                    ),
                },
                {
                  id: 'qty',
                  header: 'Пришло',
                  className: 'w-[4.5rem] text-right tabular-nums',
                  cell: (row) => formatQuantity(row.quantity),
                },
                {
                  id: 'left',
                  header: 'Остаток',
                  className: 'w-[4.5rem] text-right tabular-nums',
                  cell: (row) => (
                    <span
                      className={
                        row.remainingQuantity < 0
                          ? 'font-medium text-destructive'
                          : row.remainingQuantity <= 0
                            ? undefined
                            : 'font-medium'
                      }
                    >
                      {formatQuantity(row.remainingQuantity)}
                    </span>
                  ),
                },
                {
                  id: 'price',
                  header: 'Цена',
                  className: 'w-[5rem] text-right tabular-nums',
                  cell: (row) => formatMoney(row.purchasePrice),
                },
              ]}
            />
          </div>
        </>
      )}
    </SectionCard>
  )
}

function ItemFieldsSection({ itemId, canEdit }: { itemId: string; canEdit: boolean }) {
  const fieldsQuery = useDynamicFields(FieldEntity.Inventory)
  const valuesQuery = useDynamicFieldValues(FieldEntity.Inventory, itemId)
  const queryClient = useQueryClient()
  const activeFields = useMemo(
    () => (fieldsQuery.data ?? []).filter((field) => field.isActive),
    [fieldsQuery.data],
  )
  const [extraDraft, setExtraDraft] = useState<Record<string, DynamicFieldValueData> | null>(null)
  const extraValues = extraDraft ?? valuesQuery.data ?? {}
  useSheetDirty(canEdit && extraDraft !== null, extraDraft ? () => saveExtra() : undefined)

  if (activeFields.length === 0) {
    return null
  }

  async function saveExtra() {
    try {
      await saveDynamicFieldValues(FieldEntity.Inventory, itemId, extraValues)
      setExtraDraft(null)
      await queryClient.invalidateQueries({
        queryKey: queryKeys.fields.values(FieldEntity.Inventory, itemId),
      })
      toast.success('Поля сохранены')
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    }
  }

  const extrasDirty = canEdit && extraDraft !== null

  return (
    <SectionCard title="Дополнительные поля">
      {canEdit ? (
        <div className="space-y-3">
          <DynamicFieldsGrid className="gap-3">
            {activeFields.map((field) => (
              <DynamicFieldRenderer
                key={field.id}
                field={field}
                value={extraValues[field.code] ?? emptyFieldValue(field)}
                onChange={(value) =>
                  setExtraDraft((current) => ({ ...(current ?? valuesQuery.data ?? {}), [field.code]: value }))
                }
              />
            ))}
          </DynamicFieldsGrid>
          {extrasDirty ? (
            <div className="flex justify-end border-t pt-3">
              <Button
                type="button"
                onClick={() => {
                  void saveExtra().catch(() => {
                    // toast already shown
                  })
                }}
              >
                Сохранить
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <dl className="grid grid-cols-12 gap-3 text-sm">
          {activeFields.map((field) => (
            <div key={field.id} className={fieldLayoutWidthClass(field)}>
              <dt className="text-muted-foreground">{field.name}</dt>
              <dd className="mt-0.5 font-medium">
                <DynamicFieldValue field={field} value={extraValues[field.code] ?? emptyFieldValue(field)} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </SectionCard>
  )
}
