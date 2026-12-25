import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";

import {
  AuthContext,
  SESSION_EXPIRED_MESSAGE,
  type AuthContextValue,
} from "@/contexts/auth-context";
import { setUnauthorizedHandler } from "@/lib/api-client";
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
} from "@/lib/auth-storage";
import type { AuthUser, LoginRequest } from "@/schemas/auth";
import { fetchCurrentUser, loginWithCredentials } from "@/services/auth";

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(
    () => getAccessToken() !== null,
  );
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<
    string | null
  >(null);

  const isAuthenticatedRef = useRef<boolean>(false);
  // Evita que revalidacao inicial obsoleta sobrescreva login/logout mais recente.
  const sessionVersionRef = useRef<number>(0);

  useEffect(() => {
    const handleUnauthorized = (): void => {
      clearAccessToken();
      queryClient.clear();

      if (!isAuthenticatedRef.current) {
        return;
      }

      isAuthenticatedRef.current = false;
      sessionVersionRef.current += 1;
      setUser(null);
      setIsLoading(false);
      setSessionExpiredMessage(SESSION_EXPIRED_MESSAGE);
    };

    setUnauthorizedHandler(handleUnauthorized);

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [queryClient]);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) {
      setIsLoading(false);
      return;
    }

    let isActive = true;
    const controller = new AbortController();
    const requestVersion = sessionVersionRef.current;

    void fetchCurrentUser({ signal: controller.signal })
      .then((currentUser) => {
        if (!isActive || requestVersion !== sessionVersionRef.current) {
          return;
        }

        isAuthenticatedRef.current = true;
        setUser(currentUser);
      })
      .catch(() => {
        if (
          !isActive ||
          controller.signal.aborted ||
          requestVersion !== sessionVersionRef.current
        ) {
          return;
        }

        clearAccessToken();
        isAuthenticatedRef.current = false;
        setUser(null);
      })
      .finally(() => {
        if (!isActive || requestVersion !== sessionVersionRef.current) {
          return;
        }

        setIsLoading(false);
      });

    return () => {
      isActive = false;
      controller.abort();
    };
  }, []);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<AuthUser> => {
      sessionVersionRef.current += 1;
      const loginVersion = sessionVersionRef.current;

      const tokenResponse = await loginWithCredentials(credentials);
      setAccessToken(tokenResponse.access_token);

      try {
        const currentUser = await fetchCurrentUser();
        if (loginVersion === sessionVersionRef.current) {
          isAuthenticatedRef.current = true;
          setUser(currentUser);
          setSessionExpiredMessage(null);
          setIsLoading(false);
        }
        return currentUser;
      } catch (error: unknown) {
        clearAccessToken();
        isAuthenticatedRef.current = false;
        setUser(null);
        throw error;
      }
    },
    [],
  );

  const logout = useCallback((): void => {
    sessionVersionRef.current += 1;
    isAuthenticatedRef.current = false;
    clearAccessToken();
    queryClient.clear();
    setUser(null);
    setSessionExpiredMessage(null);
    setIsLoading(false);
  }, [queryClient]);

  const clearSessionExpiredMessage = useCallback((): void => {
    setSessionExpiredMessage(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: user !== null,
      isLoading,
      sessionExpiredMessage,
      login,
      logout,
      clearSessionExpiredMessage,
    }),
    [
      user,
      isLoading,
      sessionExpiredMessage,
      login,
      logout,
      clearSessionExpiredMessage,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
