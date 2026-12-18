import { Pin } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

/** Метка «только для заказа»: позиции нет в справочнике. Иконка вместо текста, чтобы не обрезать название. */
export function OrderOnlyMark() {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span
          className="inline-flex size-5 shrink-0 items-center justify-center self-center rounded-md bg-[#F1F3F5] text-[#6C757D]"
          aria-label="Только для заказа"
          role="img"
        >
          <Pin className="size-3" aria-hidden="true" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        Только для заказа — этой позиции нет в справочнике
      </TooltipContent>
    </Tooltip>
  )
}
