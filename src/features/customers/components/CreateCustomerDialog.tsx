import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Form } from '@/components/ui/form'
import { useHasPermission } from '@/features/auth'
import { CustomerKind } from '@/lib/constants/customers'
import { Permission } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { markNestedDialogClosing } from '@/components/ui/sheet'

import { CustomerFields } from './CustomerFields'
import { InnLookupButton } from './InnLookupDialog'
import { useCreateCustomer } from '../hooks/use-customers'
import { emptyCustomerForm, customerFormSchema, type CustomerFormValues } from '../schemas'
import {
  emptyOrgDetails,
  saveCustomerOrgDetails,
  type CustomerOrgDetails,
  type OrgCardDraft,
} from '../services/customer-org-service'
import { getCustomer } from '../services/customers-service'
import type { Customer } from '../services/customers-service'

type CreateCustomerDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: (customer: Customer) => void
  defaultKind?: CustomerKind
  hideKind?: boolean
  title?: string
  description?: string
  /** Предзаполнить название (текст поиска). */
  initialName?: string
}

export function CreateCustomerDialog({
  open,
  onOpenChange,
  onCreated,
  defaultKind,
  hideKind = false,
  title,
  description,
  initialName = '',
}: CreateCustomerDialogProps) {
  const kind = defaultKind ?? CustomerKind.Organization
  const isPerson = kind === CustomerKind.Individual

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          markNestedDialogClosing()
        }
        onOpenChange(next)
      }}
    >
      <DialogContent
        className="max-h-[min(90vh,40rem)] overflow-y-auto sm:max-w-lg"
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="pr-14">
          <DialogTitle>{title ?? 'Новый клиент'}</DialogTitle>
          <DialogDescription>
            {description ??
              'Клиент создаётся здесь же. Окно заказа останется открытым — данные не сбрасываются.'}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CreateCustomerForm
            key={`${kind}:${initialName}`}
            defaultKind={kind}
            hideKind={hideKind}
            initialName={initialName}
            successMessage={
              hideKind ? (isPerson ? 'Человек добавлен' : 'Организация добавлена') : 'Клиент создан'
            }
            onDone={(customer) => {
              markNestedDialogClosing()
              onOpenChange(false)
              if (customer) {
                onCreated?.(customer)
              }
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

const digits = (value: string) => value.replace(/\D/g, '')

function CreateCustomerForm({
  defaultKind,
  hideKind,
  initialName,
  successMessage,
  onDone,
}: {
  defaultKind: CustomerKind
  hideKind: boolean
  initialName: string
  successMessage: string
  onDone: (customer: Customer | null) => void
}) {
  const create = useCreateCustomer()
  // Заполнить по ИНН может тот, кто вправе менять контакты (так же проверяет сервер).
  const canFill = useHasPermission(Permission.CustomersUpdate)
  // Реквизиты из ЕГРЮЛ, которых нет в этой короткой форме; относятся только к своему ИНН.
  const [found, setFound] = useState<{ inn: string; details: CustomerOrgDetails } | null>(null)
  // Искали по ИНН и не нашли — подставляем его в «ИНН», а не в название.
  const searchedInn = defaultKind === CustomerKind.Organization && /^(\d{10}|\d{12})$/.test(initialName.trim())
  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: {
      ...emptyCustomerForm(defaultKind),
      name: searchedInn ? '' : initialName.trim(),
      inn: searchedInn ? initialName.trim() : '',
    },
  })

  const values = form.watch()
  const details = found && found.inn === digits(values.inn) ? found.details : null

  function applyFound(patch: Partial<OrgCardDraft>) {
    const { name, kpp, ogrn, ...rest } = patch
    const inn = digits(form.getValues('inn'))
    form.setValue('inn', inn, { shouldValidate: true })
    if (name !== undefined) form.setValue('name', name, { shouldValidate: true })
    if (kpp !== undefined) form.setValue('kpp', kpp, { shouldValidate: true })
    if (ogrn !== undefined) form.setValue('ogrn', ogrn, { shouldValidate: true })
    setFound({ inn, details: { ...(details ?? emptyOrgDetails), ...rest } })
  }

  async function onSubmit(values: CustomerFormValues) {
    try {
      const id = await create.mutateAsync(values)
      if (details && values.kind === CustomerKind.Organization) {
        // Контакт уже создан: если реквизиты не записались, форму не держим, иначе выйдет дубль.
        try {
          await saveCustomerOrgDetails(id, details)
        } catch (error) {
          toast.error(`Контакт создан, но реквизиты не сохранились: ${getErrorMessage(error)}`)
        }
      }
      const customer = await getCustomer(id)
      toast.success(successMessage)
      onDone(customer)
    } catch (error) {
      form.setError('name', { message: getErrorMessage(error) })
    }
  }

  return (
    <Form {...form}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.stopPropagation()
          void form.handleSubmit(onSubmit)(event)
        }}
        noValidate
      >
        <CustomerFields
          form={form}
          hideKind={hideKind}
          innAction={
            canFill ? (
              <InnLookupButton draft={{ ...(details ?? emptyOrgDetails), ...values }} onApply={applyFound} />
            ) : null
          }
        />
        {details && values.kind === CustomerKind.Organization ? (
          <p className="text-sm text-muted-foreground">
            Остальные реквизиты из ЕГРЮЛ сохранятся в карточке организации.
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onDone(null)}>
            Отмена
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? 'Сохранение…' : 'Сохранить'}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  )
}
