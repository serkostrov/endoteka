import { cn } from '@/lib/utils'

import { completenessTone, formatCompletenessPct } from '../lib/completeness'

const toneColor = {
  danger: '#C2410C',
  warning: '#B7791F',
  success: '#2F7A4D',
} as const

/** Комплектность сборки: тонкая полоса + процент (спокойнее, чем цветная плашка). */
export function AssemblyCompletenessBar({ pct, className }: { pct: number; className?: string }) {
  const tone = completenessTone(pct)
  const width = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0))
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <div className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-[#E9ECEF]">
        <div className="h-full rounded-full" style={{ width: `${width}%`, backgroundColor: toneColor[tone] }} />
      </div>
      <span className="w-12 shrink-0 text-right text-[13px] font-semibold tabular-nums" style={{ color: toneColor[tone] }}>
        {formatCompletenessPct(pct)}
      </span>
    </div>
  )
}
