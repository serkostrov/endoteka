import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Folder, FolderOpen, Search, X } from 'lucide-react'
import { toast } from 'sonner'

import { SearchCreateAction, SearchSuggestOverlay, SearchSuggestPanel } from '@/components/shared/SearchSuggestOverlay'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CreateItemDialog } from '@/features/inventory/components/CreateItemDialog'
import { InventoryItemCoverThumb } from '@/features/inventory/components/InventoryItemCoverThumb'
import {
  useInventoryBarcodeLookup,
  useInventoryStock,
} from '@/features/inventory/hooks/use-inventory'
import {
  findInventoryItemsByBarcode,
  type InventoryItem,
} from '@/features/inventory/services/inventory-service'
import { useHasPermission } from '@/features/auth'
import { useOrderRights } from '@/features/orders/hooks/use-order-rights'
import { useOrder, useUpdateOrder } from '@/features/orders/hooks/use-orders'
import { useActiveEmployees } from '@/features/users/hooks/use-users'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import {
  BARCODE_SCAN_IDLE_MS,
  INVENTORY_PICKER_PAGE_SIZE,
  INVENTORY_SEARCH_DEBOUNCE_MS,
  formatMoney,
  formatQuantity,
  isScanBarcode,
} from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { SERVICE_PICKER_PAGE_SIZE, SERVICE_SEARCH_DEBOUNCE_MS } from '@/lib/constants/services'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { CreateServiceTemplateDialog } from './CreateServiceTemplateDialog'
import { useOrderWorkCompositionDraft } from '../lib/order-work-composition-draft'
import { useServiceTemplates } from '../hooks/use-services'
import type { ServiceTemplate } from '../services/services-service'
import { searchFieldClass } from '@/components/shared/search-field-style'

type SuggestItem =
  | { kind: 'service'; id: string; template: ServiceTemplate }
  | { kind: 'product'; id: string; item: InventoryItem }

type ProductCategoryGroup = {
  id: string
  name: string
  items: InventoryItem[]
}

const MASTER_NONE = '__none__'
const DEBOUNCE_MS = Math.max(INVENTORY_SEARCH_DEBOUNCE_MS, SERVICE_SEARCH_DEBOUNCE_MS)
const FOLDER_SERVICES = 'services'
const FOLDER_PRODUCTS = 'products'

