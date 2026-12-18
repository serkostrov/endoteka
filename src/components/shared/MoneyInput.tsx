import { useRef, useState, type ComponentProps } from 'react'
import { toast } from 'sonner'

import { Input } from '@/components/ui/input'
import { formatMoney, parseMoney } from '@/lib/constants/inventory'

/** Число для правки: без пробелов, дробная часть через запятую, «,00» не пишем. */
function editableText(value: number) {
  return Number.isInteger(value) ? String(value) : String(value).replace('.', ',')
}

/**
 * Поле цены: пока не в фокусе — с пробелами между тысячами, как сумма («45 000,00»).
 * В фокусе — простое число, его удобно набирать. При выходе из поля цена сохраняется.
 */
export function MoneyInput({
  value,
  onCommit,
  priceKey,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'defaultValue' | 'onChange' | 'onFocus' | 'onBlur' | 'type'> & {
  value: number
  onCommit: (value: number) => void
  /** По нему поиск ставит курсор в цену новой строки. */
  priceKey?: string
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  function commit(raw: string) {
    setEditing(null)
    if (raw.trim() === '') {
      return
    }
    const parsed = parseMoney(raw)
    if (parsed === null) {
      toast.error('Цена должна быть числом')
      return
    }
    if (parsed < 0) {
      toast.error('Цена не может быть отрицательной')
      return
    }
    const rounded = Math.round(parsed * 100) / 100
    if (rounded !== value) {
      onCommit(rounded)
    }
  }

  return (
    <Input
      {...props}
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      data-price-key={priceKey}
      value={editing ?? formatMoney(value)}
      onFocus={() => {
        setEditing(editableText(value))
        requestAnimationFrame(() => inputRef.current?.select())
      }}
      onChange={(event) => setEditing(event.target.value.replace(/[^\d.,\s-]/g, ''))}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur()
        } else if (event.key === 'Escape') {
          setEditing(editableText(value))
          requestAnimationFrame(() => inputRef.current?.blur())
        }
        props.onKeyDown?.(event)
      }}
      onBlur={(event) => commit(event.target.value)}
    />
  )
}
