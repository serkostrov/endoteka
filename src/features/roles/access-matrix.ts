import { Permission, Role } from '@/lib/constants/permissions'

/** Что показать в клетке: можно, нельзя или можно с оговоркой. */
export type AccessValue = 'yes' | 'no' | 'own' | 'day' | 'view'

export type HasPermission = (permission: Permission) => boolean

type ScopeOption = { value: AccessValue; label: string; on: Permission[]; off: Permission[] }

export type AccessRow =
  /** Одно право: включено или выключено. */
  | {
      kind: 'toggle'
      label: string
      code: Permission
      /** Без «видеть все заказы» действует только в своих. */
      inOrders?: boolean
      /** База разрешает это право только руководителю. */
      directorOnly?: boolean
    }
  /** Выбор из нескольких ступеней, например «нет — свои — все». */
  | { kind: 'scope'; label: string; value: (has: HasPermission) => AccessValue; options: ScopeOption[] }
  /** Следует из других прав, отдельно не включается. */
  | { kind: 'derived'; label: string; value: (has: HasPermission) => AccessValue; from: string }

export type AccessSection = { title: string; rows: AccessRow[] }

const toggle = (label: string, code: Permission): AccessRow => ({ kind: 'toggle', label, code })

/** Каждое право встречается ровно один раз: страница заменяет прежнюю таблицу галочек целиком. */
export const accessSections: AccessSection[] = [
  {
    title: 'Заказы',
    rows: [
      {
        kind: 'scope',
        label: 'Видеть заказы',
        value: (has) => (!has(Permission.OrdersRead) ? 'no' : has(Permission.OrdersReadAll) ? 'yes' : 'own'),
        options: [
          { value: 'no', label: 'Нет', on: [], off: [Permission.OrdersRead, Permission.OrdersReadAll] },
          { value: 'own', label: 'Свои', on: [Permission.OrdersRead], off: [Permission.OrdersReadAll] },
          { value: 'yes', label: 'Все', on: [Permission.OrdersRead, Permission.OrdersReadAll], off: [] },
        ],
      },
      toggle('Создавать заказ', Permission.OrdersCreate),
      toggle('Менять статус', Permission.OrdersChangeStatus),
      toggle('Назначать ответственного', Permission.OrdersAssign),
      toggle('Записка, комплектация, прибор', Permission.OrdersUpdate),
      toggle('Работы и позиции «только для заказа»', Permission.OrdersEditWork),
      {
        kind: 'derived',
        label: 'Ставить в заказ детали со склада',
        from: '«Работы и позиции» вместе со «Списывать со склада»',
        value: (has) => (has(Permission.OrdersEditWork) && has(Permission.InventoryWriteOff) ? 'yes' : 'no'),
      },
      toggle('Менять цены и сроки', Permission.OrdersEditPrices),
      toggle('Менять закрытый заказ', Permission.OrdersEditClosed),
      toggle('Видеть диагностику', Permission.DiagnosticsRead),
      { kind: 'toggle', label: 'Заполнять диагностику', code: Permission.DiagnosticsUpdate, inOrders: true },
      {
        kind: 'toggle',
        label: 'Комментарии и фото, удалять своё',
        code: Permission.OrdersComment,
        inOrders: true,
      },
      toggle('Удалять заказы и чужие файлы', Permission.OrdersDelete),
      toggle('Очередь ремонта всех инженеров и распределение', Permission.OrdersRepairQueue),
    ],
  },
  {
    title: 'Деньги',
    rows: [
      toggle('Видеть сумму ремонта', Permission.OrdersReadPrices),
      {
        kind: 'derived',
        label: 'Видеть закупочные цены и график',
        from: '«Видеть склад»',
        value: (has) => (has(Permission.InventoryRead) ? 'yes' : 'no'),
      },
      toggle('Видеть прибыль и деньги на Главной', Permission.FinanceRead),
      toggle('Отчёт по ремонтам', Permission.OrdersRepairReport),
    ],
  },
  {
    title: 'Склад',
    rows: [
      toggle('Видеть склад', Permission.InventoryRead),
      toggle('Оформлять приход', Permission.InventoryReceive),
      toggle('Карточки запчастей, список на закупку', Permission.InventoryUpdate),
      toggle('Списывать со склада', Permission.InventoryWriteOff),
      toggle('Инвентаризация', Permission.InventoryCount),
      {
        kind: 'derived',
        label: 'Отменять свой приход или списание',
        from: '«Оформлять приход» или «Списывать со склада»',
        value: (has) =>
          !has(Permission.InventoryReceive) && !has(Permission.InventoryWriteOff)
            ? 'no'
            : has(Permission.InventoryDelete)
              ? 'yes'
              : 'day',
      },
      toggle('Удалять запчасти и чужие документы', Permission.InventoryDelete),
    ],
  },
  {
    title: 'Продажи',
    rows: [
      toggle('Видеть продажи', Permission.SalesRead),
      toggle('Оформлять продажи', Permission.SalesCreate),
      toggle('Менять продажи', Permission.SalesUpdate),
      toggle('Удалять продажи', Permission.SalesDelete),
    ],
  },
  {
    title: 'Приборы',
    rows: [
      toggle('Видеть все приборы и их историю', Permission.DevicesRead),
      toggle('Добавлять прибор', Permission.DevicesCreate),
      toggle('Править карточку прибора', Permission.DevicesUpdate),
      toggle('Карточки моделей, подходящие запчасти', Permission.DevicesEditModels),
      toggle('Удалять приборы', Permission.DevicesDelete),
    ],
  },
  {
    title: 'Клиенты',
    rows: [
      toggle('Видеть клиентов, имя и телефон', Permission.CustomersRead),
      toggle('Добавлять клиентов', Permission.CustomersCreate),
      toggle('Менять клиентов', Permission.CustomersUpdate),
      toggle('Удалять клиентов', Permission.CustomersDelete),
    ],
  },
  {
    title: 'Задачи',
    rows: [
      {
        kind: 'scope',
        label: 'Видеть задачи',
        value: (has) =>
          !has(Permission.TasksRead)
            ? 'no'
            : has(Permission.TasksReadAll) || has(Permission.TasksManageOthers)
              ? 'yes'
              : 'own',
        options: [
          {
            value: 'no',
            label: 'Нет',
            on: [],
            off: [Permission.TasksRead, Permission.TasksReadAll, Permission.TasksManageOthers],
          },
          {
            value: 'own',
            label: 'Свои',
            on: [Permission.TasksRead],
            off: [Permission.TasksReadAll, Permission.TasksManageOthers],
          },
          { value: 'yes', label: 'Все', on: [Permission.TasksRead, Permission.TasksReadAll], off: [] },
        ],
      },
      toggle('Ставить задачи', Permission.TasksCreate),
      toggle('Отмечать и менять свои', Permission.TasksUpdate),
      toggle('Менять чужие', Permission.TasksManageOthers),
      toggle('Удалять задачи', Permission.TasksDelete),
    ],
  },
  {
    title: 'Документы',
    rows: [
      toggle('Видеть документы', Permission.DocumentsRead),
      toggle('Создавать документы', Permission.DocumentsCreate),
      toggle('Печатать', Permission.DocumentsPrint),
      toggle('Менять шаблоны', Permission.DocumentsEditTemplates),
    ],
  },
  {
    title: 'Сотрудники',
    rows: [
      toggle('Видеть сотрудников', Permission.UsersRead),
      toggle('Приглашать сотрудников', Permission.UsersInvite),
      toggle('Менять данные и роль сотрудника', Permission.UsersUpdate),
      toggle('Удалять сотрудников', Permission.UsersDelete),
      toggle('Видеть роли и права', Permission.RolesRead),
      { kind: 'toggle', label: 'Менять роли и права', code: Permission.RolesUpdate, directorOnly: true },
    ],
  },
  {
    title: 'Программа',
    rows: [
      toggle('Рабочий стол', Permission.DashboardRead),
      toggle('Уведомления', Permission.NotificationsRead),
      {
        kind: 'scope',
        label: 'Настройки: маршрут, статусы, поля',
        value: (has) => (has(Permission.SettingsUpdate) ? 'yes' : has(Permission.SettingsRead) ? 'view' : 'no'),
        options: [
          { value: 'no', label: 'Нет', on: [], off: [Permission.SettingsRead, Permission.SettingsUpdate] },
          { value: 'view', label: 'Видит', on: [Permission.SettingsRead], off: [Permission.SettingsUpdate] },
          { value: 'yes', label: 'Меняет', on: [Permission.SettingsRead, Permission.SettingsUpdate], off: [] },
        ],
      },
      toggle('Журнал действий', Permission.AuditRead),
    ],
  },
]

export function accessValue(row: AccessRow, has: HasPermission): AccessValue {
  if (row.kind !== 'toggle') {
    return row.value(has)
  }
  if (!has(row.code)) {
    return 'no'
  }
  return row.inOrders && !has(Permission.OrdersReadAll) ? 'own' : 'yes'
}

/** Порядок ролей; новые роли идут следом по алфавиту. */
const ROLE_ORDER: string[] = [
  Role.Director,
  Role.Manager,
  Role.Storekeeper,
  Role.ChiefEngineer,
  'inzhener_diagnost',
  Role.DiagnosticEngineer,
  Role.ExternalEngineer,
  Role.Guest,
]

export function sortRoles<T extends { code: string; name: string }>(roles: T[]): T[] {
  const place = (code: string) => {
    const index = ROLE_ORDER.indexOf(code)
    return index === -1 ? ROLE_ORDER.length : index
  }
  return [...roles].sort(
    (left, right) => place(left.code) - place(right.code) || left.name.localeCompare(right.name, 'ru'),
  )
}
