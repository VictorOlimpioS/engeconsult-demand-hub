import { Suspense, lazy } from "react";
import { Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AppShell } from "@/components/layout/AppShell";
import { Skeleton } from "@/components/ui/skeleton";
import { DemandsPage } from "@/pages/DemandsPage";
import { LoginPage } from "@/pages/LoginPage";

const InsightsPage = lazy(() => import("@/pages/InsightsPage"));

function InsightsRouteFallback() {
  return (
    <section
      className="space-y-6"
      aria-busy="true"
      aria-label="Carregando painel de insights"
    >
      <div className="space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
        <Skeleton className="h-28 rounded-lg" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </section>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/demands" element={<DemandsPage />} />
          <Route
            path="/insights"
            element={
              <Suspense fallback={<InsightsRouteFallback />}>
                <InsightsPage />
              </Suspense>
            }
          />
        </Route>
      </Route>

      <Route path="/" element={<Navigate to="/demands" replace />} />
      <Route path="*" element={<Navigate to="/demands" replace />} />
    </Routes>
  );
}
