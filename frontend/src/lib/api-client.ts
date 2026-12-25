import type { z } from "zod";

import { clearAccessToken, getAccessToken } from "@/lib/auth-storage";
import { apiErrorResponseSchema } from "@/schemas/auth";

export interface ApiErrorOptions {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? null;
    this.requestId = options.requestId ?? null;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ApiRequestOptions<T = unknown>
  extends Omit<RequestInit, "body" | "headers"> {
  body?: unknown;
  headers?: HeadersInit;
  schema?: z.ZodType<T>;
  skipAuth?: boolean;
}

type UnauthorizedHandler = () => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(
  handler: UnauthorizedHandler | null,
): void {
  unauthorizedHandler = handler;
}

function isRawBodyInit(value: unknown): value is BodyInit {
  return (
    typeof value === "string" ||
    value instanceof FormData ||
    value instanceof Blob ||
    value instanceof URLSearchParams ||
    value instanceof ArrayBuffer ||
    ArrayBuffer.isView(value)
  );
}

function getFallbackErrorCode(status: number, skipAuth: boolean): string {
  switch (status) {
    case 401:
      return skipAuth ? "INVALID_CREDENTIALS" : "UNAUTHORIZED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 422:
      return "VALIDATION_ERROR";
    case 502:
    case 503:
    case 504:
      return "SERVICE_UNAVAILABLE";
    default:
      return "HTTP_ERROR";
  }
}

function getFallbackErrorMessage(status: number, skipAuth: boolean): string {
  switch (status) {
    case 401:
      return skipAuth
        ? "Credenciais invalidas."
        : "Sua sessao expirou. Faca login novamente para continuar.";
    case 403:
      return "Voce nao tem permissao para executar esta operacao.";
    case 404:
      return "Recurso nao encontrado.";
    case 409:
      return "Conflito ao processar a operacao.";
    case 422:
      return "Dados invalidos. Verifique os campos informados.";
    case 502:
    case 503:
    case 504:
      return "Servico temporariamente indisponivel. Tente novamente em instantes.";
    default:
      return "Ocorreu um erro inesperado ao comunicar com o servidor.";
  }
}

async function parseErrorResponse(
  response: Response,
  skipAuth: boolean,
): Promise<ApiError> {
  const headerRequestId = response.headers.get("X-Request-ID");
  let rawText = "";

  try {
    rawText = await response.text();
  } catch {
    rawText = "";
  }

  if (rawText.trim().length > 0) {
    try {
      const parsedJson: unknown = JSON.parse(rawText);
      const parsedError = apiErrorResponseSchema.safeParse(parsedJson);
      if (parsedError.success) {
        return new ApiError({
          status: response.status,
          code: parsedError.data.code,
          message: parsedError.data.message,
          details: parsedError.data.details ?? null,
          requestId: parsedError.data.request_id ?? headerRequestId ?? null,
        });
      }
    } catch {
      // Resposta de erro nao-JSON (ex.: 502/503 de proxy) segue para fallback seguro.
    }
  }

  return new ApiError({
    status: response.status,
    code: getFallbackErrorCode(response.status, skipAuth),
    message: getFallbackErrorMessage(response.status, skipAuth),
    details: null,
    requestId: headerRequestId ?? null,
  });
}

function validateWithSchema<T>(
  data: unknown,
  schema: z.ZodType<T>,
  status: number,
  requestId: string | null,
): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ApiError({
      status,
      code: "INVALID_RESPONSE_CONTRACT",
      message: "A resposta do servidor divergiu do contrato esperado.",
      details: result.error.issues.map((issue) => ({
        path: issue.path,
        message: issue.message,
        code: issue.code,
      })),
      requestId,
    });
  }

  return result.data;
}

export async function apiRequest<T = void>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  const { body, headers: customHeaders, schema, skipAuth = false, ...init } =
    options;

  const headers = new Headers(customHeaders);
  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  if (!skipAuth) {
    const token = getAccessToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (isRawBodyInit(body)) {
      serializedBody = body;
    } else {
      if (!headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
      }
      serializedBody = JSON.stringify(body);
    }
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      body: serializedBody,
    });
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message:
        "Nao foi possivel conectar ao servidor. Verifique sua conexao e tente novamente.",
      details: null,
      requestId: null,
    });
  }

  if (!response.ok) {
    const apiError = await parseErrorResponse(response, skipAuth);

    if (response.status === 401 && !skipAuth) {
      clearAccessToken();
      unauthorizedHandler?.();
    }

    throw apiError;
  }

  const headerRequestId = response.headers.get("X-Request-ID");

  if (response.status === 204 || response.status === 205) {
    if (schema) {
      return validateWithSchema(
        undefined,
        schema,
        response.status,
        headerRequestId,
      );
    }
    return undefined as T;
  }

  const rawText = await response.text();
  if (rawText.trim().length === 0) {
    if (schema) {
      return validateWithSchema(
        undefined,
        schema,
        response.status,
        headerRequestId,
      );
    }
    return undefined as T;
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch {
    throw new ApiError({
      status: response.status,
      code: "INVALID_RESPONSE_FORMAT",
      message: "Resposta invalida recebida do servidor.",
      details: null,
      requestId: headerRequestId,
    });
  }

  if (schema) {
    return validateWithSchema(
      parsedBody,
      schema,
      response.status,
      headerRequestId,
    );
  }

  return parsedBody as T;
}
