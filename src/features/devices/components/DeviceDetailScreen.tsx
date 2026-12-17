import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { useOpenEntitySheet } from '@/app/sheet-stack'
import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { DataTable } from '@/components/shared/DataTable'
import { EmptyState } from '@/components/shared/EmptyState'
import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { ErrorState } from '@/components/shared/ErrorState'
import { KeepAliveTab } from '@/components/shared/KeepAliveTab'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageTabs } from '@/components/shared/PageTabs'
import { SectionCard } from '@/components/shared/SectionCard'
import { SheetEntityToolbar } from '@/components/shared/SheetEntityToolbar'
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
  runSheetFormSave,
  shouldIgnoreNestedDialogClose,
  useSheetDirty,
  useSheetExitPresence,
} from '@/components/ui/sheet'
import { DynamicFieldRenderer, DynamicFieldValue, DynamicFieldsGrid, saveDynamicFieldValues } from '@/features/dynamic-fields'
import { emptyFieldValue } from '@/features/dynamic-fields/schemas'
import { useDynamicFieldValues, useDynamicFields } from '@/features/dynamic-fields/hooks/use-fields'
import { useHasPermission } from '@/features/auth'
import { FieldEntity, fieldLayoutWidthClass } from '@/lib/constants/fields'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { queryKeys } from '@/lib/query-keys'
import { formatDate, formatDateTime } from '@/lib/utils/date'
import type { DynamicFieldValueData } from '@/features/dynamic-fields/services/fields-service'

import { DeviceClassificationFields } from './DeviceClassificationFields'
import { DeviceDocsPanel } from './DeviceDocsPanel'
import { DeviceModelCard } from './DeviceModelCard'
import { isFilled } from './EndoscopeModelCard'
import { WarrantyBadge } from './WarrantyBadge'
import { CLASSIFICATION_NONE, deviceSerialLine, deviceTitle, emptyToNull } from '../classification'
import { useDeviceDocs } from '../hooks/use-device-docs'
import { useDeleteDevice, useDeviceCard, useUpdateDevice } from '../hooks/use-devices'
import { editDeviceSchema, type DeviceClassificationFormValues, type EditDeviceFormValues } from '../schemas'
import {
  isDeviceDuplicateError,
  type DeviceCard,
  type DeviceLookup,
  type DeviceWarranty,
} from '../services/devices-service'
import { SerialCyrillicWarning } from './SerialCyrillicWarning'

type DeviceTab = 'card' | 'docs' | 'orders' | 'history' | 'warranties'

