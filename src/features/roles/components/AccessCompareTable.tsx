import { Fragment, useState } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { Role, type Permission } from '@/lib/constants/permissions'
import { cn } from '@/lib/utils'

import { accessSections, accessValue } from '../access-matrix'
import type { RoleRecord } from '../services/roles-service'
import { AccessMark } from './AccessMark'

/** Сравнение ролей рядом. Роли выбирают сами, поэтому таблица не расползается, сколько бы их ни было. */
export function AccessCompareTable({
  roles,
  codesOf,
  onOpenRole,
}: {
  roles: RoleRecord[]
  codesOf: (roleId: string) => ReadonlySet<Permission>
  onOpenRole: (roleId: string) => void
}) {
  // Руководитель может всё — сравнивать его не с чем, поэтому по умолчанию он скрыт.
  const [hidden, setHidden] = useState<string[]>(() =>
    roles.filter((role) => role.code === Role.Director).map((role) => role.id),
  )
  const [onlyDifferent, setOnlyDifferent] = useState(false)
  const columns = roles
    .filter((role) => !hidden.includes(role.id))
    .map((role) => {
      const codes = codesOf(role.id)
      return { role, has: (permission: Permission) => codes.has(permission) }
    })
  const sections = accessSections
    .map((section) => ({
      title: section.title,
      rows: section.rows
        .map((row) => ({ row, values: columns.map(({ has }) => accessValue(row, has)) }))
        .filter(({ values }) => !onlyDifferent || new Set(values).size > 1),
    }))
    .filter((section) => section.rows.length > 0)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {roles.map((role) => {
          const shown = !hidden.includes(role.id)
          return (
            <button
              key={role.id}
              type="button"
              aria-pressed={shown}
              onClick={() =>
                setHidden((current) =>
                  shown ? [...current, role.id] : current.filter((id) => id !== role.id),
                )
              }
              className={cn(
                'h-8 rounded-lg border px-3 text-[13px] transition-colors',
                shown
                  ? 'border-[#9DBCE8] bg-[#E7F0FB] font-medium text-[#174EA6]'
                  : 'bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              {role.name}
            </button>
          )
        })}
        <label className="ml-auto flex items-center gap-2 text-[13px]">
          <Checkbox checked={onlyDifferent} onCheckedChange={(next) => setOnlyDifferent(next === true)} />
          Только различия
        </label>
      </div>

      {columns.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Выберите роли, которые нужно сравнить.
        </p>
      ) : (
        <div className="max-h-[calc(100dvh-15rem)] min-h-80 overflow-auto rounded-xl border bg-card">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Сравнение полномочий ролей</caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="sticky top-0 left-0 z-30 min-w-72 border-b bg-card px-4 py-3 text-left text-[13px] font-semibold"
                >
                  Действие
                </th>
                {columns.map(({ role }) => (
                  <th
                    key={role.id}
                    scope="col"
                    className="sticky top-0 z-20 min-w-28 border-b bg-card px-2 py-3 text-center align-bottom text-[13px] leading-tight font-semibold"
                  >
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      title="Открыть полномочия роли"
                      onClick={() => onOpenRole(role.id)}
                    >
                      {role.name}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => (
                <Fragment key={section.title}>
                  <tr>
                    <th
                      scope="colgroup"
                      colSpan={columns.length + 1}
                      className="border-b bg-[#F1F3F5] p-0 text-left text-[13px] font-semibold"
                    >
                      <span className="sticky left-0 inline-block px-4 py-2">{section.title}</span>
                    </th>
                  </tr>
                  {section.rows.map(({ row, values }) => (
                    <tr key={row.label} className="group">
                      <th
                        scope="row"
                        className="sticky left-0 z-10 border-b border-border/70 bg-card px-4 py-2 text-left font-normal group-hover:bg-[#F8F9FA]"
                      >
                        {row.label}
                      </th>
                      {values.map((value, index) => (
                        <td
                          key={columns[index]?.role.id}
                          className="border-b border-border/70 px-2 py-2 text-center group-hover:bg-[#F8F9FA]"
                        >
                          <AccessMark value={value} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
