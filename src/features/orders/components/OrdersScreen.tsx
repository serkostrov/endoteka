import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ChartColumn, ListOrdered, Plus } from 'lucide-react'

import { ErrorState } from '@/components/shared/ErrorState'
import { FilterBar } from '@/components/shared/FilterBar'
import { activeFilterControlClass } from '@/components/shared/active-filter-style'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageHeader } from '@/components/shared/PageHeader'
import { SearchInput } from '@/components/shared/SearchInput'
import { SegmentedFilter } from '@/components/shared/SegmentedFilter'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth, useHasPermission } from '@/features/auth'
import { useCustomerCard, useCustomers } from '@/features/customers/hooks/use-customers'
import { useReferenceItemsBySetCode } from '@/features/references/hooks/use-references'
import {
  referenceIdsWithSameName,
  resolveReferenceOptionId,
  uniqueReferenceItemsByName,
} from '@/features/references/services/references-service'
import { useActiveEmployees } from '@/features/users/hooks/use-users'
import { CUSTOMER_SEARCH_DEBOUNCE_MS } from '@/lib/constants/customers'
import {
  deadlineStateLabels,
  isDeadlineState,
  ORDER_BOARD_PAGE_SIZE,
  ORDER_SEARCH_DEBOUNCE_MS,
  type DeadlineState,
} from '@/lib/constants/orders'
import { Permission } from '@/lib/constants/permissions'
import { routes } from '@/lib/constants/routes'
import { ReferenceSetCode } from '@/lib/constants/references'
import { getErrorMessage } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { usePageSize } from '@/hooks/use-page-size'
import { cn } from '@/lib/utils'

import { CreateOrderDialog } from './CreateOrderDialog'
import { OrderBulkActions } from './OrderBulkActions'
import { OrderDetailSheet } from './OrderDetailScreen'
import { OrderKanbanBoard } from './OrderKanbanBoard'
import { OrderListTable } from './OrderListTable'
import { OrderStatusMultiFilter } from './OrderStatusMultiFilter'
import { OrdersViewSwitcher, type OrdersViewMode } from './OrdersViewSwitcher'
import { useOrders, useOrderStatusCatalog } from '../hooks/use-orders'
import type { OrderSortColumn } from '../services/orders-service'

const LIST_SORT_COLUMNS = [
  'number',
  'deadline',
  'status',
  'responsible',
  'device',
  'client',
  'total',
] as const satisfies readonly OrderSortColumn[]

const DEFAULT_LIST_SORT: OrderSortColumn = 'number'
const DEFAULT_LIST_DIR = 'desc' as const
const CUSTOMER_FILTER_PAGE_SIZE = 50

function parsePage(value: string | null) {
  if (!value) {
    return 1
  }
  const page = Number.parseInt(value, 10)
  return Number.isInteger(page) && page > 0 ? page : 1
}

function parseListSort(value: string | null): OrderSortColumn {
  return LIST_SORT_COLUMNS.includes(value as (typeof LIST_SORT_COLUMNS)[number])
    ? (value as OrderSortColumn)
    : DEFAULT_LIST_SORT
}

function parseListDir(value: string | null): 'asc' | 'desc' {
  return value === 'desc' || value === 'asc' ? value : DEFAULT_LIST_DIR
}

function parseDeadlineState(value: string | null): DeadlineState | 'all' {
  return value && isDeadlineState(value) ? value : 'all'
}

/** Коды статусов из URL: `status=a,b` или одиночный `status=a`. Пусто / `all` — все. */
function parseStatusCodes(value: string | null): string[] {
  if (!value || value === 'all') {
    return []
  }
  return [
    ...new Set(
      value
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0 && item !== 'all'),
    ),
  ]
}

const PRESET_FILTER_CLEAR = { attention: null, active: null, deadline: null } as const

