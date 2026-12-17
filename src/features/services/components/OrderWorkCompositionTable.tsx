import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Briefcase, Pin, Trash2, Wrench } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { EmptyState } from '@/components/shared/EmptyState'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { SectionCard } from '@/components/shared/SectionCard'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Button } from '@/components/ui/button'
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useHasPermission } from '@/features/auth'
import { useOrderRights } from '@/features/orders/hooks/use-order-rights'
import { useOrder } from '@/features/orders/hooks/use-orders'
import { useRecommendedDraft } from '@/features/orders/lib/recommended-draft'
import {
  DynamicFieldRenderer,
  DynamicFieldValue,
  DynamicFieldsGrid,
  groupDynamicFields,
} from '@/features/dynamic-fields'
import { useDynamicFieldValues, useDynamicFields } from '@/features/dynamic-fields/hooks/use-fields'
import { emptyFieldValue } from '@/features/dynamic-fields/schemas'
import type { DynamicFieldDefinition } from '@/features/dynamic-fields/services/fields-service'
import { InventoryItemSheet } from '@/features/inventory/components/InventoryItemScreen'
import { useOrderInventoryUsage } from '@/features/inventory/hooks/use-inventory'
import { FieldEntity, fieldLayoutWidthClass } from '@/lib/constants/fields'
import { formatMoney, formatQuantity, parseQuantity } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { OrderProfitLine, OrderProfitRow } from './OrderProfitPanel'
import { OrderRecommendedSection, WorkColumns } from './OrderRecommendedSection'
import { ServiceTemplateSheet } from './ServiceTemplateSheet'
import { useOrderServiceLines } from '../hooks/use-services'
import {
  useOrderWorkCompositionDraft,
  type WorkDraftLine,
} from '../lib/order-work-composition-draft'

type ActorGroup = {
  actorName: string
  lines: WorkDraftLine[]
}

const cellPad = 'px-2 py-1.5'
const spinless =
  '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

const customPartSchema = z.object({
  name: z.string().trim().min(1, 'Укажите наименование'),
  unitPrice: z.number().min(0, 'Цена не может быть отрицательной'),
  quantity: z.number().int('Количество должно быть целым числом').positive('Количество должно быть больше нуля'),
})

const customServiceSchema = z.object({
  name: z.string().trim().min(1, 'Укажите наименование'),
  description: z.string().trim(),
  unitPrice: z.number().min(0, 'Цена не может быть отрицательной'),
  quantity: z.number().int('Количество должно быть целым числом').positive('Количество должно быть больше нуля'),
})

type CustomPartFormValues = z.infer<typeof customPartSchema>
type CustomServiceFormValues = z.infer<typeof customServiceSchema>

function isOrderOnlyLine(line: WorkDraftLine) {
  return line.kind === 'part' ? !line.itemId : !line.templateId
}

