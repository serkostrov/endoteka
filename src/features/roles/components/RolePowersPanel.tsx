import { Switch } from '@/components/ui/switch'
import type { Permission } from '@/lib/constants/permissions'
import { cn } from '@/lib/utils'

import { accessSections, accessValue, type AccessRow } from '../access-matrix'
import { AccessMark } from './AccessMark'

/** Все полномочия одной роли. Правка на месте, сохраняет страница. */
export function RolePowersPanel({
  codes,
  readOnly,
  onChange,
}: {
  codes: ReadonlySet<Permission>
  readOnly: boolean
  onChange: (next: Set<Permission>) => void
}) {
  const has = (permission: Permission) => codes.has(permission)

  function apply(on: Permission[], off: Permission[]) {
    const next = new Set(codes)
    off.forEach((code) => next.delete(code))
    on.forEach((code) => next.add(code))
    onChange(next)
  }

  return (
    <div className="gap-4 xl:columns-2">
      {accessSections.map((section) => (
        <section key={section.title} className="mb-4 break-inside-avoid rounded-xl border bg-card px-4 py-3">
          <h3 className="mb-1 text-sm font-semibold">{section.title}</h3>
          <div className="divide-y divide-border/60">
            {section.rows.map((row) => (
              <div key={row.label} className="flex min-h-10 items-center justify-between gap-3 py-1.5">
                <RowLabel row={row} />
                <RowControl row={row} has={has} readOnly={readOnly} onApply={apply} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function RowLabel({ row }: { row: AccessRow }) {
  const note =
    row.kind === 'derived'
      ? `Следует из: ${row.from}`
      : row.kind === 'toggle' && row.directorOnly
        ? 'Только у руководителя'
        : null
  return (
    <span className="min-w-0 text-[13.5px] leading-snug">
      {row.label}
      {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
    </span>
  )
}

function RowControl({
  row,
  has,
  readOnly,
  onApply,
}: {
  row: AccessRow
  has: (permission: Permission) => boolean
  readOnly: boolean
  onApply: (on: Permission[], off: Permission[]) => void
}) {
  const value = accessValue(row, has)

  if (readOnly || row.kind === 'derived' || (row.kind === 'toggle' && row.directorOnly)) {
    return (
      <span className="shrink-0">
        <AccessMark value={value} />
      </span>
    )
  }

  if (row.kind === 'scope') {
    return (
      <div role="radiogroup" aria-label={row.label} className="flex shrink-0 rounded-lg bg-[#F1F3F5] p-0.5">
        {row.options.map((option) => {
          const selected = option.value === value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onApply(option.on, option.off)}
              className={cn(
                'h-7 rounded-md px-2.5 text-xs transition-colors',
                selected
                  ? 'bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(33,37,41,.12)]'
                  : 'text-[#495057] hover:text-foreground',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <span className="flex shrink-0 items-center gap-2">
      {value === 'own' ? <AccessMark value="own" /> : null}
      <Switch
        aria-label={row.label}
        checked={has(row.code)}
        onCheckedChange={(checked) => onApply(checked ? [row.code] : [], checked ? [] : [row.code])}
      />
    </span>
  )
}
