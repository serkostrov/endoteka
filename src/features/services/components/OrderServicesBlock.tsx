import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { SectionCard } from '@/components/shared/SectionCard'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { useHasPermission } from '@/features/auth'
import { formatMoney, formatQuantity, parseQuantity } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'

import { CreateServiceTemplateDialog } from './CreateServiceTemplateDialog'
import { ServiceSearchField } from './ServiceSearchField'
import { ServiceTemplateSheet } from './ServiceTemplateSheet'
import { useOrderLineCosts } from '../hooks/use-line-costs'
import {
  useAddOrderServiceLine,
  useOrderServiceLines,
  useRemoveOrderServiceLine,
  useSetOrderServiceLine,
} from '../hooks/use-services'
import type { OrderServiceLine, ServiceTemplate } from '../services/services-service'

export function OrderServicesBlock({
  orderId,
  showLines = true,
}: {
  orderId: string
  /** When false, only the add form is rendered (list lives in work composition table). */
  showLines?: boolean
}) {
  const canUpdate = useHasPermission(Permission.OrdersEditWork)
  const linesQuery = useOrderServiceLines(orderId, showLines)
  const { costs } = useOrderLineCosts(orderId)
  const add = useAddOrderServiceLine(orderId)
  const [createOpen, setCreateOpen] = useState(false)
  const [createQuery, setCreateQuery] = useState('')
  const [openedCatalogService, setOpenedCatalogService] = useState<OrderServiceLine | null>(null)
  const addInFlight = useRef(false)
  const lines = linesQuery.data ?? []

  async function addTemplate(item: ServiceTemplate) {
    if (addInFlight.current) {
      return
    }
    addInFlight.current = true
    try {
      await add.mutateAsync({ templateId: item.id, quantity: 1, unitPrice: item.unitPrice })
      toast.success(`Добавлено: ${item.name}`)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      addInFlight.current = false
    }
  }

  const addForm = canUpdate ? (
    <div className={showLines ? 'mb-4' : undefined}>
      <ServiceSearchField
        disabled={add.isPending}
        onSelect={(item) => void addTemplate(item)}
        allowCreate
        onCreateRequest={(query) => {
          setCreateQuery(query)
          setCreateOpen(true)
        }}
      />
    </div>
  ) : (
    <p className={`text-sm text-muted-foreground${showLines ? ' mb-4' : ''}`}>
      Нет права на изменение состава заказа.
    </p>
  )

  const dialogs = (
    <>
      <CreateServiceTemplateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        initialQuery={createQuery}
        orderId={orderId}
        onCreatedForOrder={() => {
          setCreateOpen(false)
        }}
        onCreated={(item) => void addTemplate(item)}
      />
      {showLines ? (
        <ServiceTemplateSheet
          templateId={openedCatalogService?.templateId ?? null}
          open={Boolean(openedCatalogService?.templateId)}
          orderLine={
            openedCatalogService
              ? {
                  id: openedCatalogService.id,
                  orderId: openedCatalogService.orderId,
                  name: openedCatalogService.name,
                  description: openedCatalogService.description,
                  unitPrice: openedCatalogService.unitPrice,
                  unitCost: costs[openedCatalogService.id] ?? 0,
                }
              : null
          }
          onOpenChange={(open) => {
            if (!open) {
              setOpenedCatalogService(null)
            }
          }}
        />
      ) : null}
    </>
  )

  if (!showLines) {
    return (
      <>
        {addForm}
        {dialogs}
      </>
    )
  }

  return (
    <SectionCard title="Услуги" description="Количество и цена задаются для этого заказа.">
      {addForm}

      {linesQuery.error ? (
        <ErrorState
          description={getErrorMessage(linesQuery.error)}
          onRetry={() => void linesQuery.refetch()}
          className="py-8"
        />
      ) : linesQuery.isLoading ? (
        <div className="space-y-1.5" aria-busy="true">
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : lines.length === 0 ? (
        <EmptyState
          title="Услуги не добавлялись"
          description="Найдите шаблон или создайте новый, затем укажите количество и цену."
          className="py-8"
        />
      ) : (
        <ul className="grid gap-1.5">
          {lines.map((line) => (
            <li key={line.id}>
              <OrderServiceCard
                line={line}
                orderId={orderId}
                canUpdate={canUpdate}
                onOpenCatalogService={setOpenedCatalogService}
              />
            </li>
          ))}
        </ul>
      )}

      {dialogs}
    </SectionCard>
  )
}

function OrderServiceCard({
  line,
  orderId,
  canUpdate,
  onOpenCatalogService,
}: {
  line: OrderServiceLine
  orderId: string
  canUpdate: boolean
  onOpenCatalogService: (line: OrderServiceLine) => void
}) {
  const [deleteOpen, setDeleteOpen] = useState(false)
  const remove = useRemoveOrderServiceLine(orderId)
  const amount = line.quantity * line.unitPrice
  const clickable = Boolean(line.templateId)

  return (
    <article
      className={
        clickable
          ? 'group cursor-pointer rounded-lg border bg-card px-2.5 py-2 shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/50'
          : 'rounded-lg border bg-card px-2.5 py-2 shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/50'
      }
      onClick={clickable ? () => onOpenCatalogService(line) : undefined}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-2">
            <p
              className={
                clickable
                  ? 'min-w-0 truncate text-sm font-medium text-primary underline-offset-2 group-hover:underline'
                  : 'min-w-0 truncate text-sm font-medium'
              }
            >
              {line.name}
            </p>
            {line.description ? (
              <span className="hidden min-w-0 truncate text-xs text-muted-foreground sm:inline">{line.description}</span>
            ) : null}
          </div>
          {line.description ? <p className="truncate text-xs text-muted-foreground sm:hidden">{line.description}</p> : null}
        </div>
        {canUpdate ? (
          <IconActionButton
            label="Удалить из заказа"
            variant="ghost"
            size="icon-xs"
            className="-mt-0.5 -mr-1 shrink-0 text-destructive hover:text-destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.stopPropagation()
              setDeleteOpen(true)
            }}
          >
            <Trash2 />
          </IconActionButton>
        ) : null}
      </div>

      <div
        className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-2"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <ServiceNumberField
          line={line}
          orderId={orderId}
          field="quantity"
          label="Кол-во"
          disabled={!canUpdate}
        />
        <ServiceNumberField
          line={line}
          orderId={orderId}
          field="unitPrice"
          label="Цена"
          suffix="₽"
          disabled={!canUpdate}
        />
        <div className="min-w-16 space-y-0.5">
          <p className="text-[11px] leading-none text-muted-foreground">Сумма</p>
          <p className="flex h-7 items-center text-sm font-medium tabular-nums">{formatMoney(amount)} ₽</p>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Удалить услугу"
        description={`«${line.name}» будет убрана из заказа.`}
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={setDeleteOpen}
        onConfirm={() => {
          remove.mutate(line.id, {
            onSuccess: () => {
              setDeleteOpen(false)
              toast.success('Услуга удалена из заказа')
            },
            onError: (error) => toast.error(getErrorMessage(error)),
          })
        }}
      />
    </article>
  )
}

