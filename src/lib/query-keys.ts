export const queryKeys = {
  dashboard: ['dashboard'] as const,
  directorDashboard: ['dashboard', 'director'] as const,
  taskFolders: {
    list: ['task-folders', 'list'] as const,
    items: ['task-folders', 'items'] as const,
    positions: ['task-folders', 'positions'] as const,
    visible: ['tasks', 'visible'] as const,
  },
  users: {
    all: ['users'] as const,
    list: (filters: { search: string; roleId: string; status: string; page: number; pageSize: number }) =>
      ['users', 'list', filters] as const,
  },
  roles: {
    all: ['roles'] as const,
    detail: (id: string) => ['roles', 'detail', id] as const,
    assignable: ['roles', 'assignable'] as const,
  },
  permissions: {
    all: ['permissions'] as const,
  },
  references: {
    all: ['references'] as const,
    sets: ['references', 'sets'] as const,
    items: (setId: string) => ['references', 'items', setId] as const,
    itemsByCode: (code: string) => ['references', 'items-by-code', code] as const,
    itemUsage: (itemId: string) => ['references', 'usage', itemId] as const,
  },
  fields: {
    all: ['fields'] as const,
    entities: ['fields', 'entities'] as const,
    byEntity: (entityCode: string) => ['fields', 'entity', entityCode] as const,
    values: (entityCode: string, recordId: string) =>
      ['fields', 'values', entityCode, recordId] as const,
    usage: (fieldId: string) => ['fields', 'usage', fieldId] as const,
    types: ['fields', 'types'] as const,
    documentPlaceholders: ['fields', 'document-placeholders'] as const,
  },
  customers: {
    all: ['customers'] as const,
    list: (filters: { search: string; page: number; pageSize: number; kind?: string }) =>
      ['customers', 'list', filters] as const,
    search: (filters: { query: string; page: number; pageSize: number }) =>
      ['customers', 'search', filters] as const,
    detail: (id: string) => ['customers', 'detail', id] as const,
    inn: (inn: string) => ['customers', 'inn', inn] as const,
  },
  devices: {
    all: ['devices'] as const,
    list: (filters: { search: string; page: number; pageSize: number | 'all' }) =>
      ['devices', 'list', filters] as const,
    registryGroups: (search: string) => ['devices', 'registry-groups', search] as const,
    registryTree: (search: string) => ['devices', 'registry-tree', search] as const,
    registryPage: (filters: object) => ['devices', 'registry-page', filters] as const,
    registryBrands: (search: string, groupKey: string) =>
      ['devices', 'registry-brands', search, groupKey] as const,
    registryDevices: (search: string, groupKey: string, brandKey: string) =>
      ['devices', 'registry-devices', search, groupKey, brandKey] as const,
    search: (query: string) => ['devices', 'search', query] as const,
    serial: (serial: string) => ['devices', 'serial', serial] as const,
    detail: (id: string) => ['devices', 'detail', id] as const,
    warrantyDefaults: ['devices', 'warranty-defaults'] as const,
    compatibleParts: (referenceItemId: string) =>
      ['devices', 'compatible-parts', referenceItemId] as const,
    compatiblePartGroups: (referenceItemId?: string | null) =>
      ['devices', 'compatible-part-groups', referenceItemId ?? 'all'] as const,
    itemPhotos: (referenceItemId: string) =>
      ['devices', 'item-photos', referenceItemId] as const,
  },
  orders: {
    all: ['orders'] as const,
    list: (filters: unknown) => ['orders', 'list', filters] as const,
    detail: (id: string) => ['orders', 'detail', id] as const,
    transitions: (id: string) => ['orders', 'transitions', id] as const,
    warranty: (id: string) => ['orders', 'warranty', id] as const,
    history: (id: string) => ['orders', 'history', id] as const,
    attachments: (id: string) => ['orders', 'attachments', id] as const,
    diagnostics: (id: string) => ['orders', 'diagnostics', id] as const,
    previewNumber: ['orders', 'preview-number'] as const,
    workflow: ['orders', 'workflow'] as const,
    settings: ['orders', 'settings'] as const,
    statusCatalog: ['orders', 'status-catalog'] as const,
    statusGroups: ['orders', 'status-groups'] as const,
  },
  assemblies: {
    all: ['assemblies'] as const,
    list: (filters: unknown) => ['assemblies', 'list', filters] as const,
    detail: (orderId: string) => ['assemblies', 'detail', orderId] as const,
    journal: (orderId: string) => ['assemblies', 'journal', orderId] as const,
    attachments: (orderId: string) => ['assemblies', 'attachments', orderId] as const,
  },
  inventory: {
    all: ['inventory'] as const,
    purchaseList: ['inventory', 'purchase-list'] as const,
    purchaseRequest: (itemId: string) => ['inventory', 'purchase-request', itemId] as const,
    stock: (filters: {
      search: string
      page: number
      pageSize: number
      stock?: string
      categoryId?: string | null
    }) => ['inventory', 'stock', filters] as const,
    items: (filters: { search: string; page: number; pageSize: number }) =>
      ['inventory', 'items', filters] as const,
    registryCategories: (search: string) => ['inventory', 'registry-categories', search] as const,
    registryItems: (search: string, categoryKey: string) =>
      ['inventory', 'registry-items', search, categoryKey] as const,
    item: (id: string) => ['inventory', 'item', id] as const,
    itemPhotos: (id: string) => ['inventory', 'item-photos', id] as const,
    name: (name: string) => ['inventory', 'name', name] as const,
    barcode: (code: string) => ['inventory', 'barcode', code] as const,
    receipts: (filters: {
      page: number
      pageSize: number
      status?: string
      period?: string
      from?: string | null
      to?: string | null
      sort?: string
      dir?: string
    }) => ['inventory', 'receipts', filters] as const,
    receipt: (id: string) => ['inventory', 'receipt', id] as const,
    writeOffs: (filters: {
      page: number
      pageSize: number
      status?: string
      sort?: string
      dir?: string
    }) => ['inventory', 'write-offs', filters] as const,
    writeOff: (id: string) => ['inventory', 'write-off', id] as const,
    adjustments: (filters: { page: number; pageSize: number }) =>
      ['inventory', 'adjustments', filters] as const,
    counts: (filters: { status: string; page: number; pageSize: number }) =>
      ['inventory', 'counts', filters] as const,
    count: (id: string) => ['inventory', 'count', id] as const,
    countLines: (id: string, filters: { search: string; filter: string; page: number; pageSize: number }) =>
      ['inventory', 'count-lines', id, filters] as const,
    countStatement: (id: string) => ['inventory', 'count-statement', id] as const,
    orderUsage: (orderId: string) => ['inventory', 'order', orderId] as const,
    compatibleTypes: (itemId: string) => ['inventory', 'compatible-types', itemId] as const,
  },
  services: {
    all: ['services'] as const,
    templates: (filters: { search: string; page: number; pageSize: number; activeOnly: boolean }) =>
      ['services', 'templates', filters] as const,
    template: (id: string) => ['services', 'template', id] as const,
    orderLines: (orderId: string) => ['services', 'order', orderId] as const,
  },
  sales: {
    all: ['sales'] as const,
    list: (filters: {
      search: string
      status: string
      page: number
      pageSize: number
      sort?: string
      dir?: string
      period?: string
      from?: string | null
      to?: string | null
    }) => ['sales', 'list', filters] as const,
    detail: (id: string) => ['sales', 'detail', id] as const,
  },
  documents: {
    all: ['documents'] as const,
    list: (filters: {
      search: string
      kind: string
      sourceType?: string
      sourceId?: string | null
      page: number
      pageSize: number
    }) => ['documents', 'list', filters] as const,
    detail: (id: string) => ['documents', 'detail', id] as const,
    templates: (filters: { kind: string; search: string }) =>
      ['documents', 'templates', filters] as const,
    template: (id: string) => ['documents', 'template', id] as const,
    context: (sourceType: string, sourceId: string) =>
      ['documents', 'context', sourceType, sourceId] as const,
  },
  tasks: {
    all: ['tasks'] as const,
    list: (filters: {
      search: string
      assigneeId: string
      status: string
      priority: string
      due: string
      linked: string
      orderId?: string | null
      context?: string
      page: number
      pageSize: number
    }) => ['tasks', 'list', filters] as const,
    detail: (id: string) => ['tasks', 'detail', id] as const,
    openCount: ['tasks', 'open-count'] as const,
  },
  employees: {
    active: ['employees', 'active'] as const,
    avatars: ['employees', 'avatars'] as const,
  },
  audit: {
    all: ['audit'] as const,
    list: (filters: {
      search: string
      actorId: string
      entityType: string
      action: string
      fromDate: string
      toDate: string
      page: number
      pageSize: number
    }) => ['audit', 'list', filters] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    list: ['notifications', 'list'] as const,
    unreadCount: ['notifications', 'unread-count'] as const,
    settings: ['notifications', 'settings'] as const,
    telegram: ['notifications', 'telegram'] as const,
  },
  settings: {
    companyLogo: ['settings', 'company-logo'] as const,
  },
}
