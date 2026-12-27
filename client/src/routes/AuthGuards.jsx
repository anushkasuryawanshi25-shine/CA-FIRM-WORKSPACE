import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/features/auth/AuthContext';
import { ROLE_DEFAULT_HOME } from '@/lib/redirects';
import { BrandMark } from '@/components/common/BrandMark';
import { LoadingState } from '@/components/common/FeedbackStates';

function SessionInitScreen() {
  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex justify-center">
          <BrandMark tone="light" size="md" />
        </div>
        <LoadingState rows={3} />
        <p className="text-center text-xs text-slate-500">Verifying workspace session...</p>
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const { isLoading, isAuthenticated, sessionExpired } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <SessionInitScreen />;
  }

  if (!isAuthenticated) {
    const loginPath = sessionExpired ? '/login?reason=session_expired' : '/login';
    return <Navigate to={loginPath} replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

export function RoleRoute({ allowedRoles }) {
  const { user } = useAuth();

  if (!user || !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <Outlet />;
}

export function PublicOnlyRoute() {
  const { isLoading, isAuthenticated, user } = useAuth();

  if (isLoading) {
    return <SessionInitScreen />;
  }

  if (isAuthenticated && user) {
    return <Navigate to={ROLE_DEFAULT_HOME[user.role] || '/'} replace />;
  }

  return <Outlet />;
}

export function RoleHomeRedirect() {
  const { isLoading, isAuthenticated, user } = useAuth();

  if (isLoading) {
    return <SessionInitScreen />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  return <Navigate to={ROLE_DEFAULT_HOME[user.role] || '/login'} replace />;
}