function ServiceNumberField({
  line,
  orderId,
  field,
  label,
  suffix,
  disabled,
}: {
  line: OrderServiceLine
  orderId: string
  field: 'quantity' | 'unitPrice'
  label: string
  suffix?: string
  disabled: boolean
}) {
  const setLine = useSetOrderServiceLine(orderId)
  const current = field === 'quantity' ? line.quantity : line.unitPrice
  const fieldId = `${line.id}-${field}`

  function commit(raw: string) {
    if (field === 'quantity') {
      const parsed = parseQuantity(raw)
      if (parsed == null) {
        toast.error('Количество должно быть целым числом')
        return
      }
      if (parsed === current) {
        return
      }
      if (parsed <= 0) {
        toast.error('Количество должно быть больше нуля')
        return
      }
      setLine.mutate(
        { lineId: line.id, quantity: parsed, unitPrice: line.unitPrice },
        { onError: (error) => toast.error(getErrorMessage(error)) },
      )
      return
    }

    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed === current) {
      return
    }
    if (parsed < 0) {
      toast.error('Цена не может быть отрицательной')
      return
    }
    setLine.mutate(
      { lineId: line.id, quantity: line.quantity, unitPrice: parsed },
      { onError: (error) => toast.error(getErrorMessage(error)) },
    )
  }

  return (
    <div className="space-y-0.5">
      <Label htmlFor={fieldId} className="text-[11px] font-normal leading-none text-muted-foreground">
        {label}
      </Label>
      <div className="flex items-center gap-1">
        {disabled ? (
          <p id={fieldId} className="flex h-7 items-center text-sm tabular-nums">
            {field === 'quantity' ? formatQuantity(current) : `${formatMoney(current)} ₽`}
          </p>
        ) : (
          <Input
            id={fieldId}
            key={`${line.id}-${field}-${current}`}
            type="number"
            min={field === 'quantity' ? 1 : 0}
            step={field === 'quantity' ? '1' : '0.01'}
            className="h-7 w-[4.75rem] px-2 tabular-nums"
            defaultValue={current}
            disabled={setLine.isPending}
            onBlur={(event) => commit(event.target.value)}
          />
        )}
        {suffix && !disabled ? <span className="text-xs text-muted-foreground">{suffix}</span> : null}
      </div>
    </div>
  )
}
