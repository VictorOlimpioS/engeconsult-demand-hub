import { useState, type FormEvent } from "react";
import { AlertCircle, Info, Loader2, Lock } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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

function isSafeInternalPath(path: string): boolean {
  return (
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.includes("://") &&
    !path.includes("\\")
  );
}

function getSafeRedirectTarget(state: unknown): string {
  if (typeof state !== "object" || state === null || !("from" in state)) {
    return "/demands";
  }

  const { from } = state as { from?: unknown };
  let candidate = "";

  if (typeof from === "string") {
    candidate = from.trim();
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

  if (!isSafeInternalPath(candidate) || candidate.startsWith("/login")) {
    return "/demands";
  }

  return candidate;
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
          <span className="text-sm font-medium">Validando sessao...</span>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={redirectTarget} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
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
          setSubmitError("Credenciais invalidas.");
        } else if (error.status === 0) {
          setSubmitError(error.message);
        } else {
          setSubmitError(
            error.message ||
              "Nao foi possivel autenticar. Tente novamente em instantes.",
          );
        }
      } else {
        setSubmitError(
          "Nao foi possivel conectar ao servidor. Verifique sua conexao e tente novamente.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-header-dark px-4 py-10">
      <Card className="w-full max-w-md overflow-hidden border-slate-200/20 bg-card shadow-lg">
        <div className="bg-primary px-6 py-5 text-primary-foreground">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-200">
                ENGECONSULT
              </p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight text-white">
                Demand Hub
              </h1>
            </div>
            <span className="inline-flex items-center gap-1 rounded border border-white/25 bg-white/10 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-100">
              <Lock className="h-3 w-3" aria-hidden="true" />
              ACESSO RESTRITO
            </span>
          </div>
        </div>

        <CardContent className="space-y-5 p-6">
          <div className="rounded-r-md border-l-4 border-primary bg-muted/70 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
            O acesso a este ambiente e restrito a usuarios autenticados da
            plataforma de gestao de demandas de TI.
          </div>

          {sessionExpiredMessage ? (
            <Alert variant="info">
              <Info aria-hidden="true" />
              <AlertTitle>Sessao expirada</AlertTitle>
              <AlertDescription>{sessionExpiredMessage}</AlertDescription>
            </Alert>
          ) : null}

          {submitError ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Falha na autenticacao</AlertTitle>
              <AlertDescription>{submitError}</AlertDescription>
            </Alert>
          ) : null}

          <form
            noValidate
            onSubmit={(event) => {
              void handleSubmit(event);
            }}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <Label htmlFor="login-username">Usuario</Label>
              <Input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                autoFocus
                disabled={isSubmitting}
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
                placeholder="Informe seu usuario corporativo"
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
                placeholder="Informe sua senha"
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
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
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
