import { useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { SectionCard } from '@/components/shared/SectionCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSheetDirty } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { DynamicFieldRenderer, DynamicFieldValue, saveDynamicFieldValues } from '@/features/dynamic-fields'
import { useDynamicFieldValues, useDynamicFields } from '@/features/dynamic-fields/hooks/use-fields'
import { emptyFieldValue } from '@/features/dynamic-fields/schemas'
import type { DynamicFieldDefinition, DynamicFieldValueData } from '@/features/dynamic-fields/services/fields-service'
import type { ReferenceItem } from '@/features/references/services/references-service'
import { FieldEntity, FieldType, resolvedFieldType } from '@/lib/constants/fields'
import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'

import { DeviceCompatiblePartsPanel } from './DeviceCompatiblePartsPanel'
import { ReferenceItemPhotos } from './ReferenceItemPhotos'

export type ModelDataDraft = { name: string; description: string; parentId: string }

type EndoscopeModelCardProps = {
  item: ReferenceItem
  /** Группа › Бренд › Модель — для блока «Данные модели». */
  path: { label: string; value: string }[]
  parentLabel: string | null
  parentOptions: ReferenceItem[]
  canUpdate: boolean
  saving: boolean
  /** true — сохранено; false — ошибка уже показана. */
  onSave: (draft: ModelDataDraft) => Promise<boolean>
  /** Не показывать при просмотре незаполненные характеристики (у видеоголовок, процессоров и т. п.). */
  hideEmptyFields?: boolean
  /** Чьи фото показывать, если не свои (модификация без фото → модель). */
  photosItemId?: string
  /** Чьи характеристики и запасные части показывать, если у модификации их нет (модель). */
  fieldsItemId?: string
  partsItemId?: string
  /** Подсказка в формах правки: данные общие для всех приборов модели. */
  sharedNote?: string
}

/**
 * Карточка модели гибкого эндоскопа (вариант «собранный», 16.12.2026): всё на одном экране.
 * Слева фото, данные модели и характеристики, справа — запасные части одним столбцом.
 */
export function EndoscopeModelCard({
  item,
  path,
  parentLabel,
  parentOptions,
  canUpdate,
  saving,
  onSave,
  hideEmptyFields = false,
  photosItemId,
  fieldsItemId,
  partsItemId,
  sharedNote,
}: EndoscopeModelCardProps) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[25rem_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-4">
        <section className="rounded-xl border bg-card p-3">
          <ReferenceItemPhotos referenceItemId={photosItemId ?? item.id} canEdit={canUpdate} layout="gallery" />
        </section>
        <ModelDataSection
          item={item}
          path={path}
          parentLabel={parentLabel}
          parentOptions={parentOptions}
          canUpdate={canUpdate}
          saving={saving}
          onSave={onSave}
          sharedNote={sharedNote}
        />
        <CharacteristicsSection
          key={fieldsItemId ?? item.id}
          referenceItemId={fieldsItemId ?? item.id}
          canUpdate={canUpdate}
          hideEmpty={hideEmptyFields}
          sharedNote={sharedNote}
        />
      </div>
      <DeviceCompatiblePartsPanel
        key={partsItemId ?? item.id}
        referenceItemId={partsItemId ?? item.id}
        canUpdate={canUpdate}
        detailed
      />
    </div>
  )
}

const capClass = 'text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase'
const labelClass = 'flex min-w-0 flex-col gap-1 text-xs font-medium text-[#495057]'

function ViewRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[13.5px]">
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd className="m-0 max-w-[55%] shrink-0 text-right font-medium break-words">{children}</dd>
    </div>
  )
}

