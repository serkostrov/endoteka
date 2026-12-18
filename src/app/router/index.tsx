import { Navigate, createBrowserRouter, RouterProvider, useParams } from 'react-router-dom'

import { GuestOnly } from '@/app/guards/GuestOnly'
import { RequireAuth } from '@/app/guards/RequireAuth'
import { RequirePermission } from '@/app/guards/RequirePermission'
import { AppLayout } from '@/app/layouts/AppLayout'
import { AuthLayout } from '@/app/layouts/AuthLayout'
import { Permission } from '@/lib/constants/permissions'
import { routes } from '@/lib/constants/routes'
import { lazyNamedPage } from '@/lib/lazy-page'
import { AuthCallbackPage } from '@/pages/AuthCallbackPage'
import { LoginPage } from '@/pages/LoginPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { SetPasswordPage } from '@/pages/SetPasswordPage'

const DashboardPage = lazyNamedPage(() => import('@/pages/DashboardPage'), 'DashboardPage')
const OrderNewPage = lazyNamedPage(() => import('@/pages/OrderNewPage'), 'OrderNewPage')
const OrdersPage = lazyNamedPage(() => import('@/pages/OrdersPage'), 'OrdersPage')
const AssembliesPage = lazyNamedPage(() => import('@/pages/AssembliesPage'), 'AssembliesPage')
const RepairQueuePage = lazyNamedPage(() => import('@/pages/RepairQueuePage'), 'RepairQueuePage')
const RepairReportPage = lazyNamedPage(() => import('@/pages/RepairReportPage'), 'RepairReportPage')
const TasksPage = lazyNamedPage(() => import('@/pages/TasksPage'), 'TasksPage')
const CustomersPage = lazyNamedPage(() => import('@/pages/CustomersPage'), 'CustomersPage')
const DevicesPage = lazyNamedPage(() => import('@/pages/DevicesPage'), 'DevicesPage')
const InventoryPage = lazyNamedPage(() => import('@/pages/InventoryPage'), 'InventoryPage')
const InventoryItemsPage = lazyNamedPage(() => import('@/pages/InventoryItemsPage'), 'InventoryItemsPage')
const InventoryReceiptsPage = lazyNamedPage(() => import('@/pages/InventoryReceiptsPage'), 'InventoryReceiptsPage')
const InventoryWriteOffsPage = lazyNamedPage(() => import('@/pages/InventoryWriteOffsPage'), 'InventoryWriteOffsPage')
const InventoryCountsPage = lazyNamedPage(() => import('@/pages/InventoryCountsPage'), 'InventoryCountsPage')
const SalesPage = lazyNamedPage(() => import('@/pages/SalesPage'), 'SalesPage')
const DocumentTemplatesPage = lazyNamedPage(() => import('@/pages/DocumentTemplatesPage'), 'DocumentTemplatesPage')
const DocumentTemplatePage = lazyNamedPage(() => import('@/pages/DocumentTemplatePage'), 'DocumentTemplatePage')
const DocumentTemplatePrintPage = lazyNamedPage(
  () => import('@/pages/DocumentTemplatePrintPage'),
  'DocumentTemplatePrintPage',
)
const DocumentsPage = lazyNamedPage(() => import('@/pages/DocumentsPage'), 'DocumentsPage')
const DocumentPrintPage = lazyNamedPage(() => import('@/pages/DocumentPrintPage'), 'DocumentPrintPage')
const DocumentDetailPage = lazyNamedPage(() => import('@/pages/DocumentDetailPage'), 'DocumentDetailPage')
const UsersPage = lazyNamedPage(() => import('@/pages/UsersPage'), 'UsersPage')
const RolesPage = lazyNamedPage(() => import('@/pages/RolesPage'), 'RolesPage')
const RoleDetailPage = lazyNamedPage(() => import('@/pages/RoleDetailPage'), 'RoleDetailPage')
const SettingsPage = lazyNamedPage(() => import('@/pages/SettingsPage'), 'SettingsPage')
const ReferencesPage = lazyNamedPage(() => import('@/pages/ReferencesPage'), 'ReferencesPage')
const ReferenceSetPage = lazyNamedPage(() => import('@/pages/ReferenceSetPage'), 'ReferenceSetPage')
const FieldEntitiesPage = lazyNamedPage(() => import('@/pages/FieldEntitiesPage'), 'FieldEntitiesPage')
const EntityFieldsPage = lazyNamedPage(() => import('@/pages/EntityFieldsPage'), 'EntityFieldsPage')
const OrderWorkflowPage = lazyNamedPage(() => import('@/pages/OrderWorkflowPage'), 'OrderWorkflowPage')
const OrderStatusesPage = lazyNamedPage(() => import('@/pages/OrderStatusesPage'), 'OrderStatusesPage')
const ServiceTemplatesPage = lazyNamedPage(() => import('@/pages/ServiceTemplatesPage'), 'ServiceTemplatesPage')
const NotificationSettingsPage = lazyNamedPage(
  () => import('@/pages/NotificationSettingsPage'),
  'NotificationSettingsPage',
)
const CompatiblePartGroupsPage = lazyNamedPage(
  () => import('@/pages/CompatiblePartGroupsPage'),
  'CompatiblePartGroupsPage',
)
const AuditLogPage = lazyNamedPage(() => import('@/pages/AuditLogPage'), 'AuditLogPage')

