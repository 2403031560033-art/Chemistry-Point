import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '../api/types';
import { DEFAULT_INSTITUTE_NAME } from '../brand/useInstituteBrand';
import { useAuth } from './AuthContext';

interface ProtectedRouteProps {
  allowedRoles?: readonly Role[];
  allowDuringPasswordChange?: boolean;
  children: ReactNode;
}

/**
 * Frontend route guard (UX only; the backend enforces permissions on every endpoint).
 * - Unauthenticated -> /sign-in
 * - Wrong role -> /unauthorized (403)
 * - mustChangePassword -> /change-password
 */
export function ProtectedRoute({
  allowedRoles,
  allowDuringPasswordChange = false,
  children,
}: ProtectedRouteProps) {
  const { user, isBootstrapping } = useAuth();
  const location = useLocation();

  if (isBootstrapping) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen flex-col items-center justify-center gap-2 bg-brand-beige text-brand-text"
      >
        <div className="p-2">
          <img
            src="/brand/logo-brown.png"
            alt={`${DEFAULT_INSTITUTE_NAME} logo`}
            width={39}
            height={40}
            className="h-10 w-auto object-contain"
          />
        </div>
        <p className="text-sm font-medium text-brand-muted">Checking your session…</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/sign-in" state={{ from: location.pathname }} replace />;
  }

  if (user.mustChangePassword && !allowDuringPasswordChange) {
    return <Navigate to="/change-password" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <>{children}</>;
}
