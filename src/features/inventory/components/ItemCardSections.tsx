import { WandSparkles } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { InlineEditField, inlineFieldClass } from '@/components/shared/InlineEditField'
import { SearchCreateAction } from '@/components/shared/SearchSuggestOverlay'
import { SectionCard } from '@/components/shared/SectionCard'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { markNestedDialogClosing } from '@/components/ui/sheet'
import { useHasPermission } from '@/features/auth'
import {
  ReferenceItemDialog,
  useReferenceItemsBySetCode,
  useReferenceSets,
  useUpsertReferenceItem,
} from '@/features/references'
import {
  BARCODE_TYPES,
  barcodeTypeLabels,
  generateBarcodeValue,
  isBarcodeType,
  type BarcodeType,
} from '@/lib/constants/barcode'
import { formatMoney } from '@/lib/constants/inventory'
import { Permission } from '@/lib/constants/permissions'
import { ReferenceSetCode } from '@/lib/constants/references'
import { AppError, getErrorMessage } from '@/lib/errors'
import { uniqueCode } from '@/lib/utils/code'
import { cn } from '@/lib/utils'

import { useUpdateInventoryItem } from '../hooks/use-inventory'
import type { InventoryItemFormValues } from '../schemas'
import { getInventoryItemCard, type InventoryItem } from '../services/inventory-service'
import { PurchaseRequestField } from './PurchaseRequestField'

/** Текущие значения позиции. */
function itemValues(item: InventoryItem): InventoryItemFormValues {
  return {
    name: item.name,
    code: item.code,
    article: item.article,
    barcode: item.barcode,
    barcodeType: isBarcodeType(item.barcodeType) ? item.barcodeType : 'code128',
    description: item.description,
    categoryId: item.categoryId,
    unitId: item.unitId,
    purchasePrice: item.purchasePrice,
    repairPrice: item.repairPrice,
    retailPrice: item.retailPrice,
    isPermanent: item.isPermanent,
  }
}

export type SaveItemPatch = (patch: Partial<InventoryItemFormValues>, message?: string) => Promise<void>

type ItemSectionProps = { item: InventoryItem; canEdit: boolean; save: SaveItemPatch }

/**
 * Сохранение по одному полю. База принимает позицию целиком, поэтому перед записью берём свежую
 * и меняем в ней только своё. Записи идут по очереди: быстрые правки подряд не затирают друг друга.
 */
export function useSaveItemPatch(itemId: string): SaveItemPatch {
  const update = useUpdateInventoryItem(itemId)
  const queue = useRef<Promise<void>>(Promise.resolve())

  return (patch, message = 'Сохранено') => {
    const run = queue.current.then(async () => {
      try {
        const fresh = await getInventoryItemCard(itemId)
        if (!fresh) {
          throw new AppError('NOT_FOUND', 'Позиция не найдена.')
        }
        await update.mutateAsync({ ...itemValues(fresh.item), ...patch })
        toast.success(message)
      } catch (error) {
        toast.error(getErrorMessage(error))
        throw error
      }
    })
    queue.current = run.catch(() => undefined)
    return run
  }
}

// ---------------------------------------------------------------------------
// Цены
// ---------------------------------------------------------------------------

const PRICES = [
  { key: 'purchasePrice', label: 'Закупка' },
  { key: 'repairPrice', label: 'Ремонт' },
  { key: 'retailPrice', label: 'Розница' },
] as const