export function OrdersScreen() {
  const { user } = useAuth()
  const canCreate = useHasPermission(Permission.OrdersCreate)
  // Отчёт по ремонтам — по своему праву (по решению владельца — только Руководитель).
  const canSeeRepairReport = useHasPermission(Permission.OrdersRepairReport)
  const [searchParams, setSearchParams] = useSearchParams()
  const [search, setSearch] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const debouncedSearch = useDebouncedValue(search, ORDER_SEARCH_DEBOUNCE_MS)
  const [pageSize, setPageSize] = usePageSize()

  const view: OrdersViewMode = searchParams.get('view') === 'kanban' ? 'kanban' : 'list'
  const isList = view === 'list'
  const page = parsePage(searchParams.get('page'))
  const listSort = parseListSort(searchParams.get('sort'))
  const listDir = parseListDir(searchParams.get('dir'))
  const responsibleParam = searchParams.get('responsible') ?? 'all'
  const attentionOnly = searchParams.get('attention') === '1'
  const activeOnly = searchParams.get('active') === '1' && !attentionOnly
  const deadlineState = parseDeadlineState(searchParams.get('deadline'))
  const statusCodes = parseStatusCodes(searchParams.get('status'))
  const customerId = searchParams.get('customer') ?? 'all'
  const groupId = searchParams.get('group') ?? 'all'
  const brandId = searchParams.get('brand') ?? 'all'
  const modelId = searchParams.get('model') ?? 'all'

  const employees = useActiveEmployees()
  const catalogQuery = useOrderStatusCatalog()
  const [customerFilterQuery, setCustomerFilterQuery] = useState('')
  const debouncedCustomerFilter = useDebouncedValue(
    customerFilterQuery.trim(),
    CUSTOMER_SEARCH_DEBOUNCE_MS,
  )
  const canSeeCustomers = useHasPermission(Permission.CustomersRead)
  const customersQuery = useCustomers(
    debouncedCustomerFilter,
    1,
    CUSTOMER_FILTER_PAGE_SIZE,
    undefined,
    canSeeCustomers,
  )
  const selectedCustomerQuery = useCustomerCard(customerId !== 'all' ? customerId : undefined)
  const customerOptions = useMemo(() => {
    const items = customersQuery.data?.items ?? []
    const selected = selectedCustomerQuery.data?.customer
    if (!selected || items.some((row) => row.id === selected.id)) {
      return items
    }
    return [selected, ...items]
  }, [customersQuery.data?.items, selectedCustomerQuery.data?.customer])
  const customerSearchEmpty =
    Boolean(debouncedCustomerFilter) &&
    !customersQuery.isFetching &&
    (customersQuery.data?.items.length ?? 0) === 0
  const groupsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceGroups)
  const brandsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceBrands)
  const modelsQuery = useReferenceItemsBySetCode(ReferenceSetCode.DeviceModels)

  const responsibleId = responsibleParam === 'me' ? (user?.id ?? '') : responsibleParam
  const filtersReady =
    (responsibleParam !== 'me' || Boolean(user?.id)) &&
    !(isList && statusCodes.length > 0 && catalogQuery.isLoading)
  const responsibleSelectValue = responsibleParam === 'me' ? (user?.id ?? 'me') : responsibleParam
  const statusIds = useMemo(() => {
    if (statusCodes.length === 0 || !catalogQuery.data) {
      return [] as string[]
    }
    const byCode = new Map(catalogQuery.data.map((item) => [item.code, item.id]))
    return statusCodes.flatMap((code) => {
      const id = byCode.get(code)
      return id ? [id] : []
    })
  }, [statusCodes, catalogQuery.data])

  const brandOptions = useMemo(() => {
    const items = (brandsQuery.data ?? []).filter((item) => item.isActive)
    const scoped = groupId === 'all' ? items : items.filter((item) => item.parentId === groupId)
    return uniqueReferenceItemsByName(scoped)
  }, [brandsQuery.data, groupId])

  const matchedBrandIds = useMemo(() => {
    if (brandId === 'all') {
      return [] as string[]
    }
    const items = (brandsQuery.data ?? []).filter((item) => item.isActive)
    return referenceIdsWithSameName(items, brandId, (item) =>
      groupId === 'all' ? true : item.parentId === groupId,
    )
  }, [brandId, brandsQuery.data, groupId])

  const modelOptions = useMemo(() => {
    const items = (modelsQuery.data ?? []).filter((item) => item.isActive)
    if (brandId !== 'all') {
      const brandIdSet = new Set(matchedBrandIds)
      return uniqueReferenceItemsByName(
        items.filter((item) => item.parentId && brandIdSet.has(item.parentId)),
      )
    }
    if (groupId !== 'all') {
      const brandsInGroup = new Set(
        (brandsQuery.data ?? [])
          .filter((item) => item.isActive && item.parentId === groupId)
          .map((item) => item.id),
      )
      return uniqueReferenceItemsByName(
        items.filter((item) => item.parentId && brandsInGroup.has(item.parentId)),
      )
    }
    return uniqueReferenceItemsByName(items)
  }, [modelsQuery.data, brandId, matchedBrandIds, groupId, brandsQuery.data])

  const matchedModelIds = useMemo(() => {
    if (modelId === 'all') {
      return [] as string[]
    }
    const items = (modelsQuery.data ?? []).filter((item) => item.isActive)
    return referenceIdsWithSameName(items, modelId, (item) => {
      if (brandId !== 'all') {
        return Boolean(item.parentId && matchedBrandIds.includes(item.parentId))
      }
      if (groupId !== 'all') {
        const parentBrand = (brandsQuery.data ?? []).find((brand) => brand.id === item.parentId)
        return parentBrand?.parentId === groupId
      }
      return true
    })
  }, [modelId, modelsQuery.data, brandId, matchedBrandIds, groupId, brandsQuery.data])

  const brandSelectValue = resolveReferenceOptionId(brandOptions, brandId, brandsQuery.data ?? [])
  const modelSelectValue = resolveReferenceOptionId(modelOptions, modelId, modelsQuery.data ?? [])

  const hasSearch = debouncedSearch.trim().length > 0
  const ordersQuery = useOrders(
    {
      search: debouncedSearch,
      statusIds: hasSearch ? [] : statusIds,
      responsibleId: hasSearch ? 'all' : responsibleId || 'all',
      deadlineState: hasSearch ? 'all' : deadlineState,
      customerId: hasSearch ? 'all' : customerId,
      groupId: hasSearch ? 'all' : groupId,
      brandId: hasSearch ? 'all' : brandId,
      brandIds: hasSearch || brandId === 'all' ? undefined : matchedBrandIds,
      modelId: hasSearch ? 'all' : modelId,
      modelIds: hasSearch || modelId === 'all' ? undefined : matchedModelIds,
      activeOnly: hasSearch ? false : activeOnly && statusCodes.length === 0,
      attentionOnly: hasSearch ? false : attentionOnly,
      sort: isList ? listSort : 'updated',
      direction: isList ? listDir : 'desc',
      page: isList ? page : 1,
      pageSize: isList ? pageSize : ORDER_BOARD_PAGE_SIZE,
    },
    filtersReady,
  )

  const items = ordersQuery.data?.items ?? []
  const total = ordersQuery.data?.total ?? 0
  const listBlockedByBoardPlaceholder =
    isList && ordersQuery.isPlaceholderData && (ordersQuery.data?.items.length ?? 0) > pageSize

  // Выбор держим между страницами и фильтрами; сбрасываем только при смене вида (список ↔ доска).
  const selectionViewKey = isList ? 'list' : 'board'
  const [seenSelectionViewKey, setSeenSelectionViewKey] = useState(selectionViewKey)
  if (seenSelectionViewKey !== selectionViewKey) {
    setSeenSelectionViewKey(selectionViewKey)
    setSelectedIds([])
  }

  const createOpen = canCreate && searchParams.get('new') === '1'

  function handlePageSizeChange(size: number) {
    setPageSize(size)
    patchFilters({ page: null })
  }

  function patchFilters(patch: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === 'all') {
        next.delete(key)
      } else {
        next.set(key, value)
      }
    }
    if (!('page' in patch)) {
      next.delete('page')
    }
    setSearchParams(next, { replace: true })
  }

  const assignmentFilter = responsibleParam === 'me' ? 'me' : 'all'

  function setAssignmentFilter(next: 'all' | 'me') {
    patchFilters({ responsible: next, ...PRESET_FILTER_CLEAR })
  }

  function setView(next: OrdersViewMode) {
    patchFilters({ view: next === 'list' ? null : 'kanban' })
  }

  function handleListSort(column: OrderSortColumn) {
    const nextDir = listSort === column ? (listDir === 'asc' ? 'desc' : 'asc') : 'desc'
    const isDefault = column === DEFAULT_LIST_SORT && nextDir === DEFAULT_LIST_DIR
    patchFilters({
      sort: isDefault ? null : column,
      dir: isDefault ? null : nextDir,
    })
  }

  function openOrder(orderId: string) {
    const next = new URLSearchParams(searchParams)
    next.set('order', orderId)
    next.delete('new')
    setSearchParams(next, { replace: true })
  }

  function setCreateOpen(open: boolean) {
    const next = new URLSearchParams(searchParams)
    if (open) {
      next.set('new', '1')
      next.delete('order')
    } else {
      next.delete('new')
    }
    setSearchParams(next, { replace: true })
  }

  function setGroupFilter(next: string) {
    const activeBrands = (brandsQuery.data ?? []).filter((item) => item.isActive)
    const brandStillValid =
      brandId === 'all' ||
      next === 'all' ||
      referenceIdsWithSameName(activeBrands, brandId, (item) => item.parentId === next).length > 0
    const nextBrand = brandStillValid ? brandId : 'all'
    const nextBrandIds =
      nextBrand === 'all'
        ? []
        : referenceIdsWithSameName(activeBrands, nextBrand, (item) =>
            next === 'all' ? true : item.parentId === next,
          )
    const modelStillValid =
      nextBrand === 'all'
        ? modelId === 'all' ||
          (modelsQuery.data ?? []).some((item) => {
            if (item.id !== modelId || !item.parentId) {
              return false
            }
            if (next === 'all') {
              return true
            }
            const parentBrand = (brandsQuery.data ?? []).find((brand) => brand.id === item.parentId)
            return parentBrand?.parentId === next
          })
        : modelId === 'all' ||
          (modelsQuery.data ?? []).some(
            (item) => item.id === modelId && item.parentId && nextBrandIds.includes(item.parentId),
          )
    patchFilters({
      group: next,
      brand: nextBrand === 'all' ? null : nextBrand,
      model: modelStillValid ? (modelId === 'all' ? null : modelId) : null,
      ...PRESET_FILTER_CLEAR,
    })
  }

  function setBrandFilter(next: string) {
    const nextBrandIds =
      next === 'all'
        ? []
        : referenceIdsWithSameName(
            (brandsQuery.data ?? []).filter((item) => item.isActive),
            next,
            (item) => (groupId === 'all' ? true : item.parentId === groupId),
          )
    const modelStillValid =
      next === 'all' ||
      modelId === 'all' ||
      (modelsQuery.data ?? []).some(
        (item) => item.id === modelId && item.parentId && nextBrandIds.includes(item.parentId),
      )
    patchFilters({
      brand: next,
      model: modelStillValid ? (modelId === 'all' ? null : modelId) : null,
      ...PRESET_FILTER_CLEAR,
    })
  }

  const statusOptions = (catalogQuery.data ?? []).filter((item) => item.isActive)
  const hasPresetFilter = attentionOnly || activeOnly || deadlineState !== 'all'
  const presetLabel = attentionOnly
    ? 'Требуют внимания'
    : activeOnly
      ? 'Только активные'
      : deadlineState !== 'all'
        ? deadlineStateLabels[deadlineState]
        : null

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-col gap-2">
      <PageHeader
        title="Заказы"
        titleExtra={<OrdersViewSwitcher value={view} onChange={setView} />}
        actions={
          <div className="hidden items-center gap-1.5 sm:flex">
            <Button asChild type="button" variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[13px]">
              <Link to={routes.repairQueue}>
                <ListOrdered className="size-4" aria-hidden="true" />
                Очередь ремонта
              </Link>
            </Button>
            {canSeeRepairReport ? (
              <Button asChild type="button" variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-[13px]">
                <Link to={routes.repairReport}>
                  <ChartColumn className="size-4" aria-hidden="true" />
                  Отчёт по ремонтам
                </Link>
              </Button>
            ) : null}
          </div>
        }
        description={
          isList
            ? 'Все ремонтные заказы в виде таблицы.'
            : 'Заказы на доске по этапам ремонта.'
        }
      />

      <div className="space-y-2">
        <FilterBar className="flex-nowrap">
          <div className="hidden items-center gap-2 sm:flex">
            <SegmentedFilter
              aria-label="Назначение"
              value={assignmentFilter}
              inactiveValues={['all']}
              options={[
                { value: 'all', label: 'Все' },
                { value: 'me', label: 'Мне' },
              ]}
              onChange={setAssignmentFilter}
            />
            {hasPresetFilter ? (
              <Button type="button" onClick={() => patchFilters({ ...PRESET_FILTER_CLEAR })}>
                {presetLabel}
                <span className="opacity-80">Сбросить</span>
              </Button>
            ) : null}
          </div>
          <SearchInput
            value={search}
            onChange={(next) => {
              setSearch(next)
              if (searchParams.has('page')) {
                patchFilters({ page: null })
              }
            }}
            label="Поиск заказов"
            placeholder="Номер, клиент или серийный номер"
            className={cn(
              'min-w-0 max-w-none flex-1 sm:min-w-[12rem]',
              search.trim().length > 0 &&
                '[&_input]:border-primary [&_input]:bg-primary/5 [&_input]:ring-[3px] [&_input]:ring-primary/20 [&_svg]:text-primary',
            )}
          />
          {canCreate ? (
            <Button
              type="button"
              size="icon"
              className="shrink-0 sm:h-9 sm:w-auto sm:px-4 sm:has-[>svg]:px-3"
              aria-label="Новый заказ"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="size-5 sm:hidden" />
              <span className="hidden sm:inline">Новый заказ</span>
            </Button>
          ) : null}
        </FilterBar>

        <FilterBar className="flex-nowrap [&_[data-slot=select-trigger]]:min-w-[9.5rem] [&_[data-slot=select-trigger]]:shrink-0 sm:[&_[data-slot=select-trigger]]:min-w-0 sm:[&_[data-slot=select-trigger]]:w-auto sm:[&_[data-slot=select-trigger]]:flex-1 sm:[&_[data-slot=select-trigger]]:shrink">
          <div className="flex shrink-0 items-center gap-2 sm:hidden">
            <SegmentedFilter
              aria-label="Назначение"
              value={assignmentFilter}
              inactiveValues={['all']}
              options={[
                { value: 'all', label: 'Все' },
                { value: 'me', label: 'Мне' },
              ]}
              onChange={setAssignmentFilter}
            />
            {hasPresetFilter ? (
              <Button type="button" onClick={() => patchFilters({ ...PRESET_FILTER_CLEAR })}>
                {presetLabel}
                <span className="opacity-80">Сбросить</span>
              </Button>
            ) : null}
          </div>
          <Select
            value={responsibleSelectValue}
            onValueChange={(value) => {
              const next = value === user?.id ? 'me' : value
              patchFilters({ responsible: next, ...PRESET_FILTER_CLEAR })
            }}
          >
            <SelectTrigger
              aria-label="Фильтр по ответственному"
              className={activeFilterControlClass(responsibleParam !== 'all', 'w-auto min-w-0')}
              onClear={
                responsibleParam !== 'all'
                  ? () => patchFilters({ responsible: null, ...PRESET_FILTER_CLEAR })
                  : undefined
              }
              clearLabel="Сбросить фильтр по ответственному"
            >
              <SelectValue placeholder="Ответственный" />
            </SelectTrigger>
            <SelectContent searchable>
              <SelectItem value="all">Все ответственные</SelectItem>
              <SelectItem value="unassigned">Без ответственного</SelectItem>
              {(employees.data ?? []).map((employee) => (
                <SelectItem key={employee.id} value={employee.id}>
                  {employee.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <OrderStatusMultiFilter
            options={statusOptions}
            value={statusCodes}
            loading={catalogQuery.isLoading}
            onChange={(codes) =>
              patchFilters({
                status: codes.length > 0 ? codes.join(',') : null,
                ...PRESET_FILTER_CLEAR,
              })
            }
          />

          {canSeeCustomers ? (
            <Select
              value={customerId}
              onValueChange={(value) => patchFilters({ customer: value, ...PRESET_FILTER_CLEAR })}
            >
              <SelectTrigger
                aria-label="Фильтр по клиенту"
                className={activeFilterControlClass(customerId !== 'all', 'w-auto min-w-0')}
                onClear={
                  customerId !== 'all'
                    ? () => patchFilters({ customer: null, ...PRESET_FILTER_CLEAR })
                    : undefined
                }
                clearLabel="Сбросить фильтр по клиенту"
              >
                <SelectValue placeholder="Клиент" />
              </SelectTrigger>
              <SelectContent
                searchable
                searchPlaceholder="Имя, телефон или ИНН"
                filterLocally={false}
                onSearchChange={setCustomerFilterQuery}
                searchEmpty={customerSearchEmpty}
              >
                <SelectItem value="all">Все клиенты</SelectItem>
                {customerOptions.map((customer) => (
                  <SelectItem key={customer.id} value={customer.id}>
                    {customer.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Select value={groupId} onValueChange={setGroupFilter}>
            <SelectTrigger
              aria-label="Фильтр по группе прибора"
              className={activeFilterControlClass(groupId !== 'all', 'w-auto min-w-0')}
              onClear={groupId !== 'all' ? () => setGroupFilter('all') : undefined}
              clearLabel="Сбросить фильтр по группе"
            >
              <SelectValue placeholder="Группа" />
            </SelectTrigger>
            <SelectContent searchable>
              <SelectItem value="all">Все группы</SelectItem>
              {(groupsQuery.data ?? [])
                .filter((item) => item.isActive)
                .map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>

          <Select
            value={brandSelectValue}
            onValueChange={setBrandFilter}
            disabled={groupId !== 'all' && brandOptions.length === 0}
          >
            <SelectTrigger
              aria-label="Фильтр по бренду"
              className={activeFilterControlClass(brandId !== 'all', 'w-auto min-w-0')}
              onClear={brandId !== 'all' ? () => setBrandFilter('all') : undefined}
              clearLabel="Сбросить фильтр по бренду"
            >
              <SelectValue placeholder="Бренд" />
            </SelectTrigger>
            <SelectContent searchable>
              <SelectItem value="all">Все бренды</SelectItem>
              {brandOptions.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={modelSelectValue}
            onValueChange={(value) => patchFilters({ model: value, ...PRESET_FILTER_CLEAR })}
            disabled={brandId !== 'all' && modelOptions.length === 0}
          >
            <SelectTrigger
              aria-label="Фильтр по модели"
              className={activeFilterControlClass(modelId !== 'all', 'w-auto min-w-0')}
              onClear={
                modelId !== 'all'
                  ? () => patchFilters({ model: null, ...PRESET_FILTER_CLEAR })
                  : undefined
              }
              clearLabel="Сбросить фильтр по модели"
            >
              <SelectValue placeholder="Модель" />
            </SelectTrigger>
            <SelectContent searchable>
              <SelectItem value="all">Все модели</SelectItem>
              {modelOptions.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FilterBar>
      </div>

      {isList && selectedIds.length > 0 ? (
        <OrderBulkActions selectedIds={selectedIds} onClear={() => setSelectedIds([])} />
      ) : null}

      {isList ? (
        <OrderListTable
          data={items}
          total={total}
          page={page}
          pageSize={pageSize}
          sort={listSort}
          direction={listDir}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          isLoading={ordersQuery.isLoading || !filtersReady || listBlockedByBoardPlaceholder}
          error={ordersQuery.error ? getErrorMessage(ordersQuery.error) : null}
          onRetry={() => void ordersQuery.refetch()}
          onPageChange={(next) => patchFilters({ page: next <= 1 ? null : String(next) })}
          onPageSizeChange={handlePageSizeChange}
          onSort={handleListSort}
          onOpenOrder={openOrder}
        />
      ) : ordersQuery.isLoading || !filtersReady ? (
        <LoadingState label="Загрузка доски заказов" />
      ) : ordersQuery.error ? (
        <ErrorState description={getErrorMessage(ordersQuery.error)} />
      ) : (
        <>
          {total > ORDER_BOARD_PAGE_SIZE ? (
            <p className="text-sm text-muted-foreground">
              Показаны последние {ORDER_BOARD_PAGE_SIZE} из {total}. Уточните поиск или фильтр.
            </p>
          ) : null}
          <OrderKanbanBoard orders={items} onOpenOrder={openOrder} />
        </>
      )}

      {canCreate ? <CreateOrderDialog open={createOpen} onOpenChange={setCreateOpen} /> : null}
      <OrderDetailSheet
        orderId={searchParams.get('order')}
        open={Boolean(searchParams.get('order'))}
        onOpenChange={(open) => {
          const next = new URLSearchParams(searchParams)
          if (!open) {
            next.delete('order')
            setSearchParams(next, { replace: true })
          }
        }}
      />
      {/* Место под панель выбранных заказов внизу, чтобы она не закрывала последние строки. */}
      {isList && selectedIds.length > 0 ? <div className="h-20 shrink-0" aria-hidden="true" /> : null}
    </div>
  )
}
