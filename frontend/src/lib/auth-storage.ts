const ACCESS_TOKEN_STORAGE_KEY = "edh_access_token";

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function getAccessToken(): string | null {
  const storage = getSessionStorage();
  if (!storage) {
    return null;
  }

  try {
    const token = storage.getItem(ACCESS_TOKEN_STORAGE_KEY);
    return token && token.trim().length > 0 ? token : null;
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    if (token.trim().length === 0) {
      storage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
      return;
    }

    storage.setItem(ACCESS_TOKEN_STORAGE_KEY, token);
  } catch {
    // Falhas de cota ou modo privado nao devem quebrar o fluxo da aplicacao.
  }
}

export function clearAccessToken(): void {
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  } catch {
    // Ignora bloqueio de acesso ao storage durante limpeza de sessao.
  }
}
