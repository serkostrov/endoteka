import { useMemo, useState } from 'react'
import { Briefcase, ChevronDown, ChevronRight, Plus, Trash2, Wrench, X } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { MoneyInput } from '@/components/shared/MoneyInput'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { useHasPermission } from '@/features/auth'
import type { InventoryItem } from '@/features/inventory/services/inventory-service'
import { useOrderRights } from '@/features/orders/hooks/use-order-rights'
import { useOrder } from '@/features/orders/hooks/use-orders'
import { useRecommendedMutations } from '@/features/orders/hooks/use-recommended'
import { useRecommendedDraft, type RecommendedDraftLine } from '@/features/orders/lib/recommended-draft'
import { formatMoney, formatQuantity } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { OrderWorkCompositionDraftContext, useOrderWorkCompositionDraft } from '../lib/order-work-composition-draft'
import type { ServiceTemplate } from '../services/services-service'
import { OrderOnlyMark } from './OrderOnlyMark'
import { OrderWorkCompositionSearch } from './OrderWorkCompositionSearch'
import { RecommendedLineSheet } from './RecommendedLineSheet'

const cellPad = 'px-2 py-1.5'

/**
 * Рекомендованный ремонт (17.12.2026): одна строка под составом работы, по нажатию — список.
 * Галочка — клиент согласовал: позиции сразу входят в сумму. Запчасти списывает кладовщик.
 * Правки копятся в черновике и сохраняются общей кнопкой «Сохранить» внизу карточки.
 */
