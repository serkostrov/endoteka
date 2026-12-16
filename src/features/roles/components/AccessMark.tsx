import { Check } from 'lucide-react'

import { cn } from '@/lib/utils'

import type { AccessValue } from '../access-matrix'

const PARTIAL: Record<Exclude<AccessValue, 'yes' | 'no'>, { text: string; hint: string }> = {
  own: { text: 'свои', hint: 'Только свои: где сотрудник ответственный, исполнитель или автор задачи' },
  day: { text: 'сутки', hint: 'Только своё и в течение суток' },
  view: { text: 'видит', hint: 'Только просмотр' },
}

export function AccessMark({ value }: { value: AccessValue }) {
  if (value === 'yes') {
    return (
      <span className="inline-flex size-6 items-center justify-center rounded-md bg-[#E6F4EA] text-[#1E6B30]">
        <Check className="size-4" aria-hidden="true" />
        <span className="sr-only">можно</span>
      </span>
    )
  }
  if (value === 'no') {
    return (
      <span className="inline-flex size-6 items-center justify-center text-[#ADB5BD]">
        <span aria-hidden="true">—</span>
        <span className="sr-only">нельзя</span>
      </span>
    )
  }
  return (
    <span
      title={PARTIAL[value].hint}
      className={cn(
        'inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold',
        value === 'view' ? 'bg-[#F1F3F5] text-[#495057]' : 'bg-[#FFF0D6] text-[#8A4B00]',
      )}
    >
      {PARTIAL[value].text}
    </span>
  )
}
