import { useState, type FormEvent } from "react";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/contexts/auth-context";
import { ApiError } from "@/lib/api-client";
import { loginRequestSchema } from "@/schemas/auth";

interface FieldErrors {
  username?: string;
  password?: string;
}

interface RedirectLocationLike {
  pathname?: unknown;
  search?: unknown;
  hash?: unknown;
}

function hasAsciiControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }

  return false;
}

function isSafeInternalPath(path: string): boolean {
  if (hasAsciiControlChars(path)) {
    return false;
  }

  const normalized = path.trim();
  return (
    normalized.startsWith("/") &&
    !normalized.startsWith("//") &&
    !normalized.includes("://") &&
    !normalized.includes("\\")
  );
}

function getSafeRedirectTarget(state: unknown): string {
  if (typeof state !== "object" || state === null || !("from" in state)) {
    return "/demands";
  }

  const { from } = state as { from?: unknown };
  let candidate = "";

  if (typeof from === "string") {
    candidate = from;
  } else if (typeof from === "object" && from !== null) {
    const locationLike = from as RedirectLocationLike;
    if (typeof locationLike.pathname === "string") {
      const search =
        typeof locationLike.search === "string" ? locationLike.search : "";
      const hash =
        typeof locationLike.hash === "string" ? locationLike.hash : "";
      candidate = `${locationLike.pathname}${search}${hash}`;
    }
  }

  if (!isSafeInternalPath(candidate)) {
    return "/demands";
  }

  const normalized = candidate.trim();
  if (normalized.startsWith("/login")) {
    return "/demands";
  }

  return normalized;
}

export function LoginPage() {
  const {
    isAuthenticated,
    isLoading,
    sessionExpiredMessage,
    login,
    clearSessionExpiredMessage,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const redirectTarget = getSafeRedirectTarget(location.state);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-header-dark px-4 text-header-dark-foreground"
      >
        <div className="flex items-center gap-3 rounded-lg border border-white/15 bg-primary px-5 py-3.5 shadow-sm">
          <Loader2
            className="h-4 w-4 animate-spin text-primary-foreground"
            aria-hidden="true"
          />
          <span className="text-sm font-medium">Validando sessão...</span>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={redirectTarget} replace />;
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault();
    clearSessionExpiredMessage();
    setSubmitError(null);

    const parsed = loginRequestSchema.safeParse({ username, password });
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (field === "username" && !nextErrors.username) {
          nextErrors.username = issue.message;
        } else if (field === "password" && !nextErrors.password) {
          nextErrors.password = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      await login(parsed.data);
      navigate(redirectTarget, { replace: true });
    } catch (error: unknown) {
      if (error instanceof ApiError) {
        if (error.status === 401) {
          setSubmitError("Usuário ou senha inválidos.");
        } else if (error.status === 0) {
          setSubmitError(error.message);
        } else {
          setSubmitError(
            error.message ||
              "Não foi possível autenticar. Tente novamente em instantes.",
          );
        }
      } else {
        setSubmitError(
          "Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-header-dark px-4 py-10">
      <Card className="w-full max-w-105 overflow-hidden rounded-xl border-0 bg-white shadow-2xl">
        <div className="bg-primary px-8 py-12 text-center text-primary-foreground">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-200/90">
            ENGECONSULT
          </p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white">
            Demand Hub
          </h1>
          <span className="mt-3 inline-block rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white/95">
            ACESSO RESTRITO
          </span>
        </div>

        <CardContent className="space-y-5 p-8">
          <div className="rounded-r-md border-l-4 border-primary bg-slate-50 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
              BEM-VINDO
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Acesso restrito à plataforma de gestão de demandas de TI.
            </p>
          </div>

          {sessionExpiredMessage ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-md border border-info-border bg-info-subtle px-3 py-2 text-xs font-medium text-info"
            >
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{sessionExpiredMessage}</span>
            </div>
          ) : null}

          {submitError ? (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-md border border-destructive-border bg-destructive-subtle px-3 py-2 text-xs font-medium text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          ) : null}

          <form
            noValidate
            aria-busy={isSubmitting}
            onSubmit={(event) => {
              void handleSubmit(event);
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="login-username">Usuário</Label>
              <Input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                autoFocus
                disabled={isSubmitting}
                className="disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 disabled:opacity-75"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  if (fieldErrors.username) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      username: undefined,
                    }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.username)}
                aria-describedby={
                  fieldErrors.username ? "login-username-error" : undefined
                }
                placeholder="Digite seu usuário"
              />
              {fieldErrors.username ? (
                <p
                  id="login-username-error"
                  className="text-xs font-medium text-destructive"
                >
                  {fieldErrors.username}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Senha</Label>
              <Input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                disabled={isSubmitting}
                className="disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 disabled:opacity-75"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      password: undefined,
                    }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={
                  fieldErrors.password ? "login-password-error" : undefined
                }
                placeholder="Digite sua senha"
              />
              {fieldErrors.password ? (
                <p
                  id="login-password-error"
                  className="text-xs font-medium text-destructive"
                >
                  {fieldErrors.password}
                </p>
              ) : null}
            </div>

            <Button
              type="submit"
              disabled={isSubmitting}
              className="w-full"
              size="lg"
            >
              {isSubmitting ? (
                <>
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                  Entrando...
                </>
              ) : (
                "Entrar"
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