export function DeviceDetailSheet({
  deviceId,
  open,
  onOpenChange,
}: {
  deviceId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const presence = useSheetExitPresence(open, deviceId)
  return (
    <Sheet open={presence.open} onOpenChange={onOpenChange}>
      {presence.id ? (
        <DeviceDetailSheetContent key={presence.id} deviceId={presence.id} onClose={() => onOpenChange(false)} />
      ) : null}
    </Sheet>
  )
}

/**
 * Прибор из реестра (17.12.2026): карточка вида прибора без изменений плюс серийный номер сверху
 * и вкладки этого экземпляра — заказы, история, гарантии.
 */
function DeviceDetailSheetContent({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const cardQuery = useDeviceCard(deviceId)
  const canUpdate = useHasPermission(Permission.DevicesUpdate)
  const canDelete = useHasPermission(Permission.DevicesDelete)
  const remove = useDeleteDevice()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const device = cardQuery.data?.device

  async function handleDelete() {
    try {
      await remove.mutateAsync(deviceId)
      toast.success('Прибор удалён')
      setDeleteOpen(false)
      onClose()
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <SheetContent
      side="right"
      className="flex w-full flex-col gap-0 overflow-y-auto p-0 sm:max-w-[min(96vw,76rem)]"
      onOpenAutoFocus={(event) => event.preventDefault()}
      actions={
        device ? (
          <SheetEntityToolbar
            onDelete={canDelete ? () => setDeleteOpen(true) : undefined}
            onEdit={canUpdate ? () => setEditOpen(true) : undefined}
            editLabel="Изменить серийный номер или модель"
          />
        ) : null
      }
    >
      <SheetHeader className="sr-only">
        <SheetTitle>Прибор</SheetTitle>
        <SheetDescription>Карточка прибора. Список остаётся на фоне.</SheetDescription>
      </SheetHeader>
      <div className="flex flex-1 flex-col gap-4 p-5 pr-14">
        {cardQuery.isLoading ? (
          <LoadingState label="Загрузка прибора" className="min-h-40" />
        ) : cardQuery.error ? (
          <ErrorState description={getErrorMessage(cardQuery.error)} />
        ) : !cardQuery.data ? (
          <ErrorState description="Прибор не найден." />
        ) : (
          <DeviceCardBody card={cardQuery.data} />
        )}
      </div>
      {device ? <EditDeviceSheet device={device} open={editOpen} onOpenChange={setEditOpen} /> : null}
      <ConfirmDialog
        open={deleteOpen}
        title="Удалить прибор"
        description={
          device
            ? `${deviceTitle(device)}. ${deviceSerialLine(device.serialNumber)} будет удалён из справочника. В заказах останется снимок прибора (бренд, модель, СН) без ссылки.`
            : ''
        }
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={setDeleteOpen}
        onConfirm={() => void handleDelete()}
      />
    </SheetContent>
  )
}

function DeviceCardBody({ card }: { card: DeviceCard }) {
  const openSheet = useOpenEntitySheet()
  const canUpdate = useHasPermission(Permission.DevicesUpdate)
  const [tab, setTab] = useState<DeviceTab>('card')
  const device = card.device
  const orders = device.repairs
  const pastRepairs = orders.filter((item) => item.statusCode === 'issued' || item.statusCode === 'cancelled')
  const model = [device.modelName, device.modificationName].map((value) => value.trim()).filter(Boolean).join(' ')
  const kind = [device.groupName, device.brandName].map((value) => value.trim()).filter(Boolean).join(' ')
  const serial = device.serialNumber.trim()
  const docsItemId = device.modelId ?? device.modificationId
  const docsQuery = useDeviceDocs('model', docsItemId)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-[22px] leading-snug font-semibold tracking-tight">
          {model || kind || 'Прибор'}{' '}
          {serial ? <span className="font-medium">серийный номер: {serial}</span> : null}
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-[#495057]">
          {model && kind ? <span>{kind}</span> : null}
          {device.warranty ? <WarrantyBadge warranty={device.warranty} /> : null}
        </div>
      </div>

      <PageTabs
        aria-label="Разделы карточки прибора"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'card', label: 'Карточка прибора' },
          { id: 'docs', label: 'Техническая документация', count: docsQuery.data?.files.length },
          { id: 'orders', label: 'Заказы', count: orders.length },
          { id: 'history', label: 'История', count: pastRepairs.length },
          { id: 'warranties', label: 'Гарантии', count: card.warranties.length },
        ]}
      />

      <KeepAliveTab active={tab === 'card'}>
        <div className="flex flex-col gap-4">
          <DeviceModelCard modelId={device.modelId} modificationId={device.modificationId} />
          <DeviceFieldsSection
            deviceId={device.id}
            modelItemId={device.modificationId ?? device.modelId}
            modelId={device.modelId}
            canEdit={canUpdate}
          />
        </div>
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'docs'}>
        {docsItemId ? (
          <DeviceDocsPanel itemId={docsItemId} name={device.modelName} active={tab === 'docs'} />
        ) : (
          <EmptyState
            title="Модель не указана"
            description="Документация хранится у модели. Нажмите карандаш сверху и выберите модель."
          />
        )}
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'orders'}>
        <SectionCard title="Заказы" description="Все ремонты этого серийного номера, независимо от текущего клиента.">
          <DataTable
            caption="Заказы прибора"
            data={orders}
            getRowId={(row) => row.id}
            emptyTitle="Заказов нет"
            emptyDescription="По этому серийному номеру ещё не было ремонтов."
            onRowClick={(row) => openSheet('order', row.id)}
            columns={[
              { id: 'number', header: 'Номер', cell: (row) => row.number },
              { id: 'client', header: 'Клиент', cell: (row) => row.customerName },
              { id: 'status', header: 'Статус', cell: (row) => row.statusName },
              {
                id: 'malfunction',
                header: 'Неисправность',
                className: 'hidden md:table-cell',
                cell: (row) => row.claimedMalfunction || '—',
              },
              { id: 'created', header: 'Принят', cell: (row) => formatDate(row.createdAt) },
            ]}
          />
        </SectionCard>
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'history'}>
        <SectionCard title="История ремонтов" description="Выданные и закрытые обращения. Клиент указан на момент заказа.">
          {pastRepairs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Закрытых ремонтов пока нет.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {pastRepairs.map((repair) => (
                <li key={repair.id} className="flex flex-wrap justify-between gap-2 border-b pb-2 last:border-b-0">
                  <span>
                    <EntitySheetLink kind="order" id={repair.id} className="font-medium hover:underline">
                      {repair.number}
                    </EntitySheetLink>
                    <span className="text-muted-foreground">, {repair.customerName}</span>
                  </span>
                  <span className="text-muted-foreground">
                    {repair.statusName}, {formatDate(repair.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </KeepAliveTab>

      <KeepAliveTab active={tab === 'warranties'}>
        <WarrantiesSection warranties={card.warranties} />
      </KeepAliveTab>
    </div>
  )
}

/** Правка самого прибора: серийный номер и к какой модели он относится. */
function EditDeviceSheet({
  device,
  open,
  onOpenChange,
}: {
  device: DeviceLookup
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const update = useUpdateDevice(device.id)
  const form = useForm<EditDeviceFormValues>({
    resolver: zodResolver(editDeviceSchema),
    values: {
      serialNumber: device.serialNumber,
      groupId: device.groupId ?? CLASSIFICATION_NONE,
      brandId: device.brandId ?? CLASSIFICATION_NONE,
      modelId: device.modelId ?? CLASSIFICATION_NONE,
      modificationId: device.modificationId ?? CLASSIFICATION_NONE,
    },
    resetOptions: { keepDirtyValues: true },
  })

  async function persist(values: EditDeviceFormValues) {
    await update.mutateAsync({
      deviceId: device.id,
      serialNumber: values.serialNumber,
      groupId: emptyToNull(values.groupId),
      brandId: emptyToNull(values.brandId),
      modelId: emptyToNull(values.modelId),
      modificationId: emptyToNull(values.modificationId),
    })
    form.reset(values)
    toast.success('Прибор сохранён')
  }

  async function onSubmit(values: EditDeviceFormValues) {
    try {
      await persist(values)
      onOpenChange(false)
    } catch (error) {
      if (isDeviceDuplicateError(error)) {
        form.setError('serialNumber', { message: error.message })
        return
      }
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <Sheet
      open={open}
      dirty={form.formState.isDirty}
      onSave={() => runSheetFormSave(form.handleSubmit, persist)}
      onOpenChange={(next) => {
        if (!next && shouldIgnoreNestedDialogClose()) {
          return
        }
        if (!next) {
          form.reset(undefined, { keepDirtyValues: false })
        }
        onOpenChange(next)
      }}
    >
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Изменить прибор</SheetTitle>
          <SheetDescription>
            Меняется только этот серийный номер. Сама модель правится в её карточке.
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form className="flex flex-1 flex-col gap-4 px-4 pb-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
            <FormField
              control={form.control}
              name="serialNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Серийный номер</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" />
                  </FormControl>
                  <FormMessage />
                  <SerialCyrillicWarning value={field.value} />
                </FormItem>
              )}
            />
            <DeviceClassificationFields form={form as unknown as UseFormReturn<DeviceClassificationFormValues>} />
            <p className="text-xs text-muted-foreground">
              Добавлен {formatDateTime(device.createdAt)}, обновлён {formatDateTime(device.updatedAt)}
            </p>
            <SheetFooter className="px-0">
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  Отмена
                </Button>
              </SheetClose>
              <Button type="submit" disabled={update.isPending || !form.formState.isDirty}>
                {update.isPending ? 'Сохранение…' : 'Сохранить'}
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  )
}

function DeviceFieldsSection({
  deviceId,
  modelItemId,
  modelId,
  canEdit,
}: {
  deviceId: string
  /** Модификация или модель, с характеристиками которой сравниваем. */
  modelItemId: string | null
  modelId: string | null
  canEdit: boolean
}) {
  const fieldsQuery = useDynamicFields(FieldEntity.Devices)
  const valuesQuery = useDynamicFieldValues(FieldEntity.Devices, deviceId)
  const itemValues = useDynamicFieldValues(FieldEntity.Devices, modelItemId ?? undefined)
  const modelValues = useDynamicFieldValues(FieldEntity.Devices, modelId ?? undefined)
  const queryClient = useQueryClient()
  const activeFields = useMemo(
    () => (fieldsQuery.data ?? []).filter((field) => field.isActive),
    [fieldsQuery.data],
  )
  const [extraDraft, setExtraDraft] = useState<Record<string, DynamicFieldValueData> | null>(null)
  const extraValues = extraDraft ?? valuesQuery.data ?? {}
  // Свои поля серийного номера — старые данные. Показываем, только если они отличаются от модели.
  const hasOwnValues = Object.entries(valuesQuery.data ?? {}).some(([code, value]) => {
    if (!isFilled(value)) return false
    const own = itemValues.data?.[code]
    const common = isFilled(own) ? own : modelValues.data?.[code]
    return JSON.stringify(common ?? null) !== JSON.stringify(value)
  })
  useSheetDirty(canEdit && extraDraft !== null, extraDraft ? () => saveExtra() : undefined)

  if (itemValues.isLoading || modelValues.isLoading || activeFields.length === 0 || (!hasOwnValues && extraDraft === null)) {
    return null
  }

  async function saveExtra() {
    try {
      await saveDynamicFieldValues(FieldEntity.Devices, deviceId, extraValues)
      setExtraDraft(null)
      await queryClient.invalidateQueries({
        queryKey: queryKeys.fields.values(FieldEntity.Devices, deviceId),
      })
      toast.success('Поля сохранены')
    } catch (error) {
      toast.error(getErrorMessage(error))
      throw error
    }
  }

  return (
    <SectionCard title="Поля этого прибора">
      {canEdit ? (
        <DynamicFieldsGrid className="gap-3">
          {activeFields.map((field) => (
            <DynamicFieldRenderer
              key={field.id}
              field={field}
              value={extraValues[field.code] ?? emptyFieldValue(field)}
              onChange={(value) =>
                setExtraDraft((current) => ({
                  ...(current ?? valuesQuery.data ?? {}),
                  [field.code]: value,
                }))
              }
            />
          ))}
        </DynamicFieldsGrid>
      ) : (
        <dl className="grid grid-cols-12 gap-3 text-sm">
          {activeFields.map((field) => (
            <div key={field.id} className={fieldLayoutWidthClass(field)}>
              <dt className="text-muted-foreground">{field.name}</dt>
              <dd className="mt-0.5 font-medium">
                <DynamicFieldValue
                  field={field}
                  value={extraValues[field.code] ?? emptyFieldValue(field)}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </SectionCard>
  )
}

function WarrantiesSection({ warranties }: { warranties: DeviceWarranty[] }) {
  return (
    <SectionCard title="Гарантии" description="Текущие и прошлые периоды. Статус считается на сервере.">
      {warranties.length === 0 ? (
        <p className="text-sm text-muted-foreground">Гарантий ещё не было.</p>
      ) : (
        <ul className="space-y-3">
          {warranties.map((warranty) => (
            <li key={warranty.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 last:border-b-0">
              <div>
                <p className="text-sm">
                  {formatDate(warranty.startsOn)} — {formatDate(warranty.endsOn)}
                </p>
                {warranty.orderNumber ? (
                  <p className="text-xs text-muted-foreground">Заказ {warranty.orderNumber}</p>
                ) : null}
              </div>
              <WarrantyBadge warranty={warranty} />
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