function EditActions({ saving, onCancel, onSave }: { saving: boolean; onCancel: () => void; onSave: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" onClick={onCancel}>
        Отмена
      </Button>
      <Button type="button" disabled={saving} onClick={onSave}>
        {saving ? 'Сохранение…' : 'Сохранить'}
      </Button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Данные модели
// ---------------------------------------------------------------------------

function ModelDataSection({
  item,
  path,
  parentLabel,
  parentOptions,
  canUpdate,
  saving,
  onSave,
  sharedNote,
}: EndoscopeModelCardProps) {
  const [draft, setDraft] = useState<ModelDataDraft | null>(null)
  const saved: ModelDataDraft = { name: item.name, description: item.description, parentId: item.parentId ?? '' }
  const dirty =
    draft !== null &&
    (draft.name !== saved.name || draft.description !== saved.description || draft.parentId !== saved.parentId)

  async function save() {
    if (!draft) return true
    const ok = await onSave(draft)
    if (ok) setDraft(null)
    return ok
  }

  useSheetDirty(dirty, async () => {
    if (!(await save())) throw new Error('not saved')
  })

  return (
    <SectionCard
      title="Данные модели"
      actions={
        canUpdate && !draft ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setDraft(saved)}>
            Изменить
          </Button>
        ) : null
      }
    >
      {draft ? (
        <div className="flex flex-col gap-3">
          <label className={labelClass}>
            Название
            <Input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="h-9" />
          </label>
          {parentLabel ? (
            <div className={labelClass}>
              {parentLabel}
              <Select value={draft.parentId} onValueChange={(parentId) => setDraft({ ...draft, parentId })}>
                <SelectTrigger className="w-full" aria-label={parentLabel}>
                  <SelectValue placeholder={`Выберите: ${parentLabel.toLowerCase()}`} />
                </SelectTrigger>
                <SelectContent searchable>
                  {parentOptions.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                      {option.isActive ? '' : ' (скрыт)'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <label className={labelClass}>
            Описание
            <Textarea
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              rows={3}
              className="font-normal text-foreground"
            />
          </label>
          {sharedNote ? <p className="text-xs text-muted-foreground">{sharedNote}</p> : null}
          <EditActions saving={saving} onCancel={() => setDraft(null)} onSave={() => void save()} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <dl className="m-0">
            {path.map((step) => (
              <ViewRow key={step.label} label={step.label}>
                {step.value}
              </ViewRow>
            ))}
          </dl>
          <div className="flex flex-col gap-2 border-t border-[#E9ECEF] pt-3">
            <span className={capClass}>Описание</span>
            {item.description ? (
              <p className="rounded-lg bg-[#F1F3F5] px-2.5 py-1.5 text-[13.5px] leading-5 break-words whitespace-pre-wrap text-[#495057]">
                {item.description}
              </p>
            ) : (
              <span className="text-[13.5px] text-muted-foreground">—</span>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  )
}

// ---------------------------------------------------------------------------
// Характеристики: дополнительные поля приборов, разложенные по смыслу
// ---------------------------------------------------------------------------

type BendSide = 'up' | 'down' | 'left' | 'right'

const BEND_LABELS: Record<BendSide, string> = { up: 'вверх', down: 'вниз', left: 'влево', right: 'вправо' }

/** «Диапазон изгибания: вверх» → up. Схема рисуется только для текстовых и числовых полей. */
function bendSide(field: DynamicFieldDefinition): BendSide | null {
  const type = resolvedFieldType(field)
  if (type !== FieldType.Text && type !== FieldType.Number) return null
  const name = field.name.toLowerCase()
  if (!name.includes('изгиб')) return null
  const sides: BendSide[] = ['up', 'down', 'left', 'right']
  return sides.find((side) => name.includes(BEND_LABELS[side])) ?? null
}

/** Блок для поля; всё незнакомое (новые поля из настроек) попадает в «Прочее». */
function fieldBlock(field: DynamicFieldDefinition): string {
  const name = field.name.toLowerCase()
  if (/поле зрения|глубина резкости|расстояни|угол обзора/.test(name)) return 'Оптика'
  if (/длина|диаметр|канал/.test(name)) return 'Размеры'
  return 'Прочее'
}

const BLOCK_ORDER = ['Размеры', 'Оптика', 'Прочее']

function splitFields(fields: DynamicFieldDefinition[]) {
  const bend: Partial<Record<BendSide, DynamicFieldDefinition>> = {}
  const blocks = new Map<string, DynamicFieldDefinition[]>()
  for (const field of fields) {
    const side = bendSide(field)
    if (side && !bend[side]) {
      bend[side] = field
      continue
    }
    const block = fieldBlock(field)
    blocks.set(block, [...(blocks.get(block) ?? []), field])
  }
  return {
    bend,
    hasBend: Object.keys(bend).length > 0,
    blocks: BLOCK_ORDER.filter((block) => blocks.has(block)).map((block) => ({ block, fields: blocks.get(block) ?? [] })),
  }
}

function bendText(value: DynamicFieldValueData | undefined) {
  const text = value === null || value === undefined ? '' : String(value).trim()
  if (!text) return '—'
  return /^\d+([.,]\d+)?$/.test(text) ? `${text}°` : text
}

export function isFilled(value: DynamicFieldValueData | undefined) {
  if (value === null || value === undefined || value === false) return false
  return Array.isArray(value) ? value.length > 0 : String(value).trim() !== ''
}

function CharacteristicsSection({
  referenceItemId,
  canUpdate,
  hideEmpty,
  sharedNote,
}: {
  referenceItemId: string
  canUpdate: boolean
  hideEmpty: boolean
  sharedNote?: string
}) {
  const fieldsQuery = useDynamicFields(FieldEntity.Devices)
  const valuesQuery = useDynamicFieldValues(FieldEntity.Devices, referenceItemId)
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<Record<string, DynamicFieldValueData> | null>(null)
  const [saving, setSaving] = useState(false)
  const activeFields = useMemo(
    () => (fieldsQuery.data ?? []).filter((field) => field.isActive),
    [fieldsQuery.data],
  )
  const onlyFilled = hideEmpty && draft === null
  const { bend, hasBend, blocks } = useMemo(
    () =>
      splitFields(
        onlyFilled ? activeFields.filter((field) => isFilled(valuesQuery.data?.[field.code])) : activeFields,
      ),
    [activeFields, onlyFilled, valuesQuery.data],
  )
  const saved = valuesQuery.data ?? {}
  const values = draft ?? saved
  const dirty = draft !== null && Object.keys(draft).some((code) => (draft[code] ?? '') !== (saved[code] ?? ''))

  function set(code: string, value: DynamicFieldValueData) {
    setDraft((current) => (current ? { ...current, [code]: value } : current))
  }

  async function persist() {
    if (!draft) return
    setSaving(true)
    try {
      await saveDynamicFieldValues(FieldEntity.Devices, referenceItemId, draft)
      await queryClient.invalidateQueries({ queryKey: queryKeys.fields.values(FieldEntity.Devices, referenceItemId) })
      setDraft(null)
      toast.success('Характеристики сохранены')
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    } finally {
      setSaving(false)
    }
  }

  useSheetDirty(dirty, persist)

  const nothingToShow = !hasBend && blocks.length === 0
  // Тому, кто может заполнить характеристики, блок показываем и пустым — иначе их негде ввести.
  if (nothingToShow && (!canUpdate || activeFields.length === 0)) {
    return null
  }

  return (
    <SectionCard
      title="Характеристики"
      actions={
        canUpdate && !draft ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!valuesQuery.data}
            onClick={() => setDraft({ ...saved })}
          >
            Изменить
          </Button>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        {nothingToShow ? <p className="text-[13.5px] text-muted-foreground">Не заполнены</p> : null}
        {hasBend ? (
          <div className="flex flex-col gap-2">
            <span className={capClass}>Диапазон изгибания{draft ? ', °' : ''}</span>
            <BendDiagram
              editing={draft !== null}
              render={(side) => {
                const field = bend[side]
                if (!field) return null
                if (!draft) {
                  return (
                    <>
                      <b className="text-base font-bold tabular-nums">{bendText(values[field.code])}</b>
                      <span className="text-[11.5px] text-muted-foreground">{BEND_LABELS[side]}</span>
                    </>
                  )
                }
                const numeric = resolvedFieldType(field) === FieldType.Number
                const raw = values[field.code]
                return (
                  <label className="flex flex-col items-center gap-0.5 text-[11.5px] text-[#495057]">
                    {BEND_LABELS[side]}
                    <Input
                      type={numeric ? 'number' : 'text'}
                      inputMode="decimal"
                      value={raw === null || raw === undefined ? '' : String(raw)}
                      onChange={(event) => {
                        const next = event.target.value
                        set(field.code, numeric ? (next === '' ? null : Number(next)) : next)
                      }}
                      className="h-8 w-16 px-1 text-center font-semibold"
                    />
                  </label>
                )
              }}
            />
          </div>
        ) : null}
        {blocks.map(({ block, fields }) => (
          <div key={block} className="flex flex-col gap-1.5 border-t border-[#E9ECEF] pt-3 first:border-t-0 first:pt-0">
            <span className={capClass}>{block}</span>
            {draft ? (
              <div className="flex flex-col gap-2">
                {fields.map((field) => (
                  <CharacteristicInput
                    key={field.id}
                    field={field}
                    value={values[field.code] ?? emptyFieldValue(field)}
                    onChange={(value) => set(field.code, value)}
                  />
                ))}
              </div>
            ) : (
              <dl className="m-0">
                {fields.map((field) => (
                  <ViewRow key={field.id} label={field.name}>
                    <DynamicFieldValue field={field} value={values[field.code] ?? emptyFieldValue(field)} />
                  </ViewRow>
                ))}
              </dl>
            )}
          </div>
        ))}
        {draft && sharedNote ? <p className="text-xs text-muted-foreground">{sharedNote}</p> : null}
        {draft ? (
          <EditActions
            saving={saving}
            onCancel={() => setDraft(null)}
            // Ошибка уже показана внутри persist.
            onSave={() => void persist().catch(() => undefined)}
          />
        ) : null}
      </div>
    </SectionCard>
  )
}

/** Короткие поля — подпись слева, значение справа; остальные — как в обычной форме. */
function CharacteristicInput({
  field,
  value,
  onChange,
}: {
  field: DynamicFieldDefinition
  value: DynamicFieldValueData
  onChange: (value: DynamicFieldValueData) => void
}) {
  const type = resolvedFieldType(field)
  if (type !== FieldType.Text && type !== FieldType.Number) {
    return <DynamicFieldRenderer field={field} value={value} onChange={onChange} applyLayout={false} />
  }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3">
      <label htmlFor={`dynamic-field-${field.code}`} className="text-[13px] leading-snug text-[#495057]">
        {field.name}
      </label>
      <DynamicFieldRenderer field={field} value={value} onChange={onChange} applyLayout={false} hideLabel />
    </div>
  )
}

/** Схема изгибания дистального конца: четыре стрелки и значение у каждой. */
function BendDiagram({ editing, render }: { editing: boolean; render: (side: BendSide) => ReactNode }) {
  const cell = 'flex flex-col items-center justify-center leading-tight'
  return (
    <div className={cn('mx-auto grid grid-cols-[5.5rem_5rem_5.5rem] items-center', editing ? 'gap-1.5' : 'gap-1')}>
      <div className={cn(cell, 'col-start-2 row-start-1')}>{render('up')}</div>
      <div className={cn(cell, 'col-start-1 row-start-2')}>{render('left')}</div>
      <svg
        aria-hidden="true"
        viewBox="0 0 76 76"
        className="col-start-2 row-start-2 mx-auto size-[76px]"
        fill="none"
        stroke="#6484A3"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="38" cy="38" r="9" fill="#E7F0FB" />
        <path d="M38 23V5M32 11l6-6 6 6M38 53v18M32 65l6 6 6-6M23 38H5M11 32l-6 6 6 6M53 38h18M65 32l6 6-6 6" />
      </svg>
      <div className={cn(cell, 'col-start-3 row-start-2')}>{render('right')}</div>
      <div className={cn(cell, 'col-start-2 row-start-3')}>{render('down')}</div>
    </div>
  )
}
