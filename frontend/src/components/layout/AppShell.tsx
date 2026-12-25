import { useEffect, useState } from "react";
import {
  BarChart3,
  ClipboardList,
  LogOut,
  Menu,
  User,
  X,
} from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/schemas/auth";

const NAVIGATION_ITEMS = [
  {
    to: "/demands",
    label: "Demandas",
    icon: ClipboardList,
  },
  {
    to: "/insights",
    label: "Insights",
    icon: BarChart3,
  },
] as const;

function getRoleLabel(role: UserRole): string {
  return role === "admin" ? "Administrador" : "Somente leitura";
}

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (!isMobileMenuOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsMobileMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileMenuOpen]);

  function handleLogout(): void {
    setIsMobileMenuOpen(false);
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b border-white/10 bg-header-dark px-4 text-header-dark-foreground md:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 md:hidden"
            aria-label={isMobileMenuOpen ? "Fechar menu" : "Abrir menu"}
            aria-expanded={isMobileMenuOpen}
            aria-controls="app-sidebar"
          >
            {isMobileMenuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-300">
              ENGECONSULT
            </span>
            <span
              className="h-4 w-px bg-white/20"
              aria-hidden="true"
            />
            <span className="text-sm font-semibold tracking-tight text-white">
              Demand Hub
            </span>
          </div>
        </div>
      </header>

      <div className="flex min-h-screen pt-14">
        {isMobileMenuOpen ? (
          <div
            className="fixed inset-0 top-14 z-30 bg-slate-950/50 md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
          />
        ) : null}

        <aside
          id="app-sidebar"
          aria-label="Navegacao principal"
          className={cn(
            "fixed top-14 bottom-0 left-0 z-40 flex w-56 shrink-0 flex-col border-r border-slate-200 bg-card transition-transform duration-150 md:sticky md:top-14 md:z-10 md:h-[calc(100vh-3.5rem)] md:translate-x-0",
            isMobileMenuOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <nav className="flex-1 space-y-1 p-3">
            {NAVIGATION_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setIsMobileMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-slate-700 hover:bg-muted hover:text-foreground",
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>

          {user ? (
            <div className="mt-auto border-t border-slate-200 p-3">
              <div className="rounded-md border border-border bg-muted/40 p-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-foreground">
                    <User className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-sm font-medium text-foreground"
                      title={user.username}
                    >
                      {user.username}
                    </p>
                  </div>
                </div>

                <div className="mt-2.5">
                  <Badge
                    variant={user.role === "admin" ? "default" : "secondary"}
                  >
                    {getRoleLabel(user.role)}
                  </Badge>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleLogout}
                  className="mt-3 w-full"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sair
                </Button>
              </div>
            </div>
          ) : null}
        </aside>

        <main className="min-w-0 flex-1 bg-background">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
