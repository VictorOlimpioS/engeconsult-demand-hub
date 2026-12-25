import { useEffect, useRef, useState } from "react";
import { BarChart3, ClipboardList, LogOut, Menu, X } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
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

function formatDisplayName(username: string): string {
  const trimmed = username.trim();
  if (!trimmed) {
    return "";
  }

  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`;
}

function getUserInitials(username: string): string {
  const parts = username
    .trim()
    .split(/[\s._-]+/)
    .filter((part) => part.length > 0);

  const firstPart = parts[0];
  const lastPart = parts.at(-1);
  if (parts.length >= 2 && firstPart && lastPart) {
    return `${firstPart.charAt(0)}${lastPart.charAt(0)}`.toUpperCase();
  }

  const single = firstPart ?? username.trim();
  if (single.length >= 2) {
    return single.slice(0, 2).toUpperCase();
  }

  return single.length === 1 ? single.toUpperCase() : "US";
}

export function AppShell() {
  const { user, isLoading, logout } = useAuth();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!isUserMenuOpen) {
      return;
    }

    const handleMouseDown = (event: MouseEvent): void => {
      if (
        userMenuRef.current &&
        event.target instanceof Node &&
        !userMenuRef.current.contains(event.target)
      ) {
        setIsUserMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsUserMenuOpen(false);
      }
    };

    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isUserMenuOpen]);

  function handleLogout(): void {
    setIsMobileMenuOpen(false);
    setIsUserMenuOpen(false);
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
            className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-200 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 lg:hidden"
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
            <span className="h-4 w-px bg-white/20" aria-hidden="true" />
            <span className="text-sm font-semibold tracking-tight text-white">
              Demand Hub
            </span>
          </div>
        </div>

        <div className="relative" ref={userMenuRef}>
          {isLoading ? (
            <Skeleton
              className="h-9 w-9 rounded-full bg-white/15"
              aria-label="Carregando perfil do usuário"
            />
          ) : user ? (
            <>
              <button
                type="button"
                onClick={() => setIsUserMenuOpen((prev) => !prev)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-primary text-xs font-semibold uppercase tracking-wide text-white transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/50"
                aria-label="Menu do usuário"
                aria-expanded={isUserMenuOpen}
                aria-haspopup="menu"
              >
                {getUserInitials(user.username)}
              </button>

              {isUserMenuOpen ? (
                <div
                  role="menu"
                  aria-label="Conta do usuário"
                  className="absolute right-0 top-full z-50 mt-2 w-60 rounded-lg border border-slate-200 bg-white p-3 text-foreground shadow-lg"
                >
                  <div className="flex items-center justify-between gap-2 px-1 pb-2.5">
                    <p
                      className="min-w-0 truncate text-sm font-semibold text-foreground"
                      title={formatDisplayName(user.username)}
                    >
                      {formatDisplayName(user.username)}
                    </p>
                    <Badge
                      variant={user.role === "admin" ? "default" : "secondary"}
                      className="shrink-0"
                    >
                      {getRoleLabel(user.role)}
                    </Badge>
                  </div>

                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Sair</span>
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </header>

      <div className="flex min-h-screen pt-14">
        {isMobileMenuOpen ? (
          <div
            className="fixed inset-0 top-14 z-30 bg-slate-950/50 lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
          />
        ) : null}

        <aside
          id="app-sidebar"
          aria-label="Navegação principal"
          className={cn(
            "fixed top-14 bottom-0 left-0 z-40 flex w-56 shrink-0 flex-col border-r border-slate-200 bg-card transition-transform duration-150 lg:sticky lg:top-14 lg:z-10 lg:h-[calc(100vh-3.5rem)] lg:translate-x-0",
            isMobileMenuOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <nav className="flex-1 space-y-1.5 p-3">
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
        </aside>

        <main className="min-w-0 flex-1 bg-background">
          <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
