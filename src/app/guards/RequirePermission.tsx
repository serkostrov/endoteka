import { Outlet } from 'react-router-dom'

import { AccessDenied } from '@/components/shared/AccessDenied'
import { useAuth } from '@/features/auth'
import { hasPermission } from '@/features/auth/permissions'
import type { Permission } from '@/lib/constants/permissions'

type RequirePermissionProps = {
  /** Одно право или несколько: хватит любого. */
  permission: Permission | Permission[]
}

export function RequirePermission({ permission }: RequirePermissionProps) {
  const { user } = useAuth()

  const accepted = Array.isArray(permission) ? permission : [permission]
  if (!accepted.some((code) => hasPermission(user, code))) {
    return <AccessDenied />
  }

  return <Outlet />
}
