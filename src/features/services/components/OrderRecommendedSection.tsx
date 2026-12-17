import { useMemo, useState } from 'react'
import { Briefcase, ChevronDown, ChevronRight, Plus, Trash2, Wrench, X } from 'lucide-react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table'
import { useHasPermission } from '@/features/auth'
import { useOrderRights } from '@/features/orders/hooks/use-order-rights'
import { useOrder } from '@/features/orders/hooks/use-orders'
import { useOrderRecommended, useRecommendedMutations } from '@/features/orders/hooks/use-recommended'
import type { RecommendedLine, RecommendedLineInput } from '@/features/orders/services/recommended-service'
import { formatMoney, formatQuantity } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { OrderWorkCompositionDraftContext, useOrderWorkCompositionDraft } from '../lib/order-work-composition-draft'
import { OrderWorkCompositionSearch } from './OrderWorkCompositionSearch'

const cellPad = 'px-2 py-1.5'

/**
 * Рекомендованный ремонт (17.12.2026): одна строка под составом работы, по нажатию — список.
 * Галочка — клиент согласовал: позиции сразу входят в сумму. Запчасти списывает кладовщик.
 * Правки сохраняются сразу, без кнопки «Сохранить».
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
  const { data } = useOrderRecommended(orderId)
  const { add, update, remove, writeOff, approve } = useRecommendedMutations(orderId)
  const draft = useOrderWorkCompositionDraft()
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<RecommendedLine | null>(null)
  const [returnOpen, setReturnOpen] = useState(false)

  const lines = data?.lines ?? []
  const approved = data?.approved ?? false
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0)
  const canToggle = rights.canEditWork || rights.canChangeStatus
  const busy = add.isPending || update.isPending || remove.isPending || writeOff.isPending || approve.isPending

  // Тот же поиск, что и сверху, но всё найденное уходит в рекомендованный ремонт.
  const searchContext = useMemo(() => {
    const save = (input: RecommendedLineInput, name: string) => {
      add.mutate(input, {
        onSuccess: () => toast.success(`Добавлено в рекомендованный ремонт: ${name}`),
        onError: (error) => toast.error(getErrorMessage(error)),
      })
    }
    return {
      ...draft,
      addCatalogPart: (item: { id: string; name: string; repairPrice: number }) =>
        save({ kind: 'part', itemId: item.id, quantity: 1, unitPrice: item.repairPrice }, item.name),
      addCatalogService: (template: { id: string; name: string; unitPrice: number }) =>
        save({ kind: 'service', templateId: template.id, quantity: 1, unitPrice: template.unitPrice }, template.name),
      addCustomPart: (input: { name: string; unitPrice: number; quantity?: number }) =>
        save({ kind: 'part', name: input.name, quantity: input.quantity ?? 1, unitPrice: input.unitPrice }, input.name),
      addCustomService: (input: { name: string; description: string; unitPrice: number; quantity?: number }) =>
        save(
          {
            kind: 'service',
            name: input.name,
            description: input.description,
            quantity: input.quantity ?? 1,
            unitPrice: input.unitPrice,
          },
          input.name,
        ),
    }
  }, [add, draft])

  if (!data || (lines.length === 0 && !rights.canEditWork)) {
    return null
  }

  function toggleApproved(next: boolean) {
    if (!next && lines.some((line) => line.writtenOff)) {
      setReturnOpen(true)
      return
    }
    void applyApproved(next)
  }

  async function applyApproved(next: boolean) {
    try {
      await approve.mutateAsync(next)
      setReturnOpen(false)
      toast.success(next ? 'Отмечен рекомендованный ремонт' : 'Отметка снята: считается минимальный ремонт')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  async function saveLine(line: RecommendedLine, quantity: number, unitPrice: number) {
    if (quantity === line.quantity && unitPrice === line.unitPrice) return
    try {
      await update.mutateAsync({ id: line.id, quantity, unitPrice })
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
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
                  busy={busy}
                  seePrices={rights.seePrices}
                  canEditPrice={rights.canEditPrices && rights.canEditWork}
                  canEdit={rights.canEditWork && (!line.writtenOff || canWriteOff)}
                  canWriteOff={canWriteOff}
                  onOpen={line.itemId ? () => onOpenItem(line.itemId as string) : undefined}
                  onSave={(quantity, unitPrice) => void saveLine(line, quantity, unitPrice)}
                  onRemove={() => setRemoveTarget(line)}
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

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Убрать из рекомендованного ремонта"
        description={
          removeTarget
            ? `«${removeTarget.name}» будет убрана из заказа.${removeTarget.writtenOff ? ' Запчасть вернётся на склад.' : ''}`
            : ''
        }
        confirmLabel="Убрать"
        isPending={remove.isPending}
        onOpenChange={(next) => {
          if (!next) setRemoveTarget(null)
        }}
        onConfirm={() => {
          if (!removeTarget) return
          remove.mutate(removeTarget.id, {
            onSuccess: () => setRemoveTarget(null),
            onError: (error) => toast.error(getErrorMessage(error)),
          })
        }}
      />
      <ConfirmDialog
        open={returnOpen}
        title="Снять отметку"
        description="Запчасти рекомендованного ремонта уже списаны. Они вернутся на склад, а сумма заказа уменьшится."
        confirmLabel="Снять и вернуть на склад"
        isPending={approve.isPending}
        onOpenChange={setReturnOpen}
        onConfirm={() => void applyApproved(false)}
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
  busy,
  seePrices,
  canEditPrice,
  canEdit,
  canWriteOff,
  onOpen,
  onSave,
  onRemove,
  onWriteOff,
}: {
  line: RecommendedLine
  number: number
  approved: boolean
  busy: boolean
  seePrices: boolean
  canEditPrice: boolean
  canEdit: boolean
  canWriteOff: boolean
  onOpen?: () => void
  onSave: (quantity: number, unitPrice: number) => void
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
          {line.code ? <span className="truncate text-[11px] text-muted-foreground">{line.code}</span> : null}
          {approved && line.itemId ? (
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
          <NumberInput
            label="Цена"
            value={line.unitPrice}
            min={0}
            step="0.01"
            disabled={busy}
            className="md:min-w-[6.5rem]"
            onCommit={(next) => onSave(line.quantity, next)}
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
              onCommit={(next) => onSave(next, line.unitPrice)}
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
  value,
  min,
  step,
  integer = false,
  disabled,
  className,
  onCommit,
}: {
  label: string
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