export function OrderRecommendedSection({
  orderId,
  firstNumber,
  onOpenItem,
}: {
  orderId: string
  /** С какого номера продолжать нумерацию строк. */
  firstNumber: number
  onOpenItem: (itemId: string) => void
}) {
  const rights = useOrderRights(useOrder(orderId).data)
  const canWriteOff = useHasPermission(Permission.InventoryWriteOff) && rights.canEditWork
  const { writeOff } = useRecommendedMutations(orderId)
  const recommended = useRecommendedDraft()
  const { lines, approved, approvedSaved, sum: total, saving, addLine } = recommended
  const draft = useOrderWorkCompositionDraft()
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<RecommendedDraftLine | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const editLine = editId ? (lines.find((line) => line.id === editId) ?? null) : null

  const canToggle = rights.canEditWork || rights.canChangeStatus
  const busy = saving || writeOff.isPending

  // Тот же поиск, что и сверху, но всё найденное уходит в рекомендованный ремонт.
  const searchContext = useMemo(() => {
    const addTo = (input: Parameters<typeof addLine>[0]) => {
      const id = addLine(input)
      toast.success(`Добавлено в рекомендованный ремонт: ${input.name}`)
      return id
    }
    return {
      ...draft,
      addCatalogPart: (item: InventoryItem) =>
        addTo({
          kind: 'part',
          itemId: item.id,
          name: item.name,
          code: [item.code, item.article].filter(Boolean).join(' '),
          unitName: item.unitName,
          stockQuantity: item.stockQuantity,
          quantity: 1,
          unitPrice: item.repairPrice,
        }),
      addCatalogService: (template: ServiceTemplate) =>
        addTo({
          kind: 'service',
          templateId: template.id,
          name: template.name,
          description: template.description,
          quantity: 1,
          unitPrice: template.unitPrice,
        }),
      addCustomPart: (input: { name: string; unitPrice: number; quantity?: number }) =>
        addTo({ kind: 'part', name: input.name, quantity: input.quantity ?? 1, unitPrice: input.unitPrice }),
      addCustomService: (input: { name: string; description: string; unitPrice: number; quantity?: number }) =>
        addTo({
          kind: 'service',
          name: input.name,
          description: input.description,
          quantity: input.quantity ?? 1,
          unitPrice: input.unitPrice,
        }),
    }
  }, [addLine, draft])

  if (!recommended.loaded || (lines.length === 0 && !rights.canEditWork)) {
    return null
  }

  function toggleApproved(next: boolean) {
    if (!next && lines.some((line) => line.writtenOff)) {
      setReturnOpen(true)
      return
    }
    recommended.setApproved(next)
  }

  const search = adding ? (
    <div className="flex items-end gap-2 py-2">
      <div className="min-w-0 flex-1">
        <OrderWorkCompositionDraftContext.Provider value={searchContext}>
          <OrderWorkCompositionSearch orderId={orderId} recommended />
        </OrderWorkCompositionDraftContext.Provider>
      </div>
      <IconActionButton label="Закрыть поиск" variant="ghost" size="icon" onClick={() => setAdding(false)}>
        <X />
      </IconActionButton>
    </div>
  ) : null

  if (lines.length === 0) {
    return (
      search ?? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 h-7 text-[13px] text-primary hover:text-primary"
          onClick={() => {
            setAdding(true)
            setOpen(true)
          }}
        >
          <Plus className="size-3.5" />
          Рекомендованный ремонт
        </Button>
      )
    )
  }

  const Chevron = open ? ChevronDown : ChevronRight

  return (
    <div>
      <Table className="min-w-[40rem] table-fixed">
        <WorkColumns />
        <TableBody>
          <TableRow className={cn('border-t hover:bg-transparent', !open && 'border-b-0')}>
            <TableCell className={cellPad}>
              <span className="flex justify-end pr-px">
                <Checkbox
                  aria-label="Клиент согласовал рекомендованный ремонт"
                  className="size-3.5 [&_svg]:size-3"
                  checked={approved}
                  disabled={!canToggle || busy}
                  onCheckedChange={(next) => toggleApproved(next === true)}
                />
              </span>
            </TableCell>
            <TableCell className={cellPad}>
              <button
                type="button"
                aria-expanded={open}
                className={cn(
                  'flex items-center gap-1.5 text-sm font-semibold',
                  approved ? 'text-[#174EA6]' : 'text-foreground',
                )}
                onClick={() => setOpen((value) => !value)}
              >
                Рекомендованный ремонт ({lines.length})
                <Chevron className="size-3.5" aria-hidden="true" />
              </button>
            </TableCell>
            <TableCell className={cellPad} />
            <TableCell className={cn(cellPad, 'text-right')}>
              {open && rights.canEditWork && !adding ? (
                <button
                  type="button"
                  className="text-[13px] font-medium whitespace-nowrap text-primary hover:underline"
                  onClick={() => setAdding(true)}
                >
                  + Добавить
                </button>
              ) : null}
            </TableCell>
            <TableCell
              className={cn(
                cellPad,
                'text-right text-sm font-semibold whitespace-nowrap tabular-nums',
                approved ? 'text-[#174EA6]' : 'text-muted-foreground',
              )}
            >
              {rights.seePrices ? `+ ${formatMoney(total)}` : null}
            </TableCell>
            <TableCell className={cellPad} />
          </TableRow>
          {open
            ? lines.map((line, index) => (
                <RecommendedRow
                  key={line.id}
                  line={line}
                  number={firstNumber + index}
                  approved={approved}
                  canWriteOffNow={approvedSaved && approved && line.saved}
                  busy={busy}
                  seePrices={rights.seePrices}
                  canEditPrice={rights.canEditPrices && rights.canEditWork}
                  canEdit={rights.canEditWork && (!line.writtenOff || canWriteOff)}
                  canWriteOff={canWriteOff}
                  onOpen={
                    line.itemId
                      ? () => onOpenItem(line.itemId as string)
                      : !line.templateId
                        ? () => setEditId(line.id)
                        : undefined
                  }
                  onChange={(patch) => recommended.updateLine(line.id, patch)}
                  // Подтверждаем, только если позиция уже сохранена: свежую строку убираем сразу.
                  onRemove={() => (line.saved ? setRemoveTarget(line) : recommended.removeLine(line.id))}
                  onWriteOff={() =>
                    writeOff.mutate(line.id, {
                      onSuccess: () => toast.success(`Списано со склада: ${line.name}`),
                      onError: (error) => toast.error(getErrorMessage(error)),
                    })
                  }
                />
              ))
            : null}
        </TableBody>
      </Table>
      {open ? search : null}

      <RecommendedLineSheet
        line={editLine}
        open={Boolean(editLine)}
        onOpenChange={(next) => {
          if (!next) setEditId(null)
        }}
        canEdit={rights.canEditWork && !(editLine?.writtenOff && !canWriteOff)}
        canEditPrice={rights.canEditPrices && rights.canEditWork}
        seePrices={rights.seePrices}
        onApply={(patch) => {
          if (editLine) recommended.updateLine(editLine.id, patch)
        }}
      />
      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Убрать из рекомендованного ремонта"
        description={
          removeTarget
            ? `«${removeTarget.name}» будет убрана из заказа после сохранения.${removeTarget.writtenOff ? ' Запчасть вернётся на склад.' : ''}`
            : ''
        }
        confirmLabel="Убрать"
        isPending={false}
        onOpenChange={(next) => {
          if (!next) setRemoveTarget(null)
        }}
        onConfirm={() => {
          if (removeTarget) recommended.removeLine(removeTarget.id)
          setRemoveTarget(null)
        }}
      />
      <ConfirmDialog
        open={returnOpen}
        title="Снять отметку"
        description="Запчасти рекомендованного ремонта уже списаны. После сохранения они вернутся на склад, а сумма заказа уменьшится."
        confirmLabel="Снять отметку"
        isPending={false}
        onOpenChange={setReturnOpen}
        onConfirm={() => {
          recommended.setApproved(false)
          setReturnOpen(false)
        }}
      />
    </div>
  )
}

