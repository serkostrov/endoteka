import { useState } from 'react'
import { addMonths } from 'date-fns'
import { CalendarDays } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate, toDate, toIsoDate } from '@/lib/utils/date'

export type WarrantyPeriod = { start: string; end: string }

/** Быстрый выбор срока гарантии, в месяцах от даты начала. */
const QUICK_MONTHS = [
  { months: 3, label: '3 месяца' },
  { months: 6, label: '6 месяцев' },
]

/**
 * Срок гарантии при выдаче (17.12.2026): даты меняются по нажатию, как срок в задаче.
 * Окончание можно поставить кнопкой — через 3 или 6 месяцев от даты начала.
 */
export function WarrantyPeriodFields({
  start,
  end,
  onChange,
}: WarrantyPeriod & { onChange: (period: WarrantyPeriod) => void }) {
  const startDate = start ? toDate(start) : null
  const reversed = Boolean(start && end && end < start)

  return (
    <div className="space-y-2">
      <div className="grid rounded-xl border border-[#CED4DA] bg-card sm:grid-cols-2">
        <DateCell
          label="Начало гарантии"
          value={start}
          quick={[{ label: 'Сегодня', date: new Date() }]}
          onChange={(next) => onChange({ start: next, end })}
        />
        <DateCell
          label="Окончание гарантии"
          value={end}
          divider
          quick={QUICK_MONTHS.map(({ months, label }) => ({ label, date: addMonths(startDate ?? new Date(), months) }))}
          onChange={(next) => onChange({ start, end: next })}
        />
      </div>
      {reversed ? <p className="text-sm text-destructive">Окончание гарантии раньше начала.</p> : null}
    </div>
  )
}

function DateCell({
  label,
  value,
  quick,
  divider = false,
  onChange,
}: {
  label: string
  value: string
  quick: { label: string; date: Date }[]
  divider?: boolean
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const selected = value ? toDate(value) : null
  const [month, setMonth] = useState(() => new Date())

  function pick(date: Date) {
    onChange(toIsoDate(date))
    setOpen(false)
  }

  return (
    <div className={divider ? 'flex flex-col items-start gap-1.5 border-t px-4 py-3 sm:border-t-0 sm:border-l' : 'flex flex-col items-start gap-1.5 px-4 py-3'}>
      <span className="text-[11.5px] font-semibold tracking-[0.04em] text-muted-foreground uppercase">{label}</span>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setMonth(selected ?? new Date())
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`${label}: ${selected ? formatDate(selected) : 'не указано'}`}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#F1F3F5] px-2.5 text-sm font-semibold text-[#495057] hover:shadow-[0_0_0_1.5px_#9DBCE8] focus-visible:shadow-[0_0_0_1.5px_var(--primary)] focus-visible:outline-none data-[state=open]:shadow-[0_0_0_1.5px_var(--primary)]"
          >
            <CalendarDays className="size-3.5" aria-hidden="true" />
            {selected ? formatDate(selected) : 'Выберите дату'}
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-auto flex-col gap-3 rounded-[10px] p-3">
          <div className="flex gap-1.5">
            {quick.map((item) => (
              <Button key={item.label} type="button" variant="outline" size="sm" onClick={() => pick(item.date)}>
                {item.label}
              </Button>
            ))}
          </div>
          <Calendar month={month} selected={selected} onMonthChange={setMonth} onSelect={pick} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
