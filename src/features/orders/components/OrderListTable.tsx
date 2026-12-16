import { useMemo, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'

import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { ListPagination } from '@/components/shared/ListPagination'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { deviceSerialLine } from '@/features/devices/classification'
import { formatMoney } from '@/lib/constants/inventory'
import { formatDateTime } from '@/lib/utils/date'
import { formatInteger } from '@/lib/utils/number'
import { cn } from '@/lib/utils'

import { OrderDeadlineHint } from './OrderBadges'
import { OrderStatusMenu } from './OrderStatusActions'
import type { OrderListItem, OrderSortColumn } from '../services/orders-service'
import { useOrderRights } from '../hooks/use-order-rights'

const cellClass = 'min-w-0 px-3 py-2.5 align-middle whitespace-normal border-b border-border/70'

/** Порядок колонок по ТЗ от 11.12.2026: Заказ · Статус · Изделие · Клиент · Ответственный · Итог. */
const COLUMNS: { id: OrderSortColumn; label: string; className: string }[] = [
  { id: 'number', label: 'Заказ', className: 'w-36' },
  { id: 'status', label: 'Статус', className: 'w-52' },
  { id: 'device', label: 'Изделие', className: '' },
  { id: 'client', label: 'Клиент', className: 'w-64' },
  { id: 'responsible', label: 'Ответственный', className: 'w-44' },
  { id: 'total', label: 'Итог', className: 'w-40' },
]

/**
 * Выделение строки «таблеткой»: скруглённая плашка с отступом от краёв таблицы.
 * Фон и обводка рисуются на ячейках (у <tr> нет скругления).
 */
const selectedCellClass =
  'bg-[#E7F0FB] shadow-[inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0] border-b-transparent'
const selectedFirstCellClass =
  'rounded-l-[10px] shadow-[inset_1px_0_0_#BCD3F0,inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0]'
const selectedLastCellClass =
  'rounded-r-[10px] shadow-[inset_-1px_0_0_#BCD3F0,inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0]'

type OrderListTableProps = {
  data: OrderListItem[]
  total: number
  page: number
  pageSize: number
  sort: OrderSortColumn
  direction: 'asc' | 'desc'
  selectedIds?: string[]
  onSelectedIdsChange?: (ids: string[]) => void
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  onPageChange: (page: number) => void
  onPageSizeChange?: (size: number) => void
  onSort: (column: OrderSortColumn) => void
  onOpenOrder: (orderId: string) => void
}

export function OrderListTable({
  data,
  total,
  page,
  pageSize,
  sort,
  direction,
  selectedIds = [],
  onSelectedIdsChange,
  isLoading = false,
  error,
  onRetry,
  onPageChange,
  onPageSizeChange,
  onSort,
  onOpenOrder,
}: OrderListTableProps) {
  const rights = useOrderRights()
  const columns = COLUMNS.filter(
    (column) =>
      (column.id !== 'client' || rights.seeCustomer) && (column.id !== 'total' || rights.seePrices),
  )
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const [searchParams] = useSearchParams()
  const openedOrderId = searchParams.get('order')
  const selectable = Boolean(onSelectedIdsChange)
  const pageIds = useMemo(() => data.map((order) => order.id), [data])
  const selectedOnPage = pageIds.filter((id) => selectedIds.includes(id))
  const allPageSelected = pageIds.length > 0 && selectedOnPage.length === pageIds.length
  const somePageSelected = selectedOnPage.length > 0 && !allPageSelected

  function toggleAllPage(checked: boolean) {
    if (!onSelectedIdsChange) {
      return
    }
    if (checked) {
      onSelectedIdsChange([...new Set([...selectedIds, ...pageIds])])
      return
    }
    const pageSet = new Set(pageIds)
    onSelectedIdsChange(selectedIds.filter((id) => !pageSet.has(id)))
  }

  function toggleOne(orderId: string, checked: boolean) {
    if (!onSelectedIdsChange) {
      return
    }
    if (checked) {
      onSelectedIdsChange(selectedIds.includes(orderId) ? selectedIds : [...selectedIds, orderId])
      return
    }
    onSelectedIdsChange(selectedIds.filter((id) => id !== orderId))
  }

  if (error) {
    return <ErrorState description={error} onRetry={onRetry} />
  }

  if (isLoading) {
    return (
      <div className="space-y-2 overflow-hidden rounded-xl border bg-card p-3" aria-busy="true">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    )
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title="Заказы не найдены"
        description="Измените поиск или фильтр, чтобы увидеть заказы."
        className="py-12"
      />
    )
  }

  return (
    <div className="space-y-3">
      <div className="space-y-2 md:hidden">
        {selectable ? (
          <div className="flex items-center gap-2 px-1">
            <Checkbox
              checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
              onCheckedChange={(value) => toggleAllPage(value === true)}
              aria-label="Выбрать все на странице"
            />
            <span className="text-xs text-muted-foreground">Выбрать все на странице</span>
          </div>
        ) : null}
        {data.map((order) => {
          const selected = selectedIds.includes(order.id)
          return (
            <OrderListCard
              key={order.id}
              order={order}
              selected={selected}
              selectable={selectable}
              onToggle={(checked) => toggleOne(order.id, checked)}
              onOpen={() => onOpenOrder(order.id)}
            />
          )
        })}
      </div>

      <div className="hidden overflow-hidden rounded-xl bg-card px-1.5 pb-1.5 shadow-[0_1px_2px_rgba(33,37,41,.06)] md:block">
        <Table className="min-w-5xl table-fixed border-separate border-spacing-0">
          <TableCaption className="sr-only">Список заказов</TableCaption>
          <colgroup>
            {selectable ? <col className="w-10" /> : null}
            {columns.map((column) => (
              <col key={column.id} className={column.className} />
            ))}
          </colgroup>
          <TableHeader className="bg-transparent">
            <TableRow className="hover:bg-transparent">
              {selectable ? (
                <TableHead className="h-11 w-10 border-b px-2 text-center">
                  <Checkbox
                    checked={allPageSelected ? true : somePageSelected ? 'indeterminate' : false}
                    onCheckedChange={(value) => toggleAllPage(value === true)}
                    aria-label="Выбрать все на странице"
                  />
                </TableHead>
              ) : null}
              {columns.map((column, index) => (
                <SortableHead
                  key={column.id}
                  column={column.id}
                  label={column.label}
                  className={column.className}
                  buttonClassName={cn(
                    !selectable && index === 0 && 'pl-4',
                    index === columns.length - 1 && 'pr-4',
                  )}
                  sort={sort}
                  direction={direction}
                  onSort={onSort}
                />
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((order, index) => {
              const checked = selectedIds.includes(order.id)
              const highlighted = checked || order.id === openedOrderId
              const isLast = index === data.length - 1
              const cell = (position: 'first' | 'middle' | 'last', extra?: string) =>
                cn(
                  cellClass,
                  isLast && 'border-b-0',
                  highlighted && selectedCellClass,
                  highlighted && position === 'first' && selectedFirstCellClass,
                  highlighted && position === 'last' && selectedLastCellClass,
                  extra,
                )

              return (
                <TableRow
                  key={order.id}
                  data-state={highlighted ? 'selected' : undefined}
                  className="cursor-pointer border-0 hover:bg-transparent data-[state=selected]:bg-transparent [&:hover>td:not([data-hl])]:bg-muted/50"
                  onClick={() => onOpenOrder(order.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onOpenOrder(order.id)
                    }
                  }}
                  tabIndex={0}
                >
                  {selectable ? (
                    <TableCell
                      data-hl={highlighted || undefined}
                      className={cell('first', 'w-10 px-2 text-center')}
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(value) => toggleOne(order.id, value === true)}
                        aria-label={`Выбрать заказ ${order.number}`}
                      />
                    </TableCell>
                  ) : null}
                  <TableCell
                    data-hl={highlighted || undefined}
                    className={cell(selectable ? 'middle' : 'first', !selectable ? 'pl-4' : undefined)}
                  >
                    <TwoLine
                      primary={<span className="font-semibold text-primary">{order.number}</span>}
                      secondary={formatDateTime(order.createdAt)}
                    />
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('middle', 'overflow-hidden')}>
                    <div
                      className="-ml-1.5 min-w-0 max-w-full"
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                    >
                      <OrderStatusMenu
                        orderId={order.id}
                        statusCode={order.statusCode}
                        statusName={order.statusName}
                        compact
                      />
                    </div>
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('middle', 'overflow-hidden')}>
                    <TwoLine
                      primary={order.deviceLabel || '—'}
                      secondary={deviceSerialLine(order.serialNumber) || undefined}
                    />
                  </TableCell>
                  {rights.seeCustomer ? (
                    <TableCell data-hl={highlighted || undefined} className={cell('middle', 'overflow-hidden')}>
                      <span
                        className="block truncate font-medium text-primary"
                        title={order.customerName}
                      >
                        {order.customerName}
                      </span>
                    </TableCell>
                  ) : null}
                  <TableCell
                    data-hl={highlighted || undefined}
                    className={cell(rights.seePrices ? 'middle' : 'last', 'overflow-hidden')}
                  >
                    {order.responsibleName ? (
                      <span className="block truncate" title={order.responsibleName}>
                        {order.responsibleName}
                      </span>
                    ) : (
                      <span className="block truncate text-[#B45309]">Не назначен</span>
                    )}
                  </TableCell>
                  {rights.seePrices ? (
                    <TableCell
                      data-hl={highlighted || undefined}
                      className={cell('last', 'pr-4 text-right whitespace-nowrap tabular-nums')}
                    >
                      <span className={cn(order.totalAmount === 0 ? 'text-[#6C757D]' : 'font-medium')}>
                        {formatMoney(order.totalAmount)} ₽
                      </span>
                    </TableCell>
                  ) : null}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Всего — {formatInteger(total)}</p>
        {onPageSizeChange ? (
          <ListPagination
            page={page}
            pageCount={pageCount}
            onPageChange={onPageChange}
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            className="justify-end sm:ml-auto"
          />
        ) : pageCount > 1 ? (
          <Pagination className="mx-0 w-auto justify-start sm:justify-end">
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  href="#"
                  onClick={(event) => {
                    event.preventDefault()
                    onPageChange(Math.max(1, page - 1))
                  }}
                  aria-disabled={page <= 1}
                />
              </PaginationItem>
              <PaginationItem>
                <span className="px-3 text-sm text-muted-foreground">
                  {page} из {pageCount}
                </span>
              </PaginationItem>
              <PaginationItem>
                <PaginationNext
                  href="#"
                  onClick={(event) => {
                    event.preventDefault()
                    onPageChange(Math.min(pageCount, page + 1))
                  }}
                  aria-disabled={page >= pageCount}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        ) : null}
      </div>
    </div>
  )
}

function SortableHead({
  column,
  label,
  className,
  buttonClassName,
  sort,
  direction,
  onSort,
}: {
  column: OrderSortColumn
  label: string
  className?: string
  buttonClassName?: string
  sort: OrderSortColumn
  direction: 'asc' | 'desc'
  onSort: (column: OrderSortColumn) => void
}) {
  const active = sort === column

  return (
    <TableHead
      aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(
        'h-11 border-b p-0 text-[13px] font-semibold text-muted-foreground',
        active && 'text-foreground',
        className,
      )}
    >
      <button
        type="button"
        aria-label={`Сортировать по колонке ${label}`}
        className={cn(
          'group/sort flex h-11 w-full items-center gap-1 px-3 text-left hover:text-foreground',
          column === 'total' && 'justify-end',
          buttonClassName,
        )}
        onClick={() => onSort(column)}
      >
        <span className="min-w-0 truncate">{label}</span>
        {active ? (
          direction === 'asc' ? (
            <ArrowUp className="size-3.5 shrink-0" />
          ) : (
            <ArrowDown className="size-3.5 shrink-0" />
          )
        ) : (
          <ArrowUpDown className="size-3.5 shrink-0 text-muted-foreground/60 opacity-0 transition-opacity group-hover/sort:opacity-100" />
        )}
      </button>
    </TableHead>
  )
}

function OrderListCard({
  order,
  selected,
  selectable,
  onToggle,
  onOpen,
}: {
  order: OrderListItem
  selected: boolean
  selectable: boolean
  onToggle: (checked: boolean) => void
  onOpen: () => void
}) {
  const rights = useOrderRights()
  const serial = deviceSerialLine(order.serialNumber)

  return (
    <article
      className={cn(
        'flex cursor-pointer gap-2.5 rounded-lg border bg-card px-3 py-2.5 shadow-xs transition-colors',
        'hover:bg-accent/40',
        selected && 'border-primary/40 bg-primary/5',
      )}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
      role="link"
      tabIndex={0}
    >
      {selectable ? (
        <div
          className="flex shrink-0 items-start pt-0.5"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <Checkbox
            checked={selected}
            onCheckedChange={(value) => onToggle(value === true)}
            aria-label={`Выбрать заказ ${order.number}`}
          />
        </div>
      ) : null}

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-primary">{order.number}</p>
            <p className="truncate text-xs text-muted-foreground tabular-nums">
              {formatDateTime(order.createdAt)}
            </p>
          </div>
          {rights.seePrices ? (
            <p className="shrink-0 text-sm font-medium tabular-nums">{formatMoney(order.totalAmount)} ₽</p>
          ) : null}
        </div>

        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className="-ml-1 min-w-0 flex-1"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <OrderStatusMenu
              orderId={order.id}
              statusCode={order.statusCode}
              statusName={order.statusName}
              compact
            />
          </div>
          <OrderDeadlineHint order={order} className="shrink-0" />
        </div>

        <div className="min-w-0 space-y-0.5 text-xs">
          {rights.seeCustomer ? (
            <p className="truncate font-medium text-primary" title={order.customerName}>
              {order.customerName || '—'}
            </p>
          ) : null}
          <p className="truncate text-muted-foreground" title={order.deviceLabel || undefined}>
            {order.deviceLabel || '—'}
            {serial ? ` · ${serial}` : ''}
          </p>
          <p className={cn('truncate', order.responsibleName ? 'text-muted-foreground' : 'text-[#B45309]')}>
            {order.responsibleName || 'Не назначен'}
          </p>
        </div>
      </div>
    </article>
  )
}

function TwoLine({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col justify-center gap-0.5">
      <div className="truncate leading-5">{primary}</div>
      {secondary ? (
        <div className="truncate text-xs leading-4 text-muted-foreground tabular-nums">{secondary}</div>
      ) : null}
    </div>
  )
}
