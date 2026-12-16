import { Navigate, useParams } from 'react-router-dom'

import { routes } from '@/lib/constants/routes'

/** Прежний адрес роли: теперь она открывается на общей странице. */
export function RoleDetailPage() {
  const { id } = useParams()
  return <Navigate to={id ? `${routes.roles}?role=${id}` : routes.roles} replace />
}
