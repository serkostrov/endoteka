import { toast } from 'sonner'

import { DataTable } from '@/components/shared/DataTable'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useHasPermission } from '@/features/auth'
import { formatQuantity } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { formatDateTime } from '@/lib/utils/date'

import { InventoryItemCoverThumb } from './InventoryItemCoverThumb'
import { usePurchaseList, useSetPurchaseStatus } from '../hooks/use-purchase'
import type { PurchaseListRow, PurchaseStatus } from '../services/purchase-service'

type PurchaseListTabProps = {
  onOpenItem: (itemId: string) => void
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return (parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')
}

/**
 * Вкладка «Список на закупку» на складе.
 * Позиция попадает сюда галочкой «Список на закупку» в карточке позиции,
 * убирается — снятием этой галочки.
 */
export function PurchaseListTab({ onOpenItem }: PurchaseListTabProps) {
  const listQuery = usePurchaseList()
  const setStatus = useSetPurchaseStatus()
  const canUpdate = useHasPermission(Permission.InventoryUpdate)
  const rows = listQuery.data ?? []

  async function toggleStatus(row: PurchaseListRow) {
    const next: PurchaseStatus = row.status === 'to_buy' ? 'ordered' : 'to_buy'
    try {
      await setStatus.mutateAsync({ itemId: row.itemId, status: next })
      toast.success(next === 'ordered' ? 'Отмечено: заказано' : 'Возвращено в «Купить»')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  function statusChip(row: PurchaseListRow) {
    const ordered = row.status === 'ordered'
    const label = ordered ? 'Заказано' : 'Купить'
    const chipClass = cn(
      'inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
      ordered ? 'bg-info/12 text-info' : 'bg-destructive/12 text-destructive',
    )
    if (!canUpdate) {
      return <span className={chipClass}>{label}</span>
    }
    return (
      <button
        type="button"
        className={cn(chipClass, 'cursor-pointer hover:opacity-80 disabled:opacity-50')}
        title={ordered ? 'Нажмите, чтобы вернуть в «Купить»' : 'Нажмите, когда заказали'}
        disabled={setStatus.isPending}
        onClick={(event) => {
          event.stopPropagation()
          void toggleStatus(row)
        }}
      >
        {label}
      </button>
    )
  }

  return (
    <div className="space-y-2">
      <DataTable
        caption="Список на закупку"
        isLoading={listQuery.isLoading}
        error={listQuery.error ? getErrorMessage(listQuery.error) : null}
        onRetry={() => void listQuery.refetch()}
        data={rows}
        getRowId={(row) => row.itemId}
        emptyTitle="Список на закупку пуст"
        emptyDescription="Откройте позицию и поставьте галочку «Список на закупку»."
        onRowClick={(row) => onOpenItem(row.itemId)}
        columns={[
          {
            id: 'photo',
            header: 'Фото',
            className: 'w-[1%]',
            cell: (row) => <InventoryItemCoverThumb src={row.coverUrl} alt={row.name} />,
          },
          {
            id: 'name',
            header: 'Наименование',
            className: 'min-w-[14rem]',
            cell: (row) => (
              <div className="min-w-0">
                <p className="truncate font-medium leading-snug">{row.name}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {[row.code, row.article].filter(Boolean).join(' · ')}
                  {row.comment ? `${row.code || row.article ? ' · ' : ''}${row.comment}` : ''}
                </p>
              </div>
            ),
          },
          {
            id: 'stock',
            header: 'Остаток',
            className: 'w-[1%] whitespace-nowrap text-right',
            cell: (row) => (
              <span
                className={cn(
                  'tabular-nums',
                  row.stockQuantity <= 0 && 'font-medium text-destructive',
                )}
              >
                {`${formatQuantity(row.stockQuantity)} ${row.unitName}`}
              </span>
            ),
          },
          {
            id: 'quantity',
            header: 'Купить',
            className: 'w-[1%] whitespace-nowrap text-right',
            cell: (row) => (
              <span className="font-medium tabular-nums">{`${formatQuantity(row.quantity)} ${row.unitName}`}</span>
            ),
          },
          {
            id: 'status',
            header: 'Статус',
            className: 'w-[1%] whitespace-nowrap',
            cell: (row) => statusChip(row),
          },
          {
            id: 'addedBy',
            header: 'Добавил',
            className: 'w-[1%] whitespace-nowrap',
            cell: (row) => (
              <div className="flex items-center gap-2">
                <Avatar size="sm">
                  {row.addedByAvatarUrl ? <AvatarImage src={row.addedByAvatarUrl} alt="" /> : null}
                  <AvatarFallback className="text-[10px]">{initials(row.addedByName)}</AvatarFallback>
                </Avatar>
                <div className="leading-tight">
                  <p className="text-sm">{row.addedByName || '—'}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(row.addedAt)}</p>
                </div>
              </div>
            ),
          },
        ]}
      />
      <p className="text-xs text-muted-foreground">
        Нажмите на статус, чтобы переключить «Купить» ↔ «Заказано». Чтобы убрать позицию из списка,
        откройте её и снимите галочку «Список на закупку».
      </p>
    </div>
  )
}
