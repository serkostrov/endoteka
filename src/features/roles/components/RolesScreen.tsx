import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/shared/ConfirmDialog'
import { ErrorState } from '@/components/shared/ErrorState'
import { IconActionButton } from '@/components/shared/IconActionButton'
import { LoadingState } from '@/components/shared/LoadingState'
import { PageHeader } from '@/components/shared/PageHeader'
import { PageTabs } from '@/components/shared/PageTabs'
import { SearchInput } from '@/components/shared/SearchInput'
import { Button } from '@/components/ui/button'
import { useAuth, useHasPermission } from '@/features/auth'
import { Permission, Role } from '@/lib/constants/permissions'
import { getErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { sortRoles } from '../access-matrix'
import {
  useAccessMatrix,
  useDeleteRole,
  useRoleHeadcount,
  useRoles,
  useSaveRolePermissions,
} from '../hooks/use-roles'
import type { RoleRecord } from '../services/roles-service'
import { AccessCompareTable } from './AccessCompareTable'
import { CreateRoleSheet } from './CreateRoleSheet'
import { EditRoleSheet } from './EditRoleSheet'
import { RolePowersPanel } from './RolePowersPanel'

/** С какого числа ролей нужен поиск по списку. */
const SEARCH_FROM = 9

const ALL_PERMISSIONS: ReadonlySet<Permission> = new Set(Object.values(Permission))
const NO_PERMISSIONS: ReadonlySet<Permission> = new Set()

function sameCodes(left: ReadonlySet<Permission>, right: ReadonlySet<Permission>) {
  return left.size === right.size && [...left].every((code) => right.has(code))
}

/** Роли слева списком, полномочия выбранной роли справа. Новая роль — новая строка слева. */
export function RolesScreen() {
  const { refreshUser } = useAuth()
  const canUpdate = useHasPermission(Permission.RolesUpdate)
  const rolesQuery = useRoles()
  const matrixQuery = useAccessMatrix()
  const headcountQuery = useRoleHeadcount()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<'powers' | 'compare'>('powers')
  const [search, setSearch] = useState('')
  // Несохранённые правки живут у каждой роли отдельно: можно перейти к другой и вернуться.
  const [drafts, setDrafts] = useState<Map<string, Set<Permission>>>(() => new Map())
  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<RoleRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RoleRecord | null>(null)
  const remove = useDeleteRole()

  const roles = useMemo(() => sortRoles(rolesQuery.data ?? []), [rolesQuery.data])
  const selected = roles.find((role) => role.id === searchParams.get('role')) ?? roles[0]
  const save = useSaveRolePermissions(selected?.id ?? '')

  const error = rolesQuery.error ?? matrixQuery.error
  if (error) {
    return <ErrorState description={getErrorMessage(error)} />
  }
  if (!matrixQuery.data || !selected) {
    return <LoadingState label="Загрузка ролей" />
  }

  const matrix = matrixQuery.data
  const savedCodes = (role: RoleRecord): ReadonlySet<Permission> =>
    role.code === Role.Director ? ALL_PERMISSIONS : (matrix.get(role.id) ?? NO_PERMISSIONS)
  const isDirector = selected.code === Role.Director
  const draft = drafts.get(selected.id)
  const codes = draft ?? savedCodes(selected)

  const query = search.trim().toLocaleLowerCase('ru')
  const visibleRoles = query
    ? roles.filter((role) => role.name.toLocaleLowerCase('ru').includes(query))
    : roles

  function selectRole(roleId: string) {
    setTab('powers')
    setSearchParams({ role: roleId }, { replace: true })
  }

  function setDraft(role: RoleRecord, next: Set<Permission> | null) {
    setDrafts((current) => {
      const map = new Map(current)
      if (!next || sameCodes(next, savedCodes(role))) {
        map.delete(role.id)
      } else {
        map.set(role.id, next)
      }
      return map
    })
  }

  async function handleSave() {
    if (!draft || !selected) {
      return
    }
    try {
      await save.mutateAsync([...draft])
      setDraft(selected, null)
      await refreshUser()
      toast.success(`${selected.name}: полномочия сохранены`)
    } catch (saveError) {
      toast.error(getErrorMessage(saveError))
    }
  }

  async function handleDelete() {
    if (!deleteTarget) {
      return
    }
    try {
      await remove.mutateAsync(deleteTarget.id)
      setDraft(deleteTarget, null)
      setSearchParams({}, { replace: true })
      toast.success('Роль удалена')
      setDeleteTarget(null)
    } catch (deleteError) {
      toast.error(getErrorMessage(deleteError))
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Роли и права" description="Что может каждая роль в программе." />

      <PageTabs
        aria-label="Разделы ролей"
        value={tab}
        onChange={setTab}
        items={[
          { id: 'powers', label: 'Полномочия' },
          { id: 'compare', label: 'Сравнение ролей' },
        ]}
      />

      {tab === 'compare' ? (
        <AccessCompareTable
          roles={roles}
          codesOf={(roleId) => {
            const role = roles.find((item) => item.id === roleId)
            return role ? savedCodes(role) : NO_PERMISSIONS
          }}
          onOpenRole={selectRole}
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <aside className="space-y-2 rounded-xl border bg-card p-2 lg:sticky lg:top-4">
            {roles.length >= SEARCH_FROM ? (
              <SearchInput value={search} onChange={setSearch} label="Поиск роли" placeholder="Найти роль" />
            ) : null}
            <ul className="max-h-72 space-y-0.5 overflow-y-auto lg:max-h-[calc(100dvh-18rem)]">
              {visibleRoles.map((role) => {
                const active = role.id === selected.id
                const people = headcountQuery.data?.get(role.id) ?? 0
                return (
                  <li key={role.id}>
                    <button
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => selectRole(role.id)}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors',
                        active ? 'bg-[#E7F0FB] font-semibold text-[#174EA6]' : 'hover:bg-[#F1F3F5]',
                      )}
                    >
                      <span className="min-w-0 flex-1 break-words">{role.name}</span>
                      {drafts.has(role.id) ? (
                        <span className="size-2 shrink-0 rounded-full bg-[#F59F00]" title="Есть несохранённые изменения">
                          <span className="sr-only">не сохранено</span>
                        </span>
                      ) : null}
                      {headcountQuery.data ? (
                        <span
                          className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums"
                          title={`Сотрудников с этой ролью: ${people}`}
                        >
                          {people}
                        </span>
                      ) : null}
                    </button>
                  </li>
                )
              })}
            </ul>
            {canUpdate ? (
              <Button type="button" variant="outline" size="sm" className="w-full" onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" aria-hidden="true" />
                Новая роль
              </Button>
            ) : null}
          </aside>

          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold tracking-tight">{selected.name}</h2>
                <p className="text-[13.5px] text-muted-foreground">
                  {isDirector
                    ? 'Полный доступ ко всему. Эти полномочия нельзя отключить.'
                    : selected.description || 'Без описания'}
                </p>
              </div>
              {canUpdate && !isDirector ? (
                <div className="flex gap-1">
                  <IconActionButton label="Название и описание" onClick={() => setEditTarget(selected)}>
                    <Pencil />
                  </IconActionButton>
                  {!selected.isSystem ? (
                    <IconActionButton
                      label="Удалить роль"
                      className="text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(selected)}
                    >
                      <Trash2 />
                    </IconActionButton>
                  ) : null}
                </div>
              ) : null}
            </div>

            <RolePowersPanel
              codes={codes}
              readOnly={!canUpdate || isDirector}
              onChange={(next) => setDraft(selected, next)}
            />

            {draft ? (
              <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-end gap-2 rounded-xl border bg-card px-4 py-3 shadow-[0_4px_16px_rgba(33,37,41,.16)]">
                <p className="mr-auto text-[13.5px]">
                  Полномочия изменены. После сохранения они сразу действуют для всех с ролью «{selected.name}».
                </p>
                <Button type="button" variant="outline" onClick={() => setDraft(selected, null)}>
                  Отмена
                </Button>
                <Button type="button" disabled={save.isPending} onClick={() => void handleSave()}>
                  {save.isPending ? 'Сохранение…' : 'Сохранить'}
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      )}

      <CreateRoleSheet open={createOpen} onOpenChange={setCreateOpen} />
      <EditRoleSheet
        role={editTarget}
        open={Boolean(editTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setEditTarget(null)
          }
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Удалить роль"
        description={
          deleteTarget
            ? `«${deleteTarget.name}» будет удалена безвозвратно. Если роль назначена сотрудникам или есть приглашения, удаление не пройдёт.`
            : ''
        }
        confirmLabel="Удалить"
        isPending={remove.isPending}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null)
          }
        }}
        onConfirm={() => void handleDelete()}
      />
    </div>
  )
}