export function OrderWorkCompositionSearch({
  orderId,
  recommended = false,
}: {
  orderId: string
  /** Добавляем в рекомендованный ремонт: со склада ничего не списывается, поле «Мастер» не нужно. */
  recommended?: boolean
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const orderQuery = useOrder(orderId)
  const rights = useOrderRights(orderQuery.data)
  const mayWriteOff = useHasPermission(Permission.InventoryWriteOff)
  const mayReadStock = useHasPermission(Permission.InventoryRead)
  const canWriteOff = (recommended ? mayReadStock : mayWriteOff) && rights.canEditWork
  const canCreateItem = useHasPermission(Permission.InventoryReceive) && rights.canEditWork
  const canUpdateOrder = rights.canEditWork
  const updateOrder = useUpdateOrder(orderId)
  const employees = useActiveEmployees()
  const workDraft = useOrderWorkCompositionDraft()

  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    [FOLDER_PRODUCTS]: true,
    [FOLDER_SERVICES]: false,
  })
  const [createServiceOpen, setCreateServiceOpen] = useState(false)
  const [createItemOpen, setCreateItemOpen] = useState(false)
  const [createQuery, setCreateQuery] = useState('')
  const addInFlight = useRef(false)
  const idleRef = useRef(0)

  const debouncedSearch = useDebouncedValue(search, DEBOUNCE_MS)
  const term = debouncedSearch.trim()

  const servicesQuery = useServiceTemplates(debouncedSearch, 1, SERVICE_PICKER_PAGE_SIZE, true)
  const productsQuery = useInventoryStock(debouncedSearch, 1, INVENTORY_PICKER_PAGE_SIZE)
  const barcodeQuery = useInventoryBarcodeLookup(debouncedSearch)

  const order = orderQuery.data
  const masterId = order?.responsibleId ?? MASTER_NONE
  const masterName =
    employees.data?.find((employee) => employee.id === order?.responsibleId)?.fullName ||
    order?.responsibleName ||
    ''

  const barcodeHits = barcodeQuery.data ?? []
  const productItems =
    canWriteOff && term && barcodeHits.length > 0
      ? barcodeHits
      : canWriteOff
        ? (productsQuery.data?.items ?? [])
        : []
  const serviceItems = canUpdateOrder ? (servicesQuery.data?.items ?? []) : []

  const productGroups = useMemo(() => groupProductsByCategory(productItems), [productItems])

  const flatSuggestions = useMemo(() => {
    const rows: SuggestItem[] = []
    const productsOpen = Boolean(expanded[FOLDER_PRODUCTS])
    const servicesOpen = Boolean(expanded[FOLDER_SERVICES])

    if (productsOpen) {
      for (const group of productGroups) {
        if (!expanded[group.id]) {
          continue
        }
        for (const item of group.items) {
          rows.push({ kind: 'product', id: `product:${item.id}`, item })
        }
      }
    }
    if (servicesOpen) {
      for (const template of serviceItems) {
        rows.push({ kind: 'service', id: `service:${template.id}`, template })
      }
    }
    return rows
  }, [expanded, productGroups, serviceItems])

  const searching =
    (canUpdateOrder && servicesQuery.isFetching) ||
    (canWriteOff && (productsQuery.isFetching || (term.length > 0 && barcodeQuery.isFetching)))

  useEffect(() => {
    setActiveIndex(0)
  }, [flatSuggestions])

  // При новом поисковом запросе раскрываем папки с результатами один раз.
  // Дальше пользователь может сворачивать — повторный refetch не перетирает его выбор.
  const autoExpandTermRef = useRef('')
  useEffect(() => {
    if (!term) {
      autoExpandTermRef.current = ''
      return
    }

    const isNewTerm = autoExpandTermRef.current !== term
    autoExpandTermRef.current = term

    setExpanded((current) => {
      let changed = false
      const next = { ...current }

      if (isNewTerm) {
        if (!next[FOLDER_PRODUCTS]) {
          next[FOLDER_PRODUCTS] = true
          changed = true
        }
        if (!next[FOLDER_SERVICES]) {
          next[FOLDER_SERVICES] = true
          changed = true
        }
      }

      for (const group of productGroups) {
        if (isNewTerm || !(group.id in next)) {
          if (next[group.id] !== true) {
            next[group.id] = true
            changed = true
          }
        }
      }

      return changed ? next : current
    })
  }, [term, productGroups])

  useEffect(() => {
    return () => window.clearTimeout(idleRef.current)
  }, [])

  function initials(name: string) {
    const parts = name.trim().split(/\s+/).filter(Boolean)
    if (parts.length === 0) {
      return '?'
    }
    if (parts.length === 1) {
      return parts[0]!.slice(0, 2).toUpperCase()
    }
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase()
  }

  function toggleFolder(id: string) {
    setExpanded((current) => ({ ...current, [id]: !current[id] }))
  }

  function actorLabel() {
    return (
      employees.data?.find((employee) => employee.id === order?.responsibleId)?.fullName ||
      order?.responsibleName ||
      'Без исполнителя'
    )
  }

  function addProduct(item: InventoryItem) {
    if (addInFlight.current || !canWriteOff) {
      return
    }
    addInFlight.current = true
    try {
      workDraft.addCatalogPart(item, actorLabel())
      setSearch('')
      setOpen(false)
    } finally {
      addInFlight.current = false
    }
  }

  function addServiceTemplate(template: ServiceTemplate, unitCost = 0) {
    if (addInFlight.current || !canUpdateOrder) {
      return
    }
    addInFlight.current = true
    try {
      workDraft.addCatalogService(template, actorLabel(), unitCost)
      setSearch('')
      setOpen(false)
    } finally {
      addInFlight.current = false
    }
  }

  function choose(row: SuggestItem) {
    if (row.kind === 'service') {
      addServiceTemplate(row.template)
      return
    }
    addProduct(row.item)
  }

  async function handleScan(code: string) {
    if (!canWriteOff) {
      return
    }
    try {
      const items = await findInventoryItemsByBarcode(code)
      const match = items[0]
      if (items.length === 1 && match) {
        addProduct(match)
        return
      }
      if (items.length === 0) {
        toast.error('Позиция со штрихкодом не найдена')
        return
      }
      setSearch(code)
      setExpanded((current) => ({ ...current, [FOLDER_PRODUCTS]: true }))
      setOpen(true)
      toast.message('Найдено несколько позиций. Выберите нужную.')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  function openCreateService() {
    setCreateQuery(search.trim())
    setCreateServiceOpen(true)
    setOpen(false)
  }

  function openCreateProduct() {
    setCreateQuery(search.trim())
    setCreateItemOpen(true)
    setOpen(false)
  }

  /** Строка только для этого заказа: название — из поиска, цену вводят прямо в таблице. */
  function addOrderOnly(kind: 'part' | 'service') {
    const name = search.trim()
    if (!name) {
      toast.message('Сначала напишите название в строке поиска')
      inputRef.current?.focus()
      return
    }
    window.clearTimeout(idleRef.current)
    const key =
      kind === 'part'
        ? workDraft.addCustomPart({ name, unitPrice: 0 }, actorLabel())
        : workDraft.addCustomService({ name, description: '', unitPrice: 0 }, actorLabel())
    setSearch('')
    setOpen(false)
    focusLinePrice(key)
  }

  function setMaster(next: string) {
    if (!rights.canAssign) {
      return
    }
    updateOrder.mutate(
      {
        orderId,
        responsibleId: next === MASTER_NONE ? null : next,
        changeResponsible: true,
      },
      { onError: (error) => toast.error(getErrorMessage(error)) },
    )
  }

  const busy = workDraft.saving
  const showPanel = open && !busy
  const servicesOpen = Boolean(expanded[FOLDER_SERVICES])
  const productsOpen = Boolean(expanded[FOLDER_PRODUCTS])

  return (
    <>
      <div className={cn('grid gap-2 md:items-end', !recommended && 'md:grid-cols-[minmax(0,1fr)_minmax(11rem,14rem)]')}>
        <div className="space-y-1">
          <Label htmlFor={inputId} className="text-[11px] font-medium text-muted-foreground">
            {recommended ? 'Добавить в рекомендованный ремонт' : 'Работа, услуга или товар'}
          </Label>
          <SearchSuggestOverlay
            open={showPanel}
            onOpenChange={setOpen}
            contentClassName="w-[min(40rem,calc(100vw-2rem))]"
            panel={
              <SearchSuggestPanel
                footer={
                  canUpdateOrder || canCreateItem ? (
                    <div>
                      {canCreateItem ? (
                        <div className="grid border-t sm:grid-cols-2">
                          <SearchCreateAction label="Новый товар" className="border-t-0" onCreate={openCreateProduct} />
                          <SearchCreateAction
                            label="Новый товар только для заказа"
                            className="border-t-0"
                            onCreate={() => addOrderOnly('part')}
                          />
                        </div>
                      ) : null}
                      {canUpdateOrder ? (
                        <div className="grid border-t sm:grid-cols-2">
                          <SearchCreateAction label="Новая услуга" className="border-t-0" onCreate={openCreateService} />
                          <SearchCreateAction
                            label="Новая услуга только для заказа"
                            className="border-t-0"
                            onCreate={() => addOrderOnly('service')}
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null
                }
              >
                <div className="py-1">
                  {searching && flatSuggestions.length === 0 && !serviceItems.length && !productItems.length ? (
                    <p className="px-3 py-4 text-sm text-muted-foreground">Поиск…</p>
                  ) : (
                    <div className="space-y-0.5">
                      {canWriteOff ? (
                        <FolderBlock
                          title="Товары"
                          count={productItems.length}
                          open={productsOpen}
                          onToggle={() => toggleFolder(FOLDER_PRODUCTS)}
                        >
                          {productGroups.length === 0 ? (
                            <p className="px-3 py-2 pl-9 text-xs text-muted-foreground">
                              {term ? 'Товары не найдены' : 'Пока нет товаров'}
                            </p>
                          ) : (
                            productGroups.map((group) => {
                              const groupOpen = Boolean(expanded[group.id])
                              return (
                                <FolderBlock
                                  key={group.id}
                                  title={group.name}
                                  count={group.items.length}
                                  open={groupOpen}
                                  nested
                                  onToggle={() => toggleFolder(group.id)}
                                >
                                  {group.items.map((item) => {
                                    const id = `product:${item.id}`
                                    const index = flatSuggestions.findIndex((row) => row.id === id)
                                    const meta = [item.code, item.article].filter(Boolean).join(' ')
                                    const stock = `ост. ${formatQuantity(item.stockQuantity)} ${item.unitName || 'шт'}`
                                    const outOfStock = !recommended && item.stockQuantity < 1
                                    return (
                                      <SuggestRow
                                        key={id}
                                        active={index === activeIndex}
                                        indent={2}
                                        title={item.name}
                                        subtitle={[meta, stock].filter(Boolean).join(' ')}
                                        coverUrl={item.coverUrl}
                                        price={item.repairPrice}
                                        disabled={busy || outOfStock}
                                        onHover={() => {
                                          if (index >= 0) {
                                            setActiveIndex(index)
                                          }
                                        }}
                                        onSelect={() => void addProduct(item)}
                                      />
                                    )
                                  })}
                                </FolderBlock>
                              )
                            })
                          )}
                        </FolderBlock>
                      ) : null}

                      {canUpdateOrder ? (
                        <FolderBlock
                          title="Услуги"
                          count={serviceItems.length}
                          open={servicesOpen}
                          onToggle={() => toggleFolder(FOLDER_SERVICES)}
                        >
                          {serviceItems.length === 0 ? (
                            <p className="px-3 py-2 pl-9 text-xs text-muted-foreground">
                              {term ? 'Услуги не найдены' : 'Пока нет услуг'}
                            </p>
                          ) : (
                            serviceItems.map((template) => {
                              const id = `service:${template.id}`
                              const index = flatSuggestions.findIndex((row) => row.id === id)
                              return (
                                <SuggestRow
                                  key={id}
                                  active={index === activeIndex}
                                  indent={1}
                                  title={template.name}
                                  subtitle={template.description || undefined}
                                  price={template.unitPrice}
                                  disabled={busy}
                                  onHover={() => {
                                    if (index >= 0) {
                                      setActiveIndex(index)
                                    }
                                  }}
                                  onSelect={() => void addServiceTemplate(template)}
                                />
                              )
                            })
                          )}
                        </FolderBlock>
                      ) : null}

                      {!canUpdateOrder && !canWriteOff ? (
                        <p className="px-3 py-4 text-sm text-muted-foreground">Нет прав на изменение состава.</p>
                      ) : null}
                    </div>
                  )}
                </div>
              </SearchSuggestPanel>
            }
          >
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id={inputId}
                ref={inputRef}
                value={search}
                disabled={busy}
                autoComplete="off"
                placeholder="Наименование, штрихкод, код, артикул"
                className={cn("h-9 pr-16 pl-8 text-sm", searchFieldClass)}
                onChange={(event) => {
                  const next = event.target.value
                  setSearch(next)
                  setOpen(true)
                  window.clearTimeout(idleRef.current)
                  if (canWriteOff && isScanBarcode(next)) {
                    idleRef.current = window.setTimeout(() => void handleScan(next), BARCODE_SCAN_IDLE_MS)
                  }
                }}
                onClick={() => setOpen(true)}
                onFocus={() => setOpen(true)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setOpen(false)
                    return
                  }
                  if (event.key === 'ArrowDown') {
                    event.preventDefault()
                    setOpen(true)
                    setActiveIndex((current) =>
                      Math.min(current + 1, Math.max(flatSuggestions.length - 1, 0)),
                    )
                    return
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault()
                    setActiveIndex((current) => Math.max(current - 1, 0))
                    return
                  }
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    const row = flatSuggestions[activeIndex]
                    if (row) {
                      void choose(row)
                    }
                  }
                }}
              />
              <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-0.5">
                {search ? (
                  <button
                    type="button"
                    aria-label="Очистить"
                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setSearch('')
                      setOpen(true)
                    }}
                  >
                    <X className="size-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  aria-label={open ? 'Скрыть список' : 'Показать список'}
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setOpen((current) => !current)}
                >
                  <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
                </button>
              </div>
            </div>
          </SearchSuggestOverlay>
        </div>

        {recommended ? null : (
        <div className="space-y-1">
          <Label className="text-[11px] font-medium text-muted-foreground">Мастер</Label>
          <Select
            value={masterId || MASTER_NONE}
            onValueChange={setMaster}
            disabled={!rights.canAssign || updateOrder.isPending || orderQuery.isLoading}
          >
            <SelectTrigger className="h-9 w-full">
              <SelectValue placeholder="Не назначен">
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar size="sm">
                    <AvatarFallback>{initials(masterName || '—')}</AvatarFallback>
                  </Avatar>
                  <span className="truncate">{masterName || 'Не назначен'}</span>
                </span>
              </SelectValue>
            </SelectTrigger>
            <SelectContent searchable>
              <SelectItem value={MASTER_NONE}>Не назначен</SelectItem>
              {(employees.data ?? []).map((employee) => (
                <SelectItem key={employee.id} value={employee.id}>
                  <span className="flex items-center gap-2">
                    <Avatar size="sm">
                      <AvatarFallback>{initials(employee.fullName)}</AvatarFallback>
                    </Avatar>
                    {employee.fullName}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        )}
      </div>

      <CreateServiceTemplateDialog
        open={createServiceOpen}
        onOpenChange={setCreateServiceOpen}
        initialQuery={createQuery}
        orderId={orderId}
        onDraftForOrder={(input) => {
          workDraft.addCustomService(input, actorLabel())
          setSearch('')
        }}
        onCreated={(item, unitCost) => {
          setSearch('')
          addServiceTemplate(item, unitCost)
        }}
      />
      <CreateItemDialog
        open={createItemOpen}
        onOpenChange={setCreateItemOpen}
        initialQuery={createQuery}
        orderId={orderId}
        onDraftForOrder={(input) => {
          workDraft.addCustomPart(input, actorLabel())
          setSearch('')
        }}
        onCreated={(item) => {
          setSearch('')
          addProduct(item)
        }}
      />
    </>
  )
}

/** Курсор в цену только что добавленной строки (в таблице или в карточке для телефона — что видно). */
function focusLinePrice(key: string) {
  window.setTimeout(() => {
    const inputs = document.querySelectorAll<HTMLInputElement>(`[data-price-key="${key}"]`)
    const input = [...inputs].find((element) => element.offsetParent !== null)
    input?.scrollIntoView({ block: 'nearest' })
    input?.focus()
  }, 50)
}

function FolderBlock({
  title,
  count,
  open,
  nested = false,
  onToggle,
  children,
}: {
  title: string
  count: number
  open: boolean
  nested?: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const Icon = open ? FolderOpen : Folder
  return (
    <div>
      <button
        type="button"
        className={cn(
          'flex w-full items-center gap-1.5 py-1.5 text-left text-sm font-medium hover:bg-accent/60',
          nested ? 'pl-7 pr-3' : 'px-3',
        )}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onToggle}
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        )}
        <Icon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate">{title}</span>
        <span className="ml-auto text-[11px] font-normal tabular-nums text-muted-foreground">{count}</span>
      </button>
      {open ? <div>{children}</div> : null}
    </div>
  )
}

function SuggestRow({
  title,
  subtitle,
  coverUrl,
  price,
  active,
  indent,
  disabled,
  onHover,
  onSelect,
}: {
  title: string
  subtitle?: string
  coverUrl?: string | null
  price: number
  active: boolean
  indent: 1 | 2
  disabled?: boolean
  onHover: () => void
  onSelect: () => void
}) {
  const pointerStart = useRef<{ x: number; y: number } | null>(null)

  function trySelect(clientX: number, clientY: number) {
    if (disabled) {
      return
    }
    // Выделение названия не добавляет в заказ.
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().trim().length > 0) {
      return
    }
    const start = pointerStart.current
    if (start) {
      const dx = Math.abs(clientX - start.x)
      const dy = Math.abs(clientY - start.y)
      if (dx > 4 || dy > 4) {
        return
      }
    }
    onSelect()
  }

  return (
    <div
      role="option"
      aria-selected={active}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2 py-1.5 pr-3 text-left text-sm outline-none',
        indent === 1 ? 'pl-9' : 'pl-14',
        active ? 'bg-accent' : 'hover:bg-accent/70',
        disabled && 'opacity-50',
      )}
      onMouseEnter={onHover}
      onMouseDown={(event) => {
        pointerStart.current = { x: event.clientX, y: event.clientY }
      }}
      onClick={(event) => {
        trySelect(event.clientX, event.clientY)
      }}
      onKeyDown={(event) => {
        if (disabled) {
          return
        }
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onSelect()
        }
      }}
    >
      {coverUrl !== undefined ? (
        <InventoryItemCoverThumb src={coverUrl} alt={title} className="size-8 shrink-0" />
      ) : null}
      <span className="min-w-0 flex-1 cursor-pointer">
        {/* Курсор выделения только на названии (в т.ч. без остатка — можно скопировать). */}
        <span className="block cursor-text select-text truncate font-medium leading-5" title={title}>
          {title}
        </span>
        {subtitle ? (
          <span className="block truncate text-[11px] leading-4 text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
      <span className="shrink-0 cursor-pointer text-xs tabular-nums text-muted-foreground">
        {formatMoney(price)} ₽
      </span>
    </div>
  )
}

function groupProductsByCategory(items: InventoryItem[]): ProductCategoryGroup[] {
  const map = new Map<string, ProductCategoryGroup>()
  for (const item of items) {
    const name = item.categoryName.trim() || 'Без категории'
    const id = `category:${item.categoryId || name}`
    const group = map.get(id) ?? { id, name, items: [] }
    group.items.push(item)
    map.set(id, group)
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
}
