import { Navigate, Route, Routes } from "react-router-dom";

import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AppShell } from "@/components/layout/AppShell";
import { DemandsPage } from "@/pages/DemandsPage";
import { InsightsPage } from "@/pages/InsightsPage";
import { LoginPage } from "@/pages/LoginPage";

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route path="/demands" element={<DemandsPage />} />
          <Route path="/insights" element={<InsightsPage />} />
        </Route>
      </Route>

      <Route path="/" element={<Navigate to="/demands" replace />} />
      <Route path="*" element={<Navigate to="/demands" replace />} />
    </Routes>
  );
}
