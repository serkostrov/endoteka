import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { ListPagination } from '@/components/shared/ListPagination'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { deviceSerialLine } from '@/features/devices/classification'
import { OrderStatusBadge } from '@/features/orders/components/OrderBadges'
import { formatDateTime } from '@/lib/utils/date'
import { formatInteger } from '@/lib/utils/number'
import { cn } from '@/lib/utils'
import { useSearchParams } from 'react-router-dom'

import type { AssemblyListItem } from '../services/assembly-service'
import { AssemblyCompletenessBar } from './AssemblyCompletenessBar'

const cellClass = 'min-w-0 px-3 py-3 align-middle whitespace-normal border-b border-border/70'
const headClass = 'h-11 border-b px-3 text-[13px] font-semibold text-muted-foreground'

type AssemblyListTableProps = {
  data: AssemblyListItem[]
  total: number
  page: number
  pageSize: number
  tab?: 'active' | 'done'
  isLoading?: boolean
  error?: string | null
  onRetry?: () => void
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  onOpenAssembly: (orderId: string) => void
}

export function AssemblyListTable({
  data,
  total,
  page,
  pageSize,
  tab = 'active',
  isLoading = false,
  error,
  onRetry,
  onPageChange,
  onPageSizeChange,
  onOpenAssembly,
}: AssemblyListTableProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const [searchParams] = useSearchParams()
  const openedId = searchParams.get('assembly')

  if (error) {
    return <ErrorState description={error} onRetry={onRetry} />
  }

  if (isLoading) {
    return (
      <div className="space-y-2 overflow-hidden rounded-xl bg-card p-3 shadow-[0_1px_2px_rgba(33,37,41,.06)]" aria-busy="true">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
      </div>
    )
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={tab === 'done' ? 'Нет выполненных сборок' : 'Нет заказов в сборке'}
        description={
          tab === 'done'
            ? 'Сюда попадут заказы с комплектностью 100%.'
            : 'Заказы со статусом «В ремонт» появятся здесь, пока комплектность меньше 100%.'
        }
      />
    )
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl bg-card px-1.5 pb-1.5 shadow-[0_1px_2px_rgba(33,37,41,.06)]">
        <Table className="table-fixed border-separate border-spacing-0">
          <TableHeader className="bg-transparent">
            <TableRow className="hover:bg-transparent">
              <TableHead className={headClass + ' w-40 pl-4'}>Заказ</TableHead>
              <TableHead className={headClass + ' w-44'}>Статус</TableHead>
              <TableHead className={headClass}>Изделие</TableHead>
              <TableHead className={headClass + ' w-64'}>Клиент</TableHead>
              <TableHead className={headClass + ' w-52 pr-4'}>Комплектность</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((item, index) => {
              const serial = deviceSerialLine(item.serialNumber)
              const highlighted = item.id === openedId
              const isLast = index === data.length - 1
              const cell = (position: 'first' | 'middle' | 'last', extra?: string) =>
                cn(
                  cellClass,
                  isLast && 'border-b-0',
                  highlighted && 'bg-[#E7F0FB] shadow-[inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0] border-b-transparent',
                  highlighted && position === 'first' &&
                    'rounded-l-[10px] shadow-[inset_1px_0_0_#BCD3F0,inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0]',
                  highlighted && position === 'last' &&
                    'rounded-r-[10px] shadow-[inset_-1px_0_0_#BCD3F0,inset_0_1px_0_#BCD3F0,inset_0_-1px_0_#BCD3F0]',
                  extra,
                )
              return (
                <TableRow
                  key={item.id}
                  data-state={highlighted ? 'selected' : undefined}
                  className="cursor-pointer border-0 hover:bg-transparent data-[state=selected]:bg-transparent [&:hover>td:not([data-hl])]:bg-muted/50"
                  onClick={() => onOpenAssembly(item.id)}
                >
                  <TableCell data-hl={highlighted || undefined} className={cell('first', 'pl-4')}>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-primary">{item.number}</p>
                      <p className="truncate text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                    </div>
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('middle', 'overflow-hidden')}>
                    {item.statusName ? (
                      <OrderStatusBadge code={item.statusCode} name={item.statusName} className="max-w-full" />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('middle')}>
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{item.deviceLabel || '—'}</p>
                      {serial ? <p className="truncate text-xs text-muted-foreground">{serial}</p> : null}
                    </div>
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('middle')}>
                    <p className="truncate font-medium text-primary" title={item.customerName}>
                      {item.customerName || '—'}
                    </p>
                  </TableCell>
                  <TableCell data-hl={highlighted || undefined} className={cell('last', 'pr-4')}>
                    <AssemblyCompletenessBar pct={item.completenessPct} />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Всего — {formatInteger(total)}</p>
        <ListPagination
          page={page}
          pageCount={pageCount}
          onPageChange={onPageChange}
          pageSize={pageSize}
          onPageSizeChange={onPageSizeChange}
          className="justify-end sm:ml-auto"
        />
      </div>
    </div>
  )
}
