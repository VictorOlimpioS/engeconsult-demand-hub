import { z } from "zod";

export const personResponseSchema = z.object({
  id: z.number().int(),
  full_name: z.string(),
});

export type PersonResponse = z.infer<typeof personResponseSchema>;

export const personListResponseSchema = z.object({
  items: z.array(personResponseSchema),
  total: z.number().int().nonnegative(),
});

export type PersonListResponse = z.infer<typeof personListResponseSchema>;
