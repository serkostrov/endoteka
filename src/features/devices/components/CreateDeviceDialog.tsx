import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState } from 'react'
import { useForm, type UseFormReturn } from 'react-hook-form'
import { EntitySheetLink } from '@/components/shared/EntitySheetLink'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
} from '@/components/ui/sheet'
import { SERIAL_LOOKUP_DEBOUNCE_MS, SERIAL_LOOKUP_MIN_LENGTH } from '@/lib/constants/devices'
import { getErrorMessage } from '@/lib/errors'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

import { DeviceClassificationFields } from './DeviceClassificationFields'
import { CLASSIFICATION_NONE, emptyToNull } from '../classification'
import { useCreateDevice, useSerialSearch } from '../hooks/use-devices'
import { createDeviceSchema, type CreateDeviceFormValues, type DeviceClassificationFormValues } from '../schemas'
import { isDeviceDuplicateError, type Device } from '../services/devices-service'
import { SerialCyrillicWarning } from './SerialCyrillicWarning'

type CreateDeviceDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultSerial?: string
  defaultCustomerId?: string
  onCreated?: (device: Device) => void
}

export function CreateDeviceDialog({
  open,
  onOpenChange,
  defaultSerial = '',
  defaultCustomerId = '',
  onCreated,
}: CreateDeviceDialogProps) {
  const create = useCreateDevice()
  const [duplicateId, setDuplicateId] = useState<string | null>(null)

  const form = useForm<CreateDeviceFormValues>({
    resolver: zodResolver(createDeviceSchema),
    defaultValues: emptyValues(defaultSerial, defaultCustomerId),
  })

  const [serialValue, setSerialValue] = useState(defaultSerial)
  const debouncedSerial = useDebouncedValue(serialValue.trim(), SERIAL_LOOKUP_DEBOUNCE_MS)
  const existingQuery = useSerialSearch(
    debouncedSerial,
    open && debouncedSerial.trim().length >= SERIAL_LOOKUP_MIN_LENGTH,
  )
  const existing = existingQuery.data?.kind === 'exact' ? existingQuery.data.device : null
  const blockingId = duplicateId || existing?.id || null

  const defaults = useMemo(
    () => emptyValues(defaultSerial, defaultCustomerId),
    [defaultCustomerId, defaultSerial],
  )

  useEffect(() => {
    if (!open) {
      return
    }
    form.reset(defaults)
    setSerialValue(defaults.serialNumber)
    setDuplicateId(null)
  }, [defaults, form, open])

  async function persist(values: CreateDeviceFormValues) {
    if (blockingId) {
      throw new Error('Прибор с таким серийным номером уже существует')
    }

    const id = await create.mutateAsync({
      serialNumber: values.serialNumber,
      customerId: emptyToNull(values.customerId),
      groupId: emptyToNull(values.groupId),
      brandId: emptyToNull(values.brandId),
      modelId: emptyToNull(values.modelId),
      modificationId: emptyToNull(values.modificationId),
    })
    toast.success('Прибор создан')
    onCreated?.({
      id,
      serialNumber: values.serialNumber.trim(),
      groupId: emptyToNull(values.groupId),
      brandId: emptyToNull(values.brandId),
      modelId: emptyToNull(values.modelId),
      modificationId: emptyToNull(values.modificationId),
      groupName: '',
      brandName: '',
      modelName: '',
      modificationName: '',
      label: 'Прибор',
      notes: '',
      warranty: null,
      createdAt: '',
      updatedAt: '',
    })
  }

  async function onSubmit(values: CreateDeviceFormValues) {
    try {
      await persist(values)
      form.reset(emptyValues('', defaultCustomerId))
      setSerialValue('')
      setDuplicateId(null)
      onOpenChange(false)
    } catch (error) {
      if (isDeviceDuplicateError(error)) {
        setDuplicateId(error.existingDeviceId)
        form.setError('serialNumber', { message: error.message })
        return
      }
      form.setError('serialNumber', { message: getErrorMessage(error) })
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
        form.reset(defaults)
        setSerialValue(defaults.serialNumber)
        setDuplicateId(null)
        onOpenChange(next)
      }}
    >
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Новый прибор</SheetTitle>
          <SheetDescription>
            Серийный номер уникален. Классификация из справочников. Окно заказа останется открытым.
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
                    <Input
                      {...field}
                      autoComplete="off"
                      onChange={(event) => {
                        setDuplicateId(null)
                        setSerialValue(event.target.value)
                        field.onChange(event)
                      }}
                    />
                  </FormControl>
                  <FormMessage />
                  <SerialCyrillicWarning value={field.value} />
                </FormItem>
              )}
            />

            {blockingId ? (
              <Alert>
                <AlertTitle>Прибор с таким серийным номером уже существует</AlertTitle>
                <AlertDescription>
                  <EntitySheetLink kind="device" id={blockingId}>
                    Открыть прибор
                  </EntitySheetLink>
                </AlertDescription>
              </Alert>
            ) : null}

            <DeviceClassificationFields
              form={form as unknown as UseFormReturn<DeviceClassificationFormValues>}
            />
            <SheetFooter className="px-0">
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  Отмена
                </Button>
              </SheetClose>
              <Button type="submit" disabled={create.isPending || Boolean(blockingId)}>
                {create.isPending ? 'Сохранение…' : 'Сохранить'}
              </Button>
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  )
}

function emptyValues(serial: string, customerId: string): CreateDeviceFormValues {
  return {
    serialNumber: serial,
    customerId: customerId || CLASSIFICATION_NONE,
    groupId: CLASSIFICATION_NONE,
    brandId: CLASSIFICATION_NONE,
    modelId: CLASSIFICATION_NONE,
    modificationId: CLASSIFICATION_NONE,
  }
}
