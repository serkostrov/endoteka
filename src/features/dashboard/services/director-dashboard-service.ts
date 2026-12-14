import { toAppError } from '@/lib/errors'
import { getSupabase } from '@/lib/supabase/client'
import type { Json } from '@/types/database'

/** Этапы воронки (соответствие статусам — в app_settings.director_dashboard). */
export type DirectorStage = 'diagnostics' | 'approval' | 'repair' | 'ready' | 'awaiting_payment'

export const directorFunnelStages: DirectorStage[] = [
  'diagnostics',
  'approval',
  'repair',
  'ready',
  'awaiting_payment',
]

export type DirectorDirection = {
  code: string
  name: string
  visible: boolean
  /** id групп из справочника «Группы приборов» — для фильтра списка заказов. */
  groupIds: string[]
}

export type DirectorUrgentOrder = {
  id: string
  number: string
  customerName: string
  model: string
  stage: string
  deadline: string | null
  days: number
}

export type DirectorRevenueMonth = {
  /** Первое число месяца, YYYY-MM-DD. */
  month: string
  total: number
  orders: number
}

export type DirectorDashboard = {
  today: string
  stages: Record<string, string[]>
  settings: { debtDays: number; soonDays: number }
  directions: DirectorDirection[]
  /** funnel[direction][stage] = число заказов */
  funnel: Record<string, Partial<Record<DirectorStage, number>>>
  money: {
    awaitingSum: number
    awaitingCount: number
    awaitingOldSum: number
    awaitingOldCount: number
    awaitingUnknownCount: number
    agreedSum: number
    agreedCount: number
    revenue: DirectorRevenueMonth[]
  }
  deadlines: {
    overdue: number
    soon: number
    items: DirectorUrgentOrder[]
  }
}

type JsonRecord = Record<string, Json | undefined>

function rec(value: Json | undefined | null): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

function arr(value: Json | undefined): Json[] {
  return Array.isArray(value) ? value : []
}

function str(value: Json | undefined, fallback = '') {
  return typeof value === 'string' ? value : fallback
}

function num(value: Json | undefined) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function strings(value: Json | undefined) {
  return arr(value).filter((item): item is string => typeof item === 'string')
}

function isStage(value: string): value is DirectorStage {
  return (directorFunnelStages as string[]).includes(value)
}

export async function getDirectorDashboard(): Promise<DirectorDashboard> {
  const { data, error } = await getSupabase().rpc('get_director_dashboard')

  if (error) {
    throw toAppError(error, 'Не удалось загрузить рабочий стол.')
  }

  const root = rec(data)
  const settings = rec(root.settings)
  const money = rec(root.money)
  const deadlines = rec(root.deadlines)

  const stages: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(rec(root.stages))) {
    stages[key] = strings(value)
  }

  const funnel: DirectorDashboard['funnel'] = {}
  for (const raw of arr(root.funnel)) {
    const row = rec(raw)
    const direction = str(row.direction)
    const stage = str(row.stage)
    if (!direction || !isStage(stage)) continue
    funnel[direction] ??= {}
    funnel[direction][stage] = num(row.count)
  }

  return {
    today: str(root.today),
    stages,
    settings: {
      debtDays: num(settings.debt_days) || 30,
      soonDays: num(settings.soon_days) || 3,
    },
    directions: arr(root.directions).map((raw) => {
      const row = rec(raw)
      return {
        code: str(row.code),
        name: str(row.name),
        visible: row.visible !== false,
        groupIds: strings(row.group_ids),
      }
    }),
    funnel,
    money: {
      awaitingSum: num(money.awaiting_sum),
      awaitingCount: num(money.awaiting_count),
      awaitingOldSum: num(money.awaiting_old_sum),
      awaitingOldCount: num(money.awaiting_old_count),
      awaitingUnknownCount: num(money.awaiting_unknown_count),
      agreedSum: num(money.agreed_sum),
      agreedCount: num(money.agreed_count),
      revenue: arr(money.revenue).map((raw) => {
        const row = rec(raw)
        return { month: str(row.month), total: num(row.total), orders: num(row.orders) }
      }),
    },
    deadlines: {
      overdue: num(deadlines.overdue),
      soon: num(deadlines.soon),
      items: arr(deadlines.items).map((raw) => {
        const row = rec(raw)
        return {
          id: str(row.id),
          number: str(row.number),
          customerName: str(row.customer_name),
          model: str(row.model),
          stage: str(row.stage),
          deadline: typeof row.deadline === 'string' ? row.deadline : null,
          days: num(row.days),
        }
      }),
    },
  }
}
