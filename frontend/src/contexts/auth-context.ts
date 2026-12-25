import { createContext, useContext } from "react";

import type { AuthUser, LoginRequest } from "@/schemas/auth";

export const SESSION_EXPIRED_MESSAGE =
  "Sua sessao expirou. Faca login novamente para continuar.";

export interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  sessionExpiredMessage: string | null;
  login: (credentials: LoginRequest) => Promise<AuthUser>;
  logout: () => void;
  clearSessionExpiredMessage: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth deve ser utilizado dentro de AuthProvider.");
  }

  return context;
}
