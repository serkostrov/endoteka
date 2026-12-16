import { Plus, X } from 'lucide-react'
import { useState } from 'react'

import { SearchInput } from '@/components/shared/SearchInput'
import { useOrders } from '@/features/orders/hooks/use-orders'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { deviceSerialLine } from '@/features/devices/classification'
import { TASK_SEARCH_DEBOUNCE_MS } from '@/lib/constants/tasks'
import { getErrorMessage } from '@/lib/errors'

import type { TaskOrderRef } from '../services/tasks-service'

type TaskOrdersPickerProps = {
  orders: TaskOrderRef[]
  onChange: (orders: TaskOrderRef[]) => void
}

/** Заказы задачи: можно выбрать несколько. Выбранные — списком с крестиком, ниже поиск. */
export function TaskOrdersPicker({ orders, onChange }: TaskOrdersPickerProps) {
  const [query, setQuery] = useState('')
  // Пока не выбран ни один заказ, поиск открыт; дальше — по кнопке «Ещё заказ».
  const [searching, setSearching] = useState(false)
  const searchOpen = orders.length === 0 || searching
  const debounced = useDebouncedValue(query, TASK_SEARCH_DEBOUNCE_MS)
  const ordersQuery = useOrders(
    {
      search: debounced,
      statusIds: [],
      responsibleId: 'all',
      deadlineState: 'all',
      customerId: 'all',
      groupId: 'all',
      brandId: 'all',
      modelId: 'all',
      activeOnly: false,
      attentionOnly: false,
      sort: 'updated',
      direction: 'desc',
      page: 1,
      pageSize: 20,
    },
    searchOpen,
  )
  // Уже выбранные в подсказках не показываем.
  const found = (ordersQuery.data?.items ?? []).filter((order) => !orders.some((item) => item.id === order.id))

  return (
    <div className="space-y-2">
      {orders.length > 0 ? (
        <ul className="divide-y rounded-md border bg-card">
          {orders.map((order) => (
            <li key={order.id} className="flex items-center gap-2 py-1.5 pr-1.5 pl-3">
              <span className="min-w-0 flex-1 truncate text-sm">
                <span className="font-semibold">{order.number}</span>
                {order.customerName ? <span className="text-muted-foreground"> · {order.customerName}</span> : null}
              </span>
              <button
                type="button"
                onClick={() => onChange(orders.filter((item) => item.id !== order.id))}
                className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-[#E9ECEF] hover:text-foreground"
                aria-label={`Убрать заказ ${order.number}`}
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {searchOpen ? (
        <>
          <SearchInput
            value={query}
            onChange={setQuery}
            className="max-w-none"
            label="Поиск заказа"
            placeholder="Номер, клиент или серийный номер"
          />
          {ordersQuery.error ? <p className="text-sm text-destructive">{getErrorMessage(ordersQuery.error)}</p> : null}
          {ordersQuery.data && found.length === 0 ? (
            <p className="text-sm text-muted-foreground">Заказы не найдены.</p>
          ) : null}
          {found.length > 0 ? (
            <ul className="max-h-64 divide-y overflow-y-auto rounded-md border bg-card">
              {found.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-accent"
                    onClick={() => {
                      onChange([...orders, { id: order.id, number: order.number, customerName: order.customerName }])
                      setQuery('')
                      setSearching(false)
                    }}
                  >
                    <span className="font-medium">{order.number}</span>
                    <span className="text-xs text-muted-foreground">
                      {order.customerName}
                      {order.deviceLabel ? ` ${order.deviceLabel}` : ''}
                      {order.serialNumber ? ` ${deviceSerialLine(order.serialNumber)}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setSearching(true)}
          className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Ещё заказ
        </button>
      )}
    </div>
  )
}
