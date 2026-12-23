import type { Control, FieldPath, FieldValues } from 'react-hook-form'

import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'

/** Закупочная стоимость услуги или позиции «только для заказа»: нужна для расчётной прибыли. */
export function LineCostField<T extends FieldValues>({
  control,
  name,
  disabled,
}: {
  control: Control<T>
  name: FieldPath<T>
  disabled?: boolean
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>Закупочная стоимость за 1 шт</FormLabel>
          <FormControl>
            <Input
              type="number"
              min={0}
              step="0.01"
              className="tabular-nums"
              disabled={disabled}
              value={Number.isFinite(field.value) ? field.value : ''}
              onChange={(event) => field.onChange(Number(event.target.value))}
              onBlur={field.onBlur}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
