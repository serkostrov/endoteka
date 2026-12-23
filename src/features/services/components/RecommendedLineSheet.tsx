import { useEffect } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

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
import { Textarea } from '@/components/ui/textarea'
import type { RecommendedDraftLine } from '@/features/orders/lib/recommended-draft'

import { LineCostField } from './LineCostField'
import { useCanSeeLineCosts } from '../hooks/use-line-costs'

const schema = z.object({
  name: z.string().trim().min(1, 'Укажите наименование'),
  description: z.string(),
  unitPrice: z.number().min(0, 'Цена не может быть отрицательной'),
  unitCost: z.number().min(0, 'Стоимость не может быть отрицательной'),
  quantity: z.number().int('Количество должно быть целым числом').positive('Количество должно быть больше нуля'),
})

type Values = z.infer<typeof schema>

export type RecommendedLinePatch = {
  name: string
  description?: string
  quantity: number
  unitPrice: number
  unitCost: number
}

/**
 * Панель справа для позиции «только для заказа» в рекомендованном ремонте — та же, что в минимальном.
 * Название, количество и цена в одном месте. Правка ложится в черновик и сохраняется кнопкой «Сохранить».
 */
export function RecommendedLineSheet({
  line,
  open,
  onOpenChange,
  canEdit,
  canEditPrice,
  seePrices,
  onApply,
}: {
  line: RecommendedDraftLine | null
  open: boolean
  onOpenChange: (open: boolean) => void
  canEdit: boolean
  canEditPrice: boolean
  seePrices: boolean
  onApply: (patch: RecommendedLinePatch) => void
}) {
  const canSeeCosts = useCanSeeLineCosts()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', description: '', unitPrice: 0, unitCost: 0, quantity: 1 },
  })

  useEffect(() => {
    if (!open || !line) {
      return
    }
    form.reset({
      name: line.name,
      description: line.description ?? '',
      unitPrice: line.unitPrice,
      unitCost: line.unitCost,
      quantity: line.quantity,
    })
  }, [form, open, line])

  if (!line) {
    return null
  }

  const isService = line.kind === 'service'
  const dirty = form.formState.isDirty

  return (
    <Sheet open={open} dirty={dirty} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{isService ? 'Услуга рекомендованного ремонта' : 'Позиция рекомендованного ремонта'}</SheetTitle>
          <SheetDescription>
            Позиция только для этого заказа, в справочник не попадает. Изменения применятся после
            сохранения заказа.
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
              onApply({
                name: values.name.trim(),
                ...(isService ? { description: values.description.trim() } : {}),
                quantity: values.quantity,
                unitPrice: values.unitPrice,
                unitCost: values.unitCost,
              })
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
                    <Input {...field} autoComplete="off" disabled={!canEdit} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            {isService ? (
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
                        disabled={!canEdit}
                        placeholder="Необязательно"
                        className="field-sizing-content min-h-9 max-h-32 resize-none overflow-y-auto py-1.5 leading-5"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              {seePrices ? (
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
                          disabled={!canEdit || !canEditPrice}
                          value={Number.isFinite(field.value) ? field.value : ''}
                          onChange={(event) => field.onChange(Number(event.target.value))}
                          onBlur={field.onBlur}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ) : null}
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
                        disabled={!canEdit}
                        value={Number.isFinite(field.value) ? field.value : ''}
                        onChange={(event) => field.onChange(Number(event.target.value))}
                        onBlur={field.onBlur}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              {canSeeCosts ? <LineCostField control={form.control} name="unitCost" disabled={!canEdit} /> : null}
            </div>
            <SheetFooter className="px-0">
              <SheetClose asChild>
                <Button type="button" variant="outline">
                  {dirty ? 'Отмена' : 'Закрыть'}
                </Button>
              </SheetClose>
              {dirty ? <Button type="submit">Готово</Button> : null}
            </SheetFooter>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  )
}
