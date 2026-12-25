import { z } from "zod";

export const loginRequestSchema = z.object({
  username: z
    .string({ required_error: "Informe o usuario." })
    .trim()
    .min(1, "Informe o usuario.")
    .max(100, "O usuario deve ter no maximo 100 caracteres."),
  // Preserva espacos na senha para manter paridade 1:1 com o backend.
  password: z
    .string({ required_error: "Informe a senha." })
    .min(1, "Informe a senha.")
    .max(256, "A senha deve ter no maximo 256 caracteres."),
});

export const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.literal("bearer"),
  expires_in: z.number().int().positive(),
});

export const userRoleSchema = z.enum(["admin", "viewer"]);

export const userResponseSchema = z.object({
  id: z.string().uuid(),
  username: z.string().min(1),
  role: userRoleSchema,
  is_active: z.boolean(),
  created_at: z.string().min(1),
});

export const apiErrorResponseSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  details: z.unknown().optional().nullable(),
  request_id: z.string().nullable().optional(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type TokenResponse = z.infer<typeof tokenResponseSchema>;
export type UserRole = z.infer<typeof userRoleSchema>;
export type UserResponse = z.infer<typeof userResponseSchema>;
export type AuthUser = UserResponse;
export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