/** «39 900,50» → 39900.5; пусто → 0; не число → null. */
function parsePrice(text: string): number | null {
  const value = Number(text.replace(/[\s₽]/g, '').replace(',', '.'))
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Копейки показываем, только когда они есть. */
function formatPrice(text: string) {
  return `${formatMoney(parsePrice(text) ?? 0).replace(/[,.]00$/, '')} ₽`
}

/** Цены позиции и под ними (children) — график закупки: один блок, им пользуются редко. */
export function ItemPricesSection({ item, canEdit, save, children }: ItemSectionProps & { children?: ReactNode }) {
  return (
    <SectionCard title="Цены">
      <div className="-mx-2 grid gap-x-2 gap-y-1 sm:grid-cols-3">
        {PRICES.map(({ key, label }) => (
          <label key={key} className="block min-w-0 text-[13.5px]">
            <span className="block px-2 text-muted-foreground">{label}</span>
            <InlineEditField
              ariaLabel={`Цена: ${label}`}
              value={String(item[key])}
              format={formatPrice}
              inputMode="decimal"
              disabled={!canEdit}
              className="font-medium tabular-nums"
              onSave={async (text) => {
                const price = parsePrice(text)
                if (price === null) {
                  const error = new AppError('VALIDATION', `${label}: укажите цену числом, не меньше нуля.`)
                  toast.error(error.message)
                  throw error
                }
                if (price !== item[key]) {
                  await save({ [key]: price }, `${label}: ${formatPrice(String(price))}`)
                }
              }}
            />
          </label>
        ))}
      </div>
      {children}
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Закупка
// ---------------------------------------------------------------------------

export function ItemPurchaseSection({ item, canEdit, save }: ItemSectionProps) {
  const [saving, setSaving] = useState(false)

  async function setPermanent(isPermanent: boolean) {
    setSaving(true)
    try {
      await save({ isPermanent }, isPermanent ? 'Отмечено: постоянный товар' : 'Отметка «постоянный товар» снята')
    } catch {
      // Ошибка уже показана.
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard title="Закупка">
      <div className="flex flex-col gap-3.5">
        <PurchaseRequestField itemId={item.id} unitName={item.unitName} canEdit={canEdit} />
        <label className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={item.isPermanent}
            disabled={!canEdit || saving}
            onCheckedChange={(next) => void setPermanent(next === true)}
            className="mt-0.5"
          />
          <span className="min-w-0">
            <span className="font-medium">Постоянный товар</span>
            <span className="mt-0.5 block text-[13px] text-muted-foreground">
              При нулевом остатке позиция попадает в фильтр «Нет остатка».
            </span>
          </span>
        </label>
      </div>
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Данные
// ---------------------------------------------------------------------------

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-start gap-2 text-[13.5px]">
      <span className="py-[5px] leading-5 text-muted-foreground">{label}</span>
      <div className="min-w-0 font-medium">{children}</div>
    </div>
  )
}

function ItemNameField({
  item,
  canEdit,
  save,
  ariaLabel,
  className,
}: ItemSectionProps & { ariaLabel: string; className?: string }) {
  return (
    <InlineEditField
      ariaLabel={ariaLabel}
      value={item.name}
      disabled={!canEdit}
      className={className}
      onSave={async (name) => {
        if (!name) {
          const error = new AppError('VALIDATION', 'Наименование не может быть пустым.')
          toast.error(error.message)
          throw error
        }
        await save({ name })
      }}
    />
  )
}

/** Название, код и артикул в шапке: правятся так же, как в «Данных». */
export function ItemHeading({ item, canEdit, save }: ItemSectionProps) {
  return (
    <div className="-mx-2">
      <h2 className="sr-only">{item.name}</h2>
      <ItemNameField
        item={item}
        canEdit={canEdit}
        save={save}
        ariaLabel="Наименование в шапке"
        className="text-xl leading-snug font-semibold tracking-tight"
      />
      <div className="flex flex-wrap items-start gap-x-3 pl-2 text-[13.5px] text-[#495057]">
        <div className="flex max-w-full min-w-0 items-start">
          <span className="py-[5px] leading-5">Код</span>
          <InlineEditField
            ariaLabel="Код в шапке"
            value={item.code}
            disabled={!canEdit}
            placeholder="Назначится сам"
            className="w-auto max-w-full px-1.5"
            onSave={(code) => save({ code })}
          />
        </div>
        <div className="flex max-w-full min-w-0 items-start">
          <span className="py-[5px] leading-5">Артикул</span>
          <InlineEditField
            ariaLabel="Артикул в шапке"
            value={item.article}
            disabled={!canEdit}
            className="w-auto max-w-full px-1.5"
            onSave={(article) => save({ article })}
          />
        </div>
      </div>
    </div>
  )
}

export function ItemDataSection({ item, canEdit, save }: ItemSectionProps) {
  const barcodeType: BarcodeType = isBarcodeType(item.barcodeType) ? item.barcodeType : 'code128'

  return (
    <SectionCard title="Данные">
      <div className="-mx-2 flex flex-col gap-0.5 [&>div>span:first-child]:pl-2">
        <Row label="Наименование">
          <ItemNameField item={item} canEdit={canEdit} save={save} ariaLabel="Наименование" />
        </Row>
        <Row label="Категория">
          <InlineReferenceSelect
            label="Категория"
            setCode={ReferenceSetCode.InventoryCategories}
            value={item.categoryId}
            valueName={item.categoryName}
            disabled={!canEdit}
            onSave={(categoryId) => save({ categoryId })}
          />
        </Row>
        <Row label="Единица">
          <InlineReferenceSelect
            label="Единица"
            setCode={ReferenceSetCode.UnitsOfMeasure}
            value={item.unitId}
            valueName={item.unitName}
            disabled={!canEdit}
            onSave={(unitId) => save({ unitId })}
          />
        </Row>
        <Row label="Код">
          <InlineEditField
            ariaLabel="Код"
            value={item.code}
            disabled={!canEdit}
            placeholder="Назначится сам"
            onSave={(code) => save({ code })}
          />
        </Row>
        <Row label="Артикул">
          <InlineEditField
            ariaLabel="Артикул"
            value={item.article}
            disabled={!canEdit}
            onSave={(article) => save({ article })}
          />
        </Row>
        <Row label="Штрихкод">
          <div className="flex items-start gap-1">
            <InlineEditField
              ariaLabel="Штрихкод"
              value={item.barcode}
              disabled={!canEdit}
              onSave={(barcode) => save({ barcode })}
            />
            {/* Только для пустого: иначе одно нажатие обесценит уже наклеенные этикетки. */}
            {canEdit && !item.barcode ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => void save({ barcode: generateBarcodeValue(barcodeType) }).catch(() => undefined)}
              >
                <WandSparkles className="size-4" aria-hidden="true" />
                Создать
              </Button>
            ) : null}
          </div>
        </Row>
        <Row label="Тип штрихкода">
          <InlineSelect
            label="Тип штрихкода"
            value={barcodeType}
            options={BARCODE_TYPES.map((type) => ({ id: type, name: barcodeTypeLabels[type] }))}
            disabled={!canEdit}
            onSave={(type) => save({ barcodeType: type as BarcodeType })}
          />
        </Row>
        <Row label="Описание">
          <InlineEditField
            ariaLabel="Описание"
            value={item.description}
            disabled={!canEdit}
            multiline
            className="font-normal"
            onSave={(description) => save({ description })}
          />
        </Row>
      </div>
    </SectionCard>
  )
}

/** Список «на месте»: выглядит как текст, сохраняется сразу при выборе. */
function InlineSelect({
  label,
  value,
  options,
  disabled,
  onSave,
  onCreate,
}: {
  label: string
  value: string
  options: { id: string; name: string }[]
  disabled: boolean
  onSave: (id: string) => Promise<void>
  onCreate?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<string | null>(null)

  async function choose(id: string) {
    if (!id || id === value) {
      return
    }
    setPending(id)
    try {
      await onSave(id)
    } catch {
      // Ошибка уже показана, список вернётся к прежнему значению.
    } finally {
      setPending(null)
    }
  }

  return (
    <Select
      value={pending ?? value}
      disabled={disabled}
      open={open}
      onOpenChange={setOpen}
      onValueChange={(id) => void choose(id)}
    >
      <SelectTrigger
        aria-label={label}
        className={cn(
          inlineFieldClass,
          'h-auto! w-full leading-5 data-[state=open]:border-[#9DBCE8] disabled:cursor-default disabled:opacity-100 disabled:hover:bg-transparent disabled:[&>svg]:hidden',
        )}
      >
        <SelectValue placeholder="Не указано" />
      </SelectTrigger>
      <SelectContent searchable>
        {options.map((option) => (
          <SelectItem key={option.id} value={option.id}>
            {option.name}
          </SelectItem>
        ))}
        {onCreate ? (
          <SearchCreateAction
            label="Новый"
            onCreate={() => {
              setOpen(false)
              window.setTimeout(onCreate, 0)
            }}
          />
        ) : null}
      </SelectContent>
    </Select>
  )
}

/** Категория или единица: выбор из справочника и «Новый» прямо отсюда. */
function InlineReferenceSelect({
  label,
  setCode,
  value,
  valueName,
  disabled,
  onSave,
}: {
  label: string
  setCode: ReferenceSetCode
  value: string
  valueName: string
  disabled: boolean
  onSave: (id: string) => Promise<void>
}) {
  const itemsQuery = useReferenceItemsBySetCode(setCode)
  const setsQuery = useReferenceSets()
  const canCreate = useHasPermission(Permission.InventoryUpdate)
  const [creating, setCreating] = useState(false)
  const set = setsQuery.data?.find((row) => row.code === setCode)
  const upsert = useUpsertReferenceItem(set?.id ?? '')

  const all = itemsQuery.data ?? []
  const options = all.filter((row) => row.isActive).map((row) => ({ id: row.id, name: row.name }))
  // Текущее значение могло быть отключено в справочнике или список ещё грузится.
  if (value && !options.some((option) => option.id === value)) {
    options.unshift({ id: value, name: valueName })
  }

  return (
    <>
      <InlineSelect
        label={label}
        value={value}
        options={options}
        disabled={disabled}
        onSave={onSave}
        onCreate={canCreate && set ? () => setCreating(true) : undefined}
      />
      {creating && set ? (
        <ReferenceItemDialog
          open
          setName={set.name}
          requiresParent={false}
          parentOptions={[]}
          item={null}
          isPending={upsert.isPending}
          onOpenChange={(next) => {
            if (!next) {
              setCreating(false)
            }
          }}
          onSubmit={async (values) => {
            const id = await upsert.mutateAsync({
              setId: set.id,
              code: uniqueCode(
                values.name,
                all.map((row) => row.code ?? ''),
              ),
              name: values.name,
              description: values.description,
              parentId: null,
            })
            markNestedDialogClosing()
            await onSave(id).catch(() => undefined)
          }}
        />
      ) : null}
    </>
  )
}
