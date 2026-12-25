import { Navigate, Outlet, useLocation } from "react-router-dom";

import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";
import type { UserRole } from "@/schemas/auth";

export interface ProtectedRouteProps {
  allowedRoles?: ReadonlyArray<UserRole>;
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Validando sessão"
        className="min-h-screen bg-background"
      >
        <div className="flex h-14 items-center justify-between border-b border-white/10 bg-header-dark px-4 md:px-6">
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-3.5 w-24 bg-white/15" />
            <span className="h-4 w-px bg-white/20" aria-hidden="true" />
            <Skeleton className="h-4 w-24 bg-white/15" />
          </div>
          <Skeleton className="h-9 w-9 rounded-full bg-white/15" />
        </div>

        <div className="flex min-h-[calc(100vh-3.5rem)]">
          <div className="hidden w-56 shrink-0 border-r border-slate-200 bg-card p-3 lg:block">
            <div className="space-y-2">
              <Skeleton className="h-9 w-full rounded-md" />
              <Skeleton className="h-9 w-full rounded-md" />
            </div>
          </div>

          <div className="min-w-0 flex-1">
            <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
              <div className="space-y-2">
                <Skeleton className="h-7 w-52" />
                <Skeleton className="h-4 w-80 max-w-full" />
              </div>

              <div className="rounded-lg border border-slate-200 bg-card p-6 shadow-xs">
                <div className="flex items-start gap-3">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-md" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-60 max-w-full" />
                    <Skeleton className="h-4 w-96 max-w-full" />
                  </div>
                </div>
                <div className="mt-5 space-y-2.5">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (
    allowedRoles &&
    allowedRoles.length > 0 &&
    !allowedRoles.includes(user.role)
  ) {
    return <Navigate to="/demands" replace />;
  }

  return <Outlet />;
}