/** Ширина колонок — как в таблице «Состав работы» над этой строкой. */
export function WorkColumns() {
  return (
    <colgroup>
      <col style={{ width: '3.25rem' }} />
      <col />
      <col style={{ width: '7.5rem' }} />
      <col style={{ width: '6.5rem' }} />
      <col style={{ width: '7.5rem' }} />
      <col style={{ width: '2rem' }} />
    </colgroup>
  )
}

function RecommendedRow({
  line,
  number,
  approved,
  canWriteOffNow,
  busy,
  seePrices,
  canEditPrice,
  canEdit,
  canWriteOff,
  onOpen,
  onChange,
  onRemove,
  onWriteOff,
}: {
  line: RecommendedDraftLine
  number: number
  approved: boolean
  /** Позиция и согласование уже сохранены. */
  canWriteOffNow: boolean
  busy: boolean
  seePrices: boolean
  canEditPrice: boolean
  canEdit: boolean
  canWriteOff: boolean
  onOpen?: () => void
  onChange: (patch: { quantity?: number; unitPrice?: number }) => void
  onRemove: () => void
  onWriteOff: () => void
}) {
  const TypeIcon = line.kind === 'part' ? Briefcase : Wrench
  const nameClass = cn('truncate text-sm font-medium', approved ? 'text-primary' : 'text-muted-foreground')
  const enough = (line.stockQuantity ?? 0) >= line.quantity

  return (
    <TableRow className={cn('group/row border-b last:border-b-0 hover:bg-muted/20', !approved && 'text-muted-foreground')}>
      <TableCell className={cn(cellPad, 'text-muted-foreground')}>
        <span className="flex items-center gap-1.5">
          <span className="w-4 shrink-0 text-right text-xs text-[#868E96] tabular-nums">{number}</span>
          <TypeIcon className="size-3.5 shrink-0 opacity-70" aria-hidden />
        </span>
      </TableCell>
      <TableCell className={cn(cellPad, 'max-w-0 whitespace-normal')}>
        <div className="flex min-w-0 items-center gap-2">
          {onOpen ? (
            <button type="button" className={cn(nameClass, 'text-left hover:underline')} title={line.name} onClick={onOpen}>
              {line.name}
            </button>
          ) : (
            <span className={nameClass} title={line.description || line.name}>
              {line.name}
            </span>
          )}
          {!line.itemId && !line.templateId ? <OrderOnlyMark /> : null}
          {line.code ? <span className="truncate text-[11px] text-muted-foreground">{line.code}</span> : null}
          {canWriteOffNow && line.itemId ? (
            line.writtenOff ? (
              <StockTag tone="done">Списано</StockTag>
            ) : !enough ? (
              <StockTag tone="danger">Нет на складе</StockTag>
            ) : canWriteOff ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 shrink-0 px-2 text-xs"
                disabled={busy}
                onClick={onWriteOff}
              >
                Списать
              </Button>
            ) : (
              <StockTag tone="wait">Ждёт списания</StockTag>
            )
          ) : null}
        </div>
      </TableCell>
      <TableCell className={cn(cellPad, 'text-right whitespace-nowrap')}>
        {!seePrices ? null : canEditPrice ? (
          <MoneyInput
            aria-label="Цена"
            priceKey={line.id}
            value={line.unitPrice}
            disabled={busy}
            className="h-7 w-full min-w-0 border-transparent bg-transparent px-1 text-right text-sm text-inherit shadow-none tabular-nums hover:border-border hover:bg-background focus-visible:border-input focus-visible:bg-background disabled:opacity-100 md:min-w-[6.5rem]"
            onCommit={(next) => onChange({ unitPrice: next })}
          />
        ) : (
          <span className="text-sm tabular-nums">{formatMoney(line.unitPrice)}</span>
        )}
      </TableCell>
      <TableCell className={cn(cellPad, 'text-right whitespace-nowrap')}>
        <span className="inline-flex items-center gap-1">
          {canEdit ? (
            <NumberInput
              label="Количество"
              value={line.quantity}
              min={1}
              step="1"
              integer
              disabled={busy}
              className="md:w-[2.75rem]"
              onCommit={(next) => onChange({ quantity: next })}
            />
          ) : (
            <span className="text-sm tabular-nums">{formatQuantity(line.quantity)}</span>
          )}
          <span className="w-8 shrink-0 text-left text-[11px] leading-none text-muted-foreground">{line.unitName}</span>
        </span>
      </TableCell>
      <TableCell className={cn(cellPad, 'text-right text-sm whitespace-nowrap tabular-nums')}>
        {seePrices ? formatMoney(line.quantity * line.unitPrice) : null}
      </TableCell>
      <TableCell className={cellPad}>
        {canEdit ? (
          <IconActionButton
            label="Убрать из рекомендованного"
            variant="ghost"
            size="icon-xs"
            className="text-destructive opacity-0 transition-opacity group-hover/row:opacity-100 hover:text-destructive focus-visible:opacity-100"
            disabled={busy}
            onClick={onRemove}
          >
            <Trash2 />
          </IconActionButton>
        ) : null}
      </TableCell>
    </TableRow>
  )
}

