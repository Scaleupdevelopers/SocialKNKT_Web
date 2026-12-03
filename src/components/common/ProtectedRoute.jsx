import { Navigate, Outlet } from 'react-router-dom'

import { useProfile } from '../../context/ProfileContext'
import { SessionQueryProvider } from '../../context/SessionQueryProvider'

export function ProtectedRoute() {
  const { authToken } = useProfile()
  if (!authToken) {
    return <Navigate to="/" replace />
  }

  return (
    <SessionQueryProvider key={authToken}>
      <Outlet />
    </SessionQueryProvider>
  )
}
