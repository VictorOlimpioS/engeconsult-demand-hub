import { apiRequest } from "@/lib/api-client";
import {
  tokenResponseSchema,
  userResponseSchema,
  type AuthUser,
  type LoginRequest,
  type TokenResponse,
} from "@/schemas/auth";

export interface FetchCurrentUserOptions {
  signal?: AbortSignal;
}

export async function loginWithCredentials(
  credentials: LoginRequest,
): Promise<TokenResponse> {
  return apiRequest<TokenResponse>("/api/v1/auth/login", {
    method: "POST",
    body: {
      username: credentials.username.trim(),
      password: credentials.password,
    },
    skipAuth: true,
    schema: tokenResponseSchema,
  });
}

export async function fetchCurrentUser(
  options?: FetchCurrentUserOptions,
): Promise<AuthUser> {
  return apiRequest<AuthUser>("/api/v1/auth/me", {
    method: "GET",
    signal: options?.signal,
    schema: userResponseSchema,
  });
}