function StockTag({ tone, children }: { tone: 'done' | 'wait' | 'danger'; children: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
        tone === 'done' && 'bg-[#E3F1E7] text-[#1B5E33]',
        tone === 'wait' && 'bg-[#FFF1D6] text-[#7A4B00]',
        tone === 'danger' && 'bg-[#FDECEA] text-[#B02A1E]',
      )}
    >
      {children}
    </span>
  )
}

function NumberInput({
  label,
  priceKey,
  value,
  min,
  step,
  integer = false,
  disabled,
  className,
  onCommit,
}: {
  label: string
  /** По нему поиск ставит курсор в цену новой строки. */
  priceKey?: string
  value: number
  min: number
  step: string
  integer?: boolean
  disabled: boolean
  className?: string
  onCommit: (value: number) => void
}) {
  return (
    <Input
      key={value}
      type="number"
      min={min}
      step={step}
      aria-label={label}
      data-price-key={priceKey}
      defaultValue={value}
      disabled={disabled}
      className={cn(
        'h-7 w-full min-w-0 border-transparent bg-transparent px-1 text-right text-sm text-inherit shadow-none tabular-nums hover:border-border hover:bg-background focus-visible:border-input focus-visible:bg-background disabled:opacity-100',
        className,
      )}
      onFocus={(event) => event.target.select()}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      onBlur={(event) => {
        const next = Number(event.target.value)
        const valid = event.target.value.trim() !== '' && Number.isFinite(next) && next >= min && (!integer || Number.isInteger(next))
        if (!valid) {
          toast.error(integer ? 'Количество должно быть целым числом больше нуля' : 'Цена не может быть отрицательной')
          event.target.value = String(value)
          return
        }
        if (next !== value) onCommit(next)
      }}
    />
  )
}