function LegacyDocumentTemplateRedirect() {
  const { id } = useParams()
  return <Navigate to={routes.documentTemplate.replace(':id', id ?? '')} replace />
}

function LegacyDocumentTemplatePrintRedirect() {
  const { id } = useParams()
  return <Navigate to={routes.documentTemplatePrint.replace(':id', id ?? '')} replace />
}

function DetailSheetRedirect({ listPath, param }: { listPath: string; param: string }) {
  const { id } = useParams()
  if (!id) {
    return <Navigate to={listPath} replace />
  }
  return <Navigate to={`${listPath}?${param}=${encodeURIComponent(id)}`} replace />
}


const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      {
        element: <AuthLayout />,
        children: [{ path: routes.login, element: <LoginPage /> }],
      },
    ],
  },
  {
    element: <AuthLayout />,
    children: [{ path: routes.authCallback, element: <AuthCallbackPage /> }],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AuthLayout />,
        children: [{ path: routes.setPassword, element: <SetPasswordPage /> }],
      },
      {
        element: <AppLayout />,
        children: [
          {
            element: <RequirePermission permission={Permission.DashboardRead} />,
            children: [{ path: routes.home, element: <DashboardPage /> }],
          },
          {
            element: <RequirePermission permission={Permission.OrdersCreate} />,
            children: [{ path: routes.ordersNew, element: <OrderNewPage /> }],
          },
          {
            element: <RequirePermission permission={Permission.OrdersRead} />,
            children: [
              { path: routes.orders, element: <OrdersPage /> },
              { path: routes.repairQueue, element: <RepairQueuePage /> },
              { path: routes.order, element: <DetailSheetRedirect listPath={routes.orders} param="order" /> },
              { path: routes.assemblies, element: <AssembliesPage /> },
              {
                path: routes.assembly,
                element: <DetailSheetRedirect listPath={routes.assemblies} param="assembly" />,
              },
            ],
          },
          {
            element: <RequirePermission permission={Permission.OrdersRepairReport} />,
            children: [{ path: routes.repairReport, element: <RepairReportPage /> }],
          },
          {
            element: <RequirePermission permission={Permission.TasksRead} />,
            children: [
              { path: routes.tasks, element: <TasksPage /> },
              { path: routes.task, element: <DetailSheetRedirect listPath={routes.tasks} param="task" /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.CustomersRead} />,
            children: [
              { path: routes.customers, element: <CustomersPage /> },
              { path: routes.customer, element: <DetailSheetRedirect listPath={routes.customers} param="customer" /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.DevicesRead} />,
            children: [
              { path: routes.devices, element: <DevicesPage /> },
              { path: routes.device, element: <DetailSheetRedirect listPath={routes.devices} param="device" /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.InventoryRead} />,
            children: [
              { path: routes.inventory, element: <InventoryPage /> },
              { path: routes.inventoryItems, element: <InventoryItemsPage /> },
              { path: routes.inventoryItem, element: <DetailSheetRedirect listPath={routes.inventoryItems} param="item" /> },
            ],
          },
          {
            element: <RequirePermission permission={[Permission.InventoryReceive, Permission.FinanceRead]} />,
            children: [{ path: routes.inventoryReceipts, element: <InventoryReceiptsPage /> }],
          },
          {
            element: <RequirePermission permission={[Permission.InventoryWriteOff, Permission.FinanceRead]} />,
            children: [{ path: routes.inventoryWriteOffs, element: <InventoryWriteOffsPage /> }],
          },
          {
            element: <RequirePermission permission={[Permission.InventoryCount, Permission.FinanceRead]} />,
            children: [
              { path: routes.inventoryCounts, element: <InventoryCountsPage /> },
              { path: routes.inventoryCount, element: <DetailSheetRedirect listPath={routes.inventoryCounts} param="count" /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.SalesRead} />,
            children: [
              { path: routes.sales, element: <SalesPage /> },
              { path: routes.sale, element: <DetailSheetRedirect listPath={routes.sales} param="sale" /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.DocumentsEditTemplates} />,
            children: [
              { path: routes.documentTemplates, element: <DocumentTemplatesPage /> },
              { path: routes.documentTemplate, element: <DocumentTemplatePage /> },
              { path: routes.documentTemplatePrint, element: <DocumentTemplatePrintPage /> },
              { path: '/documents/templates/:id/print', element: <LegacyDocumentTemplatePrintRedirect /> },
              { path: '/documents/templates/:id', element: <LegacyDocumentTemplateRedirect /> },
              { path: '/documents/templates', element: <Navigate to={routes.documentTemplates} replace /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.DocumentsRead} />,
            children: [
              { path: routes.documents, element: <DocumentsPage /> },
              { path: routes.documentPrint, element: <DocumentPrintPage /> },
              { path: routes.document, element: <DocumentDetailPage /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.UsersRead} />,
            children: [{ path: routes.users, element: <UsersPage /> }],
          },
          {
            element: <RequirePermission permission={Permission.RolesRead} />,
            children: [
              { path: routes.roles, element: <RolesPage /> },
              { path: routes.role, element: <RoleDetailPage /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.SettingsRead} />,
            children: [
              { path: routes.settings, element: <SettingsPage /> },
              { path: routes.settingsReferences, element: <ReferencesPage /> },
              { path: routes.settingsReference, element: <ReferenceSetPage /> },
              { path: routes.settingsFields, element: <FieldEntitiesPage /> },
              { path: routes.settingsFieldEntity, element: <EntityFieldsPage /> },
              { path: routes.settingsOrders, element: <OrderWorkflowPage /> },
              { path: routes.settingsOrderStatuses, element: <OrderStatusesPage /> },
              { path: routes.settingsNotifications, element: <NotificationSettingsPage /> },
              { path: routes.settingsCompatiblePartGroups, element: <CompatiblePartGroupsPage /> },
              { path: routes.settingsServiceTemplates, element: <ServiceTemplatesPage /> },
            ],
          },
          {
            element: <RequirePermission permission={Permission.AuditRead} />,
            children: [
              {
                path: routes.auditLog,
                element: <AuditLogPage />,
              },
            ],
          },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])

export function AppRouter() {
  return <RouterProvider router={router} />
}