export function OrderWorkCompositionTable({ orderId }: { orderId: string }) {
  const orderQuery = useOrder(orderId)
  const rights = useOrderRights(orderQuery.data)
  const canWriteOff = useHasPermission(Permission.InventoryWriteOff) && rights.canEditWork
  const canUpdateServices = rights.canEditWork
  const canOpenItems = useHasPermission(Permission.InventoryRead)
  const workDraft = useOrderWorkCompositionDraft()
  const recommended = useRecommendedDraft()
  const fullTotal = workDraft.total + recommended.added
  const partsQuery = useOrderInventoryUsage(orderId)
  const servicesQuery = useOrderServiceLines(orderId)
  const fieldsQuery = useDynamicFields(FieldEntity.OrderWork)
  const [openedItemId, setOpenedItemId] = useState<string | null>(null)
  const [openedCatalogService, setOpenedCatalogService] = useState<WorkDraftLine | null>(null)
  const [customPart, setCustomPart] = useState<WorkDraftLine | null>(null)
  const [customService, setCustomService] = useState<WorkDraftLine | null>(null)

  const activeFields = useMemo(
    () => (fieldsQuery.data ?? []).filter((field) => field.isActive),
    [fieldsQuery.data],
  )
  const isLoading = partsQuery.isLoading || servicesQuery.isLoading || fieldsQuery.isLoading
  const error = partsQuery.error ?? servicesQuery.error ?? fieldsQuery.error

  const groups = useMemo(() => groupDraftLines(workDraft.visibleLines), [workDraft.visibleLines])
  const hasLines = groups.length > 0
  // Сквозная нумерация по всем исполнителям.
  const lineNumbers = new Map(groups.flatMap((group) => group.lines).map((line, index) => [line.key, index + 1]))
  const hasFields = activeFields.length > 0

  if (error) {
    return (
      <ErrorState
        description={getErrorMessage(error)}
        onRetry={() => {
          void partsQuery.refetch()
          void servicesQuery.refetch()
          void fieldsQuery.refetch()
        }}
        className="py-6"
      />
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-1.5" aria-busy="true">
        <Skeleton className="h-8 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
        <Skeleton className="h-9 w-full rounded-md" />
      </div>
    )
  }

  return (
    <>
      <div className="space-y-4">
        {hasLines ? (
          <>
            <div className="space-y-3 md:hidden">
              {groups.map((group) => (
                <ActorGroupCards
                  lineNumbers={lineNumbers}
                  key={group.actorName}
                  group={group}
                  canWriteOff={canWriteOff}
                  canUpdateServices={canUpdateServices}
                  onOpenPart={(itemId) => (canOpenItems ? setOpenedItemId(itemId) : undefined)}
                  onOpenCatalogService={(line) => setOpenedCatalogService(line)}
                  onOpenCustomPart={(line) => setCustomPart(line)}
                  onOpenCustomService={(line) => setCustomService(line)}
                />
              ))}
            </div>
            <div className="hidden md:block">
              <Table className="min-w-[40rem] table-fixed">
                <WorkColumns />
                <TableHeader>
                  <TableRow className="border-b hover:bg-transparent">
                    <TableHead className={cn(cellPad, 'h-8')} aria-hidden />
                    <TableHead className={cn(cellPad, 'h-8 text-xs font-medium text-muted-foreground')}>
                      Наименование
                    </TableHead>
                    <TableHead
                      className={cn(cellPad, 'h-8 text-right text-xs font-medium text-muted-foreground')}
                    >
                      {rights.seePrices ? 'Цена, ₽' : null}
                    </TableHead>
                    <TableHead
                      className={cn(
                        cellPad,
                        'h-8 pr-5 text-right text-xs font-medium text-muted-foreground',
                      )}
                    >
                      Кол-во
                    </TableHead>
                    <TableHead
                      className={cn(cellPad, 'h-8 text-right text-xs font-medium text-muted-foreground')}
                    >
                      {rights.seePrices ? 'Сумма, ₽' : null}
                    </TableHead>
                    <TableHead className={cn(cellPad, 'h-8')} aria-hidden />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((group) => (
                    <ActorGroupRows
                      lineNumbers={lineNumbers}
                      key={group.actorName}
                      group={group}
                      canWriteOff={canWriteOff}
                      canUpdateServices={canUpdateServices}
                      onOpenPart={(itemId) => (canOpenItems ? setOpenedItemId(itemId) : undefined)}
                      onOpenCatalogService={(line) => setOpenedCatalogService(line)}
                      onOpenCustomPart={(line) => setCustomPart(line)}
                      onOpenCustomService={(line) => setCustomService(line)}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : (
          <EmptyState
            title="Состав работ пока пуст"
            description="Добавьте работу, услугу или товар через поиск выше."
            className="border-dashed bg-muted/20 py-10"
          />
        )}

        <div className={cn(hasLines && '-mt-4')}>
          <OrderRecommendedSection
            orderId={orderId}
            firstNumber={workDraft.visibleLines.length + 1}
            onOpenItem={(itemId) => (canOpenItems ? setOpenedItemId(itemId) : undefined)}
          />
          {hasLines || recommended.lines.length > 0 ? (
            <>
              <Table className="hidden min-w-[40rem] table-fixed md:table">
                <WorkColumns />
                <TableBody>
                  <OrderProfitRow orderId={orderId} total={fullTotal} cellPad={cellPad} />
                </TableBody>
              </Table>
              <OrderProfitLine orderId={orderId} total={fullTotal} />
            </>
          ) : null}
        </div>

        {hasFields ? (
          <WorkCompositionFields
            orderId={orderId}
            fields={activeFields}
            canEdit={canUpdateServices}
          />
        ) : null}
      </div>

      <InventoryItemSheet
        itemId={openedItemId}
        open={Boolean(openedItemId)}
        onOpenChange={(open) => {
          if (!open) {
            setOpenedItemId(null)
          }
        }}
      />
      <ServiceTemplateSheet
        templateId={openedCatalogService?.templateId ?? null}
        open={Boolean(openedCatalogService?.templateId)}
        orderLine={
          openedCatalogService
            ? {
                id: openedCatalogService.serverId ?? '',
                orderId,
                name: openedCatalogService.name,
                description: openedCatalogService.description,
                unitPrice: openedCatalogService.unitPrice,
              }
            : null
        }
        onSavedForOrder={(values) => {
          if (!openedCatalogService) {
            return
          }
          // Уже сохранённая строка без черновика: API сам обновил заказ, draft не трогаем.
          if (openedCatalogService.serverId && !workDraft.dirty) {
            return
          }
          workDraft.updateLine(openedCatalogService.key, {
            name: values.name,
            description: values.description,
            unitPrice: values.unitPrice,
            templateId: null,
          })
        }}
        onSavedToCatalog={(values) => {
          const templateId = openedCatalogService?.templateId
          if (!templateId || !workDraft.dirty) {
            return
          }
          for (const line of workDraft.lines) {
            if (line.kind === 'service' && line.templateId === templateId && !line.deleted) {
              workDraft.updateLine(line.key, {
                name: values.name,
                description: values.description,
                unitPrice: values.unitPrice,
              })
            }
          }
        }}
        onOpenChange={(open) => {
          if (!open) {
            setOpenedCatalogService(null)
          }
        }}
      />
      <EditCustomPartDialog
        line={customPart}
        open={Boolean(customPart)}
        onOpenChange={(open) => {
          if (!open) {
            setCustomPart(null)
          }
        }}
      />
      <EditCustomServiceDialog
        line={customService}
        open={Boolean(customService)}
        onOpenChange={(open) => {
          if (!open) {
            setCustomService(null)
          }
        }}
      />
    </>
  )
}

function WorkCompositionFields({
  orderId,
  fields,
  canEdit,
}: {
  orderId: string
  fields: DynamicFieldDefinition[]
  canEdit: boolean
}) {
  const workDraft = useOrderWorkCompositionDraft()
  const { bindFields, fieldValues, fieldErrors, setFieldValue } = workDraft
  const valuesQuery = useDynamicFieldValues(FieldEntity.OrderWork, orderId)
  const fieldGroups = useMemo(() => groupDynamicFields(fields), [fields])

  useEffect(() => {
    if (!valuesQuery.isSuccess) {
      return
    }
    bindFields(fields, valuesQuery.data ?? {})
  }, [bindFields, fields, valuesQuery.data, valuesQuery.isSuccess])

  if (valuesQuery.isLoading) {
    return (
      <div className="space-y-1.5" aria-busy="true">
        <Skeleton className="h-8 w-40 rounded-md" />
        <Skeleton className="h-20 w-full rounded-md" />
        <Skeleton className="h-20 w-full rounded-md" />
      </div>
    )
  }

  if (valuesQuery.error) {
    return (
      <ErrorState
        description={getErrorMessage(valuesQuery.error)}
        onRetry={() => void valuesQuery.refetch()}
        className="py-4"
      />
    )
  }

  return (
    <div className="space-y-3">
      {fieldGroups.map((group) => (
        <SectionCard key={group.name} title={group.name} flat>
          <DynamicFieldsGrid className="gap-x-4 gap-y-3">
            {group.fields.map((field) =>
              canEdit ? (
                <DynamicFieldRenderer
                  key={field.id}
                  field={field}
                  value={fieldValues[field.code] ?? emptyFieldValue(field)}
                  error={fieldErrors[field.code]}
                  onChange={(value) => setFieldValue(field.code, value, valuesQuery.data ?? {})}
                />
              ) : (
                <div key={field.id} className={cn('space-y-1.5', fieldLayoutWidthClass(field))}>
                  <p className="text-sm text-muted-foreground">
                    {field.name}
                    {field.isRequired ? <span className="text-destructive"> *</span> : null}
                  </p>
                  <p className="text-sm">
                    <DynamicFieldValue
                      field={field}
                      value={fieldValues[field.code] ?? emptyFieldValue(field)}
                    />
                  </p>
                </div>
              ),
            )}
          </DynamicFieldsGrid>
        </SectionCard>
      ))}
    </div>
  )
}

type ActorGroupHandlers = {
  lineNumbers: Map<string, number>
  group: ActorGroup
  canWriteOff: boolean
  canUpdateServices: boolean
  onOpenPart: (itemId: string) => void
  onOpenCatalogService: (line: WorkDraftLine) => void
  onOpenCustomPart: (line: WorkDraftLine) => void
  onOpenCustomService: (line: WorkDraftLine) => void
}

function lineCanEdit(
  line: WorkDraftLine,
  canWriteOff: boolean,
  canUpdateServices: boolean,
) {
  return line.kind === 'part'
    ? canWriteOff || (canUpdateServices && !line.itemId)
    : canUpdateServices
}

function openWorkLine(
  line: WorkDraftLine,
  handlers: Pick<
    ActorGroupHandlers,
    'onOpenPart' | 'onOpenCatalogService' | 'onOpenCustomPart' | 'onOpenCustomService'
  >,
) {
  if (line.kind === 'part') {
    if (line.itemId) {
      handlers.onOpenPart(line.itemId)
    } else {
      handlers.onOpenCustomPart(line)
    }
    return
  }
  if (line.templateId) {
    handlers.onOpenCatalogService(line)
  } else {
    handlers.onOpenCustomService(line)
  }
}

function ActorGroupCards({
  group,
  lineNumbers,
  canWriteOff,
  canUpdateServices,
  onOpenPart,
  onOpenCatalogService,
  onOpenCustomPart,
  onOpenCustomService,
}: ActorGroupHandlers) {
  return (
    <section className="space-y-2">
      <p className="px-0.5 text-xs font-semibold tracking-wide text-foreground/80">{group.actorName}</p>
      <ul className="space-y-2">
        {group.lines.map((line) => (
          <li key={line.key}>
            <WorkLineCard
              line={line}
              number={lineNumbers.get(line.key)}
              canEdit={lineCanEdit(line, canWriteOff, canUpdateServices)}
              onOpen={() =>
                openWorkLine(line, {
                  onOpenPart,
                  onOpenCatalogService,
                  onOpenCustomPart,
                  onOpenCustomService,
                })
              }
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ActorGroupRows({
  group,
  lineNumbers,
  canWriteOff,
  canUpdateServices,
  onOpenPart,
  onOpenCatalogService,
  onOpenCustomPart,
  onOpenCustomService,
}: ActorGroupHandlers) {
  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={6} className="border-b bg-muted/25 px-2.5 py-1.5">
          <p className="text-xs font-semibold tracking-wide text-foreground/80">{group.actorName}</p>
        </TableCell>
      </TableRow>
      {group.lines.map((line) => (
        <WorkLineRow
          key={line.key}
          line={line}
          number={lineNumbers.get(line.key)}
          canEdit={lineCanEdit(line, canWriteOff, canUpdateServices)}
          onOpen={() =>
            openWorkLine(line, {
              onOpenPart,
              onOpenCatalogService,
              onOpenCustomPart,
              onOpenCustomService,
            })
          }
        />
      ))}
    </>
  )
}

function WorkLineCard({
  line,
  number,
  canEdit,
  onOpen,
}: {
  line: WorkDraftLine
  number: number | undefined
  canEdit: boolean
  onOpen: () => void
}) {
  const workDraft = useOrderWorkCompositionDraft()
  // Цену меняют по праву «Цены и сроки», даже если количество складской детали трогать нельзя.
  const { seePrices, canEditPrices } = useOrderRights(useOrder(workDraft.orderId).data)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const amount = line.quantity * line.unitPrice
  const TypeIcon = line.kind === 'part' ? Briefcase : Wrench

  return (
    <div className="rounded-lg border bg-card p-3 shadow-xs">
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="min-w-0 flex-1 text-left"
          onClick={onOpen}
          title="Открыть карточку"
        >
          <div className="flex items-start gap-2">
            <span className="mt-0.5 shrink-0 text-xs text-[#868E96] tabular-nums">{number}</span>
            <TypeIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground opacity-70" aria-hidden />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-primary">{line.name}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {isOrderOnlyLine(line) ? <OrderOnlyMark /> : null}
                {line.subtitle ? (
                  <span className="text-[11px] text-muted-foreground">{line.subtitle}</span>
                ) : null}
              </div>
            </div>
          </div>
        </button>
        {canEdit ? (
          <IconActionButton
            label="Удалить из заказа"
            variant="ghost"
            size="icon-xs"
            className="shrink-0 text-destructive hover:text-destructive"
            disabled={workDraft.saving}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 />
          </IconActionButton>
        ) : null}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <label className="space-y-1">
          {seePrices ? (
            <>
              <span className="text-[11px] font-medium text-muted-foreground">Цена, ₽</span>
              <InlineNumberField line={line} field="unitPrice" disabled={!canEditPrices} align="left" />
            </>
          ) : null}
        </label>
        <label className="space-y-1">
          <span className="text-[11px] font-medium text-muted-foreground">Кол-во</span>
          <InlineNumberField
            line={line}
            field="quantity"
            disabled={!canEdit}
            suffix={line.unitName}
            align="left"
          />
        </label>
        <div className="space-y-1 text-right">
          {seePrices ? (
            <>
              <span className="text-[11px] font-medium text-muted-foreground">Сумма, ₽</span>
              <p className="h-8 content-center text-sm tabular-nums">{formatMoney(amount)}</p>
            </>
          ) : null}
        </div>
      </div>

      <WorkLineDeleteDialog line={line} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
  )
}

function WorkLineRow({
  line,
  number,
  canEdit,
  onOpen,
}: {
  line: WorkDraftLine
  number: number | undefined
  canEdit: boolean
  onOpen: () => void
}) {
  const workDraft = useOrderWorkCompositionDraft()
  // Цену меняют по праву «Цены и сроки», даже если количество складской детали трогать нельзя.
  const { seePrices, canEditPrices } = useOrderRights(useOrder(workDraft.orderId).data)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const amount = line.quantity * line.unitPrice
  const TypeIcon = line.kind === 'part' ? Briefcase : Wrench

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>) {
    const target = event.target as HTMLElement
    if (target.closest('input, textarea, button, a, [data-row-ignore-click]')) {
      return
    }
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().length > 0) {
      return
    }
    onOpen()
  }

  return (
    <TableRow
      role="link"
      tabIndex={0}
      title="Открыть карточку"
      className="group/row cursor-pointer border-b last:border-b-0 hover:bg-muted/20"
      onClick={handleRowClick}
      onKeyDown={(event) => {
        // Enter в поле цены или количества завершает ввод, а не открывает карточку.
        if (event.target !== event.currentTarget) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onOpen()
        }
      }}
    >
      <TableCell className={cn(cellPad, 'text-muted-foreground')}>
        <span className="flex items-center gap-1.5">
          <span className="w-4 shrink-0 text-right text-xs text-[#868E96] tabular-nums">{number}</span>
          <TypeIcon className="size-3.5 shrink-0 opacity-70" aria-hidden />
        </span>
        <span className="sr-only">{line.kind === 'part' ? 'Запчасть' : 'Услуга'}</span>
      </TableCell>
      <TableCell className={cn(cellPad, 'max-w-0 whitespace-normal')}>
        <div className="flex min-w-0 max-w-full items-baseline gap-2">
          <span className="select-text truncate text-sm font-medium text-primary" title={line.name}>
            {line.name}
          </span>
          {isOrderOnlyLine(line) ? <OrderOnlyMark /> : null}
          {line.subtitle ? (
            <span className="hidden min-w-0 select-text truncate text-[11px] text-muted-foreground sm:inline">
              {line.subtitle}
            </span>
          ) : null}
        </div>
        {line.subtitle ? (
          <p className="mt-0.5 select-text truncate text-[11px] text-muted-foreground sm:hidden">
            {line.subtitle}
          </p>
        ) : null}
      </TableCell>
      <TableCell className={cn(cellPad, 'whitespace-nowrap text-right')}>
        {seePrices ? <InlineNumberField line={line} field="unitPrice" disabled={!canEditPrices} /> : null}
      </TableCell>
      <TableCell className={cn(cellPad, 'whitespace-nowrap text-right')}>
        <InlineNumberField
          line={line}
          field="quantity"
          disabled={!canEdit}
          suffix={line.unitName}
        />
      </TableCell>
      <TableCell className={cn(cellPad, 'whitespace-nowrap text-right text-sm tabular-nums')}>
        {seePrices ? formatMoney(amount) : null}
      </TableCell>
      <TableCell className={cellPad}>
        {canEdit ? (
          <IconActionButton
            label="Удалить из заказа"
            variant="ghost"
            size="icon-xs"
            className="opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 text-destructive hover:text-destructive"
            disabled={workDraft.saving}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 />
          </IconActionButton>
        ) : null}
        <WorkLineDeleteDialog line={line} open={deleteOpen} onOpenChange={setDeleteOpen} />
      </TableCell>
    </TableRow>
  )
}

function WorkLineDeleteDialog({
  line,
  open,
  onOpenChange,
}: {
  line: WorkDraftLine
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const workDraft = useOrderWorkCompositionDraft()

  return (
    <ConfirmDialog
      open={open}
      title={line.kind === 'part' ? 'Удалить из состава' : 'Удалить услугу'}
      description={
        line.kind === 'part'
          ? `${line.name} будет убрана из состава. Списание со склада — только после сохранения.`
          : `«${line.name}» будет убрана из состава.`
      }
      confirmLabel="Удалить"
      isPending={false}
      onOpenChange={onOpenChange}
      onConfirm={() => {
        workDraft.removeLine(line.key)
        onOpenChange(false)
        toast.success(line.kind === 'part' ? 'Позиция убрана из состава' : 'Услуга убрана из состава')
      }}
    />
  )
}

function EditCustomPartDialog({
  line,
  open,
  onOpenChange,
}: {
  line: WorkDraftLine | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const workDraft = useOrderWorkCompositionDraft()
  const form = useForm<CustomPartFormValues>({
    resolver: zodResolver(customPartSchema),
    defaultValues: { name: '', unitPrice: 0, quantity: 1 },
  })

  useEffect(() => {
    if (!open || !line) {
      return
    }
    form.reset({
      name: line.name,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    })
  }, [form, open, line])

  if (!line) {
    return null
  }

  const dirty = form.formState.isDirty

  return (
    <Sheet open={open} dirty={dirty} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Позиция заказа</SheetTitle>
          <SheetDescription>
            Позиция только для этого заказа, в справочник не попадает. Изменения применятся после
            сохранения состава.
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            className="flex flex-1 flex-col gap-4 px-4 pb-4"
            onSubmit={form.handleSubmit((values) => {
              if (!form.formState.isDirty) {
                onOpenChange(false)
                return
              }
              workDraft.updateLine(line.key, {
                name: values.name,
                quantity: values.quantity,
                unitPrice: values.unitPrice,
              })
              toast.success('Изменения в составе')
              onOpenChange(false)
            })}
            noValidate
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-2">
                    Наименование
                    <StatusBadge tone="neutral" className="text-[10px] font-normal">
                      Только для заказа
                    </StatusBadge>
                  </FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="unitPrice"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Цена</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        className="tabular-nums"
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(event) => field.onChange(Number(event.target.value))}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Количество</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        step="1"
                        className="tabular-nums"
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(event) => field.onChange(Number(event.target.value))}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <SheetFooter className="px-0">
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  {dirty ? 'Отмена' : 'Закрыть'}
                </Button>
              </SheetClose>
              {dirty ? (
                <Button type="submit">Готово</Button>
              ) : null}
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  )
}

function EditCustomServiceDialog({
  line,
  open,
  onOpenChange,
}: {
  line: WorkDraftLine | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const workDraft = useOrderWorkCompositionDraft()
  const form = useForm<CustomServiceFormValues>({
    resolver: zodResolver(customServiceSchema),
    defaultValues: { name: '', description: '', unitPrice: 0, quantity: 1 },
  })

  useEffect(() => {
    if (!open || !line) {
      return
    }
    form.reset({
      name: line.name,
      description: line.description,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    })
  }, [form, open, line])

  if (!line) {
    return null
  }

  const dirty = form.formState.isDirty

  return (
    <Sheet open={open} dirty={dirty} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Услуга заказа</SheetTitle>
          <SheetDescription>
            Услуга только для этого заказа, в справочник не попадает. Изменения применятся после
            сохранения состава.
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            className="flex flex-1 flex-col gap-4 px-4 pb-4"
            onSubmit={form.handleSubmit((values) => {
              if (!form.formState.isDirty) {
                onOpenChange(false)
                return
              }
              workDraft.updateLine(line.key, {
                name: values.name,
                description: values.description,
                quantity: values.quantity,
                unitPrice: values.unitPrice,
              })
              toast.success('Изменения в составе')
              onOpenChange(false)
            })}
            noValidate
          >
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="flex items-center gap-2">
                    Наименование
                    <StatusBadge tone="neutral" className="text-[10px] font-normal">
                      Только для заказа
                    </StatusBadge>
                  </FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Описание</FormLabel>
                  <FormControl>
                    <Textarea
                      {...field}
                      rows={1}
                      placeholder="Необязательно"
                      className="field-sizing-content min-h-9 max-h-32 resize-none overflow-y-auto py-1.5 leading-5"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="unitPrice"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Цена</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        className="tabular-nums"
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(event) => field.onChange(Number(event.target.value))}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="quantity"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Количество</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        step="1"
                        className="tabular-nums"
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(event) => field.onChange(Number(event.target.value))}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <SheetFooter className="px-0">
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  {dirty ? 'Отмена' : 'Закрыть'}
                </Button>
              </SheetClose>
              {dirty ? (
                <Button type="submit">Готово</Button>
              ) : null}
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  )
}

function InlineNumberField({
  line,
  field,
  disabled,
  suffix,
  align = 'right',
}: {
  line: WorkDraftLine
  field: 'quantity' | 'unitPrice'
  disabled: boolean
  suffix?: string
  align?: 'left' | 'right'
}) {
  const workDraft = useOrderWorkCompositionDraft()
  const current = field === 'quantity' ? line.quantity : line.unitPrice
  const isQty = field === 'quantity'
  const stockCap =
    isQty && line.kind === 'part' && line.itemId != null && line.stockQuantity != null
      ? Math.max(
          1,
          Math.round(line.stockQuantity) + (line.serverId ? Math.round(line.baseline?.quantity ?? 0) : 0),
        )
      : null

  const [draft, setDraft] = useState(String(current))
  const [flash, setFlash] = useState(false)
  const draftRef = useRef(draft)
  const flashTimer = useRef<number | null>(null)
  draftRef.current = draft

  useEffect(() => {
    setDraft(String(current))
  }, [current, line.key])

  useEffect(() => {
    return () => {
      if (flashTimer.current != null) {
        window.clearTimeout(flashTimer.current)
      }
    }
  }, [])

  function flashCap() {
    setFlash(false)
    requestAnimationFrame(() => {
      setFlash(true)
      if (flashTimer.current != null) {
        window.clearTimeout(flashTimer.current)
      }
      flashTimer.current = window.setTimeout(() => setFlash(false), 550)
    })
  }

  function applyQuantity(raw: string, persist: boolean) {
    if (!persist && raw.trim() === '') {
      setDraft(raw)
      return
    }

    const parsed = parseQuantity(raw)
    if (parsed == null) {
      if (persist) {
        toast.error('Количество должно быть целым числом')
        setDraft(String(current))
      } else {
        setDraft(raw)
      }
      return
    }
    if (parsed <= 0) {
      if (persist) {
        toast.error('Количество должно быть больше нуля')
        setDraft(String(current))
      } else {
        setDraft(raw)
      }
      return
    }

    let next = parsed
    if (stockCap != null && next > stockCap) {
      next = stockCap
      setDraft(String(next))
      flashCap()
    } else {
      setDraft(String(next))
    }

    if (!persist || next === current) {
      return
    }
    workDraft.updateLine(line.key, { quantity: next })
  }

  function commitPrice(raw: string) {
    const parsed = Number(raw)
    if (!Number.isFinite(parsed) || parsed === current) {
      return
    }
    if (parsed < 0) {
      toast.error('Цена не может быть отрицательной')
      return
    }
    workDraft.updateLine(line.key, { unitPrice: parsed })
  }

  const textAlign = align === 'left' ? 'text-left' : 'text-right'
  const justify = align === 'left' ? 'justify-start' : 'justify-end'

  if (isQty) {
    return (
      <div className={cn('inline-flex w-full items-center gap-1', justify)}>
        {disabled ? (
          <span className={cn('min-w-[2.25rem] text-sm tabular-nums text-foreground', textAlign)}>
            {formatQuantity(current)}
          </span>
        ) : (
          <Input
            type="number"
            min={1}
            max={stockCap ?? undefined}
            step="1"
            aria-label="Количество"
            className={cn(
              spinless,
              'h-8 w-full min-w-0 shrink border-border/60 bg-background px-1.5 text-sm shadow-none tabular-nums md:h-7 md:w-[2.75rem] md:shrink-0 md:border-transparent md:bg-transparent md:px-0.5',
              textAlign,
              'hover:border-border hover:bg-background',
              'focus-visible:border-input focus-visible:bg-background focus-visible:ring-1',
              flash && 'animate-stock-cap',
            )}
            value={draft}
            disabled={workDraft.saving}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onFocus={(event) => event.target.select()}
            onChange={(event) => applyQuantity(event.target.value, false)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.currentTarget.blur()
              }
            }}
            onBlur={() => applyQuantity(draftRef.current, true)}
          />
        )}
        <span className="w-8 shrink-0 text-left text-[11px] leading-none text-muted-foreground">
          {suffix || 'шт'}
        </span>
      </div>
    )
  }

  if (disabled) {
    return (
      <span className={cn('block whitespace-nowrap text-sm tabular-nums text-foreground', textAlign)}>
        {formatMoney(current)}
      </span>
    )
  }

  return (
    <Input
      key={`${line.key}-${field}-${current}`}
      type="number"
      min={0}
      step="0.01"
      aria-label="Цена"
      data-price-key={line.key}
      className={cn(
        spinless,
        'h-8 w-full min-w-0 border-border/60 bg-background px-1.5 text-sm shadow-none tabular-nums md:ml-auto md:h-7 md:min-w-[6.5rem] md:max-w-[8rem] md:border-transparent md:bg-transparent',
        textAlign,
        'hover:border-border hover:bg-background',
        'focus-visible:border-input focus-visible:bg-background focus-visible:ring-1',
      )}
      defaultValue={current}
      disabled={workDraft.saving}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        }
      }}
      onBlur={(event) => commitPrice(event.target.value)}
    />
  )
}

function groupDraftLines(lines: WorkDraftLine[]): ActorGroup[] {
  const byActor = new Map<string, WorkDraftLine[]>()
  for (const line of lines) {
    const bucket = byActor.get(line.actorName) ?? []
    bucket.push(line)
    byActor.set(line.actorName, bucket)
  }

  return [...byActor.entries()]
    .map(([actorName, actorLines]) => ({
      actorName,
      lines: actorLines.sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    }))
    .sort((a, b) => a.actorName.localeCompare(b.actorName, 'ru'))
}

/** Метка «только для заказа»: позиции нет в справочнике. Иконка вместо текста, чтобы не обрезать название. */
function OrderOnlyMark() {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span
          className="inline-flex size-5 shrink-0 items-center justify-center self-center rounded-md bg-[#F1F3F5] text-[#6C757D]"
          aria-label="Только для заказа"
          role="img"
        >
          <Pin className="size-3" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        Только для заказа — этой позиции нет в справочнике
      </TooltipContent>
    </Tooltip>
  )
}
