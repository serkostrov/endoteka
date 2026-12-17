import { zodResolver } from '@hookform/resolvers/zod'
import { format } from 'date-fns'
import { Cpu, User, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'

import { EmptyState } from '@/components/shared/EmptyState'
import { FileDropZone } from '@/components/shared/FileDropZone'
import { ImageHoverPreview, ImageLightbox, type ImageLightboxItem } from '@/components/shared/ImageLightbox'
import { Button } from '@/components/ui/button'
import { Form, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  runSheetFormSave,
  shouldIgnoreNestedDialogClose,
  useSheetDirty,
} from '@/components/ui/sheet'
import { useCurrentUser, useHasPermission } from '@/features/auth'
import { CustomerPicker } from '@/features/customers'
import { DevicePicker } from '@/features/devices'
import { useSerialSearch } from '@/features/devices/hooks/use-devices'
import { addOrderJournalNote } from '@/features/diagnostics/services/diagnostics-service'
import {
  DynamicFieldRenderer,
  DynamicFieldsGrid,
  buildEntityValuesSchema,
  filledFieldValues,
  groupDynamicFields,
  saveDynamicFieldValues,
} from '@/features/dynamic-fields'
import { emptyFieldValue } from '@/features/dynamic-fields/schemas'
import { useDynamicFields } from '@/features/dynamic-fields/hooks/use-fields'
import type { DynamicFieldValueData } from '@/features/dynamic-fields/services/fields-service'
import { SERIAL_LOOKUP_DEBOUNCE_MS } from '@/lib/constants/devices'
import { FieldEntity, isOrderBuiltinField, OrderBuiltinField } from '@/lib/constants/fields'
import { Permission } from '@/lib/constants/permissions'
import { sheets } from '@/lib/constants/routes'
import { getErrorMessage } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { toDate } from '@/lib/utils/date'
import { getInitials } from '@/lib/utils/initials'

import { useCreateOrder, usePreviewOrderNumber } from '../hooks/use-orders'
import { orderColumnsFromBuiltin, splitOrderFieldValues } from '../lib/order-card-fields'
import { createOrderSchema, type CreateOrderFormValues } from '../schemas'
import { uploadOrderFile } from '../services/orders-service'
import { OrderJournalComposer, type OrderJournalComposerHandle } from './OrderJournalComposer'

type CreateOrderDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type AfterCreate = 'close' | 'open' | 'again'

type JournalDraft =
  | { id: string; kind: 'comment'; body: string; createdAt: string }
  | {
      id: string
      kind: 'attachments'
      files: { file: File; previewUrl: string | null }[]
      createdAt: string
    }

type DraftAttachmentFile = { file: File; previewUrl: string | null }

export function CreateOrderDialog({ open, onOpenChange }: CreateOrderDialogProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && shouldIgnoreNestedDialogClose()) {
          return
        }
        onOpenChange(next)
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,80rem)]"
      >
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="flex items-center gap-2">
            Новый заказ
          </SheetTitle>
          <SheetDescription>Приём прибора. Доска заказов остаётся на фоне.</SheetDescription>
        </SheetHeader>
        {open ? <CreateOrderForm onOpenChange={onOpenChange} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function CreateOrderForm({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const user = useCurrentUser()
  const canUpdate = useHasPermission(Permission.OrdersUpdate)
  const canAssign = useHasPermission(Permission.OrdersAssign)
  const previewQuery = usePreviewOrderNumber(true)
  const fieldsQuery = useDynamicFields(FieldEntity.Orders)
  const create = useCreateOrder()
  const createInFlight = useRef(false)
  const afterCreateRef = useRef<AfterCreate>('close')
  const [extraValues, setExtraValues] = useState<Record<string, DynamicFieldValueData>>({})
  const [journalDrafts, setJournalDrafts] = useState<JournalDraft[]>([])
  const composerRef = useRef<OrderJournalComposerHandle>(null)
  const journalScrollRef = useRef<HTMLDivElement>(null)
  // Как в мессенджере: новое сообщение внизу, ленту прокручиваем к нему.
  useEffect(() => {
    const node = journalScrollRef.current
    if (node) {
      node.scrollTop = node.scrollHeight
    }
  }, [journalDrafts])
  const journalDraftsRef = useRef(journalDrafts)
  journalDraftsRef.current = journalDrafts

  const activeFields = useMemo(
    () => (fieldsQuery.data ?? []).filter((field) => field.isActive),
    [fieldsQuery.data],
  )
  const fieldGroups = useMemo(() => groupDynamicFields(activeFields), [activeFields])

  const form = useForm<CreateOrderFormValues>({
    resolver: zodResolver(createOrderSchema),
    defaultValues: {
      customerId: '',
      deviceId: '',
    },
  })

  const [serial, setSerial] = useState('')
  const [createdDeviceId, setCreatedDeviceId] = useState<string | null>(null)
  const customerId = form.watch('customerId')
  const deviceId = form.watch('deviceId')
  const debouncedSerial = useDebouncedValue(serial.trim(), SERIAL_LOOKUP_DEBOUNCE_MS)
  const serialSearch = useSerialSearch(debouncedSerial)
  const pickedDeviceId = deviceId || createdDeviceId
  const extraDirty = Object.values(extraValues).some((value) => value !== '' && value !== null && value !== false)
  const dirty =
    form.formState.isDirty ||
    serial.trim() !== '' ||
    extraDirty ||
    journalDrafts.length > 0 ||
    createdDeviceId !== null

  useSheetDirty(dirty, async () => {
    afterCreateRef.current = 'close'
    const nextDeviceId = pickedDeviceId ?? ''
    form.setValue('deviceId', nextDeviceId, { shouldValidate: true })
    await runSheetFormSave(form.handleSubmit, persistOrder)
  })

  function clearDevice() {
    setSerial('')
    setCreatedDeviceId(null)
    form.setValue('deviceId', '', { shouldValidate: false })
    form.clearErrors('deviceId')
  }
  function clearJournalDrafts() {
    setJournalDrafts((current) => {
      for (const entry of current) {
        if (entry.kind === 'attachments') {
          for (const file of entry.files) {
            if (file.previewUrl) {
              URL.revokeObjectURL(file.previewUrl)
            }
          }
        }
      }
      return []
    })
  }

  function resetForm() {
    form.reset()
    setSerial('')
    setCreatedDeviceId(null)
    setExtraValues({})
    clearJournalDrafts()
  }

  useEffect(() => {
    return () => {
      for (const entry of journalDraftsRef.current) {
        if (entry.kind === 'attachments') {
          for (const file of entry.files) {
            if (file.previewUrl) {
              URL.revokeObjectURL(file.previewUrl)
            }
          }
        }
      }
    }
  }, [])

  async function persistOrder(values: CreateOrderFormValues) {
    if (createInFlight.current) {
      throw new Error('Сохранение уже выполняется')
    }

    const extraSchema = buildEntityValuesSchema(activeFields)
    const extraParsed = extraSchema.safeParse(filledFieldValues(activeFields, extraValues))
    if (!extraParsed.success) {
      throw new Error('Заполните обязательные поля заказа.')
    }

    const nextDeviceId = pickedDeviceId
    if (!nextDeviceId) {
      form.setError('deviceId', { message: 'Выберите прибор по серийному номеру' })
      throw new Error('Выберите прибор по серийному номеру')
    }

    const { builtin, extra } = splitOrderFieldValues(extraParsed.data)
    const columns = orderColumnsFromBuiltin(builtin)

    createInFlight.current = true
    try {
      const orderId = await create.mutateAsync({
        customerId: values.customerId,
        deviceId: nextDeviceId,
        claimedMalfunction: columns.claimedMalfunction,
        completeness: columns.completeness,
        externalCondition: '',
        deadline: columns.deadline,
        readyDate: columns.readyDate,
        responsibleId: columns.responsibleId,
      })

      const extraFields = activeFields.filter((field) => !isOrderBuiltinField(field.code))
      if (canUpdate && extraFields.length > 0) {
        await saveDynamicFieldValues(FieldEntity.Orders, orderId, extra)
      }

      if (journalDrafts.length > 0) {
        try {
          await persistJournalDrafts(orderId, journalDrafts)
        } catch (error) {
          toast.warning(`Заказ создан, но журнал сохранился не полностью: ${getErrorMessage(error)}`)
        }
      }

      toast.success('Заказ создан')

      if (afterCreateRef.current === 'open') {
        onOpenChange(false)
        navigate(sheets.order(orderId))
        return
      }

      if (afterCreateRef.current === 'again') {
        resetForm()
      }
    } finally {
      createInFlight.current = false
    }
  }

  async function onSubmit(values: CreateOrderFormValues) {
    try {
      await persistOrder(values)
      if (afterCreateRef.current === 'close') {
        onOpenChange(false)
      }
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <Form {...form}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(event) => {
          form.setValue('deviceId', pickedDeviceId ?? '', { shouldValidate: true })
          void form.handleSubmit(onSubmit)(event)
        }}
        noValidate
      >
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          <div className="min-w-0 flex-1 overflow-y-auto bg-[#F8F9FA] px-4 py-4 sm:px-6">
            <div className="grid gap-4">
              <div className="px-1">
                <p className="text-xs text-muted-foreground">Номер заказа</p>
                <p className="mt-0.5 text-xl font-bold tracking-tight">{previewQuery.data || 'А…'}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">Присвоится при создании</p>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-4">
              <section className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden rounded-[14px] bg-card p-4 shadow-[0_1px_3px_rgba(33,37,41,.08),0_0_0_1px_#E9ECEF] sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <Cpu className="size-4 text-muted-foreground" aria-hidden="true" />
                      <h3 className="text-sm font-semibold">
                        Прибор <span className="text-destructive">*</span>
                      </h3>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      По серийному номеру. История ремонтов не зависит от клиента.
                    </p>
                  </div>
                  {pickedDeviceId ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-auto shrink-0 px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                      onClick={clearDevice}
                    >
                      Сменить
                    </Button>
                  ) : null}
                </div>
                <FormField
                  control={form.control}
                  name="deviceId"
                  render={() => (
                    <FormItem className="flex min-h-0 min-w-0 flex-1 flex-col">
                      <FormLabel className="sr-only">Серийный номер и модель</FormLabel>
                      <DevicePicker
                        serial={serial}
                        selectedId={pickedDeviceId}
                        customerId={customerId || undefined}
                        hideChangeButton
                        onSerialChange={(next) => {
                          setSerial(next)
                          setCreatedDeviceId(null)
                          form.setValue('deviceId', '', { shouldValidate: false })
                          form.clearErrors('deviceId')
                        }}
                        onSelectDevice={(device) => {
                          form.setValue('deviceId', device.id, { shouldValidate: true })
                        }}
                        onClear={clearDevice}
                        result={serialSearch}
                        isDebouncing={serial.trim() !== debouncedSerial}
                        onCreated={(device) => {
                          setSerial(device.serialNumber)
                          setCreatedDeviceId(device.id)
                          form.setValue('deviceId', device.id, { shouldValidate: true })
                        }}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>

              <section className="flex min-w-0 flex-1 flex-col gap-3 overflow-hidden rounded-[14px] bg-card p-4 shadow-[0_1px_3px_rgba(33,37,41,.08),0_0_0_1px_#E9ECEF] sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <User className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <h3 className="text-sm font-semibold">
                        Клиент <span className="text-destructive">*</span>
                      </h3>
                    </div>
                    <p className="text-xs text-muted-foreground">Кто сдаёт прибор. Найдите или создайте карточку.</p>
                  </div>
                  {customerId ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-auto shrink-0 px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground"
                      onClick={() => form.setValue('customerId', '', { shouldValidate: false })}
                    >
                      Сменить
                    </Button>
                  ) : null}
                </div>
                <FormField
                  control={form.control}
                  name="customerId"
                  render={({ field }) => (
                    <FormItem className="flex min-h-0 min-w-0 flex-1 flex-col">
                      <FormLabel className="sr-only">Клиент</FormLabel>
                      <CustomerPicker
                        value={field.value}
                        hideChangeButton
                        onChange={(customer) => field.onChange(customer?.id ?? '')}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </section>
            </div>

            {fieldGroups.map((group) => (
              <section key={group.name} className="mt-5 space-y-4 rounded-[14px] bg-card p-4 shadow-[0_1px_3px_rgba(33,37,41,.08),0_0_0_1px_#E9ECEF] sm:p-5">
                <h3 className="text-sm font-semibold">{group.name}</h3>
                <DynamicFieldsGrid>
                  {group.fields.map((field) => (
                    <DynamicFieldRenderer
                      key={field.id}
                      field={field}
                      value={extraValues[field.code] ?? emptyFieldValue(field)}
                      onChange={(value) => setExtraValues((current) => ({ ...current, [field.code]: value }))}
                      disabled={
                        field.code === OrderBuiltinField.Responsible
                          ? !canAssign
                          : !canUpdate && !isOrderBuiltinField(field.code)
                      }
                    />
                  ))}
                </DynamicFieldsGrid>
                {canUpdate || !group.fields.some((field) => !isOrderBuiltinField(field.code)) ? null : (
                  <p className="text-sm text-muted-foreground">
                    Эти поля можно заполнить на карточке заказа после создания.
                  </p>
                )}
              </section>
            ))}
          </div>

          <aside className="flex h-96 shrink-0 flex-col border-t bg-background lg:h-auto lg:w-96 lg:border-t-0 lg:border-l xl:w-[440px]">
            <FileDropZone
              enabled={!create.isPending}
              onFiles={(files) => composerRef.current?.addFiles(files)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="px-4 pt-4 pb-2">
                <p className="text-lg font-bold leading-tight">История</p>
                <p className="text-[13px] text-muted-foreground">Сообщения и файлы сохранятся вместе с заказом</p>
              </div>
              <div ref={journalScrollRef} className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
                {journalDrafts.length === 0 ? (
                  <EmptyState
                    className="border-0 bg-transparent py-8"
                    title="Событий нет"
                    description="Напишите событие или прикрепите фото — сохранится после создания заказа."
                  />
                ) : (
                  <div className="flex flex-col gap-3">
                    {[...journalDrafts].reverse().map((entry) => (
                      <div key={entry.id} className="flex items-end gap-2 pr-6">
                        <DraftAvatar name={user?.fullName ?? ''} url={user?.avatarUrl ?? null} />
                        <div className="flex min-w-0 flex-col gap-1">
                          <div className="relative min-w-0 rounded-[16px_16px_16px_4px] bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgba(33,37,41,.06)]">
                            {entry.kind === 'comment' ? (
                              <p className="text-[14.5px] leading-snug whitespace-pre-wrap break-words">{entry.body}</p>
                            ) : (
                              <DraftAttachmentBatch files={entry.files} />
                            )}
                            <button
                              type="button"
                              className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full border bg-card text-muted-foreground opacity-70 shadow-sm hover:text-foreground hover:opacity-100"
                              aria-label="Удалить запись"
                              onClick={() => {
                                setJournalDrafts((current) => {
                                  const next = current.filter((item) => item.id !== entry.id)
                                  if (entry.kind === 'attachments') {
                                    for (const file of entry.files) {
                                      if (file.previewUrl) {
                                        URL.revokeObjectURL(file.previewUrl)
                                      }
                                    }
                                  }
                                  return next
                                })
                              }}
                            >
                              <X className="size-3" />
                            </button>
                          </div>
                          <span className="pl-1 text-[11px] text-muted-foreground tabular-nums">
                            {toDate(entry.createdAt) ? format(toDate(entry.createdAt) as Date, 'HH:mm') : ''}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <OrderJournalComposer
                ref={composerRef}
                disabled={create.isPending}
                hint="Сохранится вместе с заказом."
                onSubmit={({ text, files }) => {
                  const createdAt = new Date().toISOString()
                  const next: JournalDraft[] = []

                  if (files.length > 0) {
                    next.push({
                      id: crypto.randomUUID(),
                      kind: 'attachments',
                      files: files.map((file) => ({
                        file,
                        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
                      })),
                      createdAt,
                    })
                  }

                  if (text) {
                    next.push({
                      id: crypto.randomUUID(),
                      kind: 'comment',
                      body: text,
                      createdAt,
                    })
                  }

                  setJournalDrafts((current) => [...next.reverse(), ...current])
                }}
              />
            </FileDropZone>
          </aside>
        </div>

        <SheetFooter className="flex-row flex-wrap justify-start gap-2 border-t bg-[#F8F9FA]">
          <Button type="submit" disabled={create.isPending || fieldsQuery.isPending} onClick={() => { afterCreateRef.current = 'close' }}>
            {create.isPending ? 'Создание…' : 'Создать'}
          </Button>
          <Button
            type="submit"
            variant="outline"
            disabled={create.isPending || fieldsQuery.isPending}
            onClick={() => {
              afterCreateRef.current = 'open'
            }}
          >
            Создать и открыть
          </Button>
          <Button
            type="submit"
            variant="outline"
            disabled={create.isPending || fieldsQuery.isPending}
            onClick={() => {
              afterCreateRef.current = 'again'
            }}
          >
            Создать ещё
          </Button>
        </SheetFooter>
      </form>
    </Form>
  )
}

async function persistJournalDrafts(orderId: string, drafts: JournalDraft[]) {
  for (const entry of [...drafts].reverse()) {
    if (entry.kind === 'comment') {
      await addOrderJournalNote(orderId, entry.body)
    } else {
      for (const file of entry.files) {
        await uploadOrderFile(orderId, file.file, '')
      }
    }
  }
}

const DRAFT_PREVIEW_LIMIT = 3

/** Аватар автора черновой записи — как в истории заказа. */
function DraftAvatar({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState(false)
  const photo = url && !failed ? url : null
  return (
    <span
      role="img"
      aria-label={name || 'Вы'}
      title={name || 'Вы'}
      className="mb-5 inline-flex size-[30px] shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-[11px] font-semibold text-primary ring-2 ring-white/80 select-none"
    >
      {photo ? (
        <img src={photo} alt="" className="size-full object-cover" onError={() => setFailed(true)} />
      ) : (
        getInitials(name || 'Вы')
      )}
    </span>
  )
}

function DraftAttachmentBatch({ files }: { files: DraftAttachmentFile[] }) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const photos = files
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => Boolean(item.previewUrl))
  const lightboxItems: ImageLightboxItem[] = photos.map(({ item }) => ({
    src: item.previewUrl as string,
    alt: item.file.name,
    title: item.file.name,
  }))
  const visible = files.slice(0, DRAFT_PREVIEW_LIMIT)
  const overflow = Math.max(0, files.length - DRAFT_PREVIEW_LIMIT)

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {visible.map((item, index) => {
          const showOverflow = overflow > 0 && index === visible.length - 1
          return (
            <button
              key={`${item.file.name}-${index}`}
              type="button"
              className="relative size-16 shrink-0 overflow-hidden rounded-md border bg-muted"
              aria-label={item.file.name}
              onClick={() => {
                if (item.previewUrl) {
                  const photoIndex = photos.findIndex(({ item: row }) => row === item)
                  if (photoIndex >= 0) {
                    setViewerIndex(photoIndex)
                  }
                }
              }}
            >
              {item.previewUrl ? (
                showOverflow ? (
                  <img src={item.previewUrl} alt="" className="size-full object-cover" />
                ) : (
                  <ImageHoverPreview src={item.previewUrl} alt={item.file.name} className="size-full">
                    <img src={item.previewUrl} alt="" className="size-full object-cover" />
                  </ImageHoverPreview>
                )
              ) : (
                <div className="flex size-full items-center justify-center bg-red-600 text-[11px] font-bold text-white">
                  PDF
                </div>
              )}
              {showOverflow ? (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-sm font-semibold text-white">
                  +{overflow}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
      <ImageLightbox
        open={viewerIndex !== null}
        onOpenChange={(open) => {
          if (!open) {
            setViewerIndex(null)
          }
        }}
        items={lightboxItems}
        index={viewerIndex ?? 0}
        onIndexChange={setViewerIndex}
      />
    </>
  )
}
