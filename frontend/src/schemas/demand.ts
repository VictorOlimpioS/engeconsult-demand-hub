import { z } from "zod";

const MAX_PG_INT = 2_147_483_647;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const POSITIVE_INT_STRING_REGEX = /^\d+$/;

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }

  const [yearStr, monthStr, dayStr] = value.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function hasAtMostTwoDecimalPlaces(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

export const areaCodeSchema = z.enum([
  "TI",
  "SEGURANCA",
  "BANCO_DE_DADOS",
  "DESENVOLVIMENTO",
  "INFRAESTRUTURA",
]);

export const demandStatusSchema = z.enum([
  "PLANNING",
  "IN_PROGRESS",
  "PAUSED",
  "COMPLETED",
  "CANCELLED",
]);

export const demandImpactSchema = z.enum([
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);

export const demandUrgencySchema = z.enum([
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL",
]);

export const demandEffortSchema = z.enum([
  "LOW",
  "MEDIUM",
  "HIGH",
  "VERY_HIGH",
]);

export const demandSortBySchema = z.enum([
  "priority_score",
  "created_at",
  "start_date",
  "project_name",
  "progress_pct",
  "estimated_days",
]);

export const sortOrderSchema = z.enum(["asc", "desc"]);

export type AreaCode = z.infer<typeof areaCodeSchema>;
export type DemandStatus = z.infer<typeof demandStatusSchema>;
export type DemandImpact = z.infer<typeof demandImpactSchema>;
export type DemandUrgency = z.infer<typeof demandUrgencySchema>;
export type DemandEffort = z.infer<typeof demandEffortSchema>;
export type DemandSortBy = z.infer<typeof demandSortBySchema>;
export type SortOrder = z.infer<typeof sortOrderSchema>;

export const demandResponseSchema = z.object({
  id: z.string().uuid(),
  external_item_code: z.number().int().nullable(),
  project_name: z.string(),
  objective: z.string(),
  area_code: areaCodeSchema,
  area_name: z.string(),
  requester_name: z.string(),
  owner_name: z.string(),
  status: demandStatusSchema,
  impact: demandImpactSchema,
  urgency: demandUrgencySchema,
  effort: demandEffortSchema,
  // Pydantic v2 serializa Decimal como string no JSON.
  priority_score: z.coerce.number(),
  requires_exclusive_dedication: z.boolean(),
  estimated_days: z.number().int(),
  start_date: z.string().regex(ISO_DATE_REGEX),
  end_date: z.string().regex(ISO_DATE_REGEX).nullable(),
  progress_pct: z.coerce.number(),
  observation: z.string().nullable(),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
  created_by: z.string().uuid().nullable(),
  updated_by: z.string().uuid().nullable(),
});

export const demandListResponseSchema = z.object({
  items: z.array(demandResponseSchema),
  total: z.number().int(),
  page: z.number().int(),
  page_size: z.number().int(),
  total_pages: z.number().int(),
});

export const demandFormSchema = z
  .object({
    project_name: z
      .string({ required_error: "Informe o nome do projeto." })
      .trim()
      .min(1, "Informe o nome do projeto.")
      .max(255, "O nome do projeto deve ter no máximo 255 caracteres."),
    objective: z
      .string({ required_error: "Informe o objetivo da demanda." })
      .trim()
      .min(1, "Informe o objetivo da demanda.")
      .max(1000, "O objetivo deve ter no máximo 1000 caracteres."),
    area_code: areaCodeSchema,
    requester_name: z
      .string({ required_error: "Informe o nome do solicitante." })
      .trim()
      .min(1, "Informe o nome do solicitante.")
      .max(200, "O nome do solicitante deve ter no máximo 200 caracteres."),
    owner_name: z
      .string({ required_error: "Informe o nome do responsável." })
      .trim()
      .min(1, "Informe o nome do responsável.")
      .max(200, "O nome do responsável deve ter no máximo 200 caracteres."),
    status: demandStatusSchema,
    impact: demandImpactSchema,
    urgency: demandUrgencySchema,
    effort: demandEffortSchema,
    requires_exclusive_dedication: z.boolean(),
    estimated_days: z
      .number({
        required_error: "Informe o prazo estimado em dias.",
        invalid_type_error: "Informe um prazo estimado válido.",
      })
      .int("O prazo estimado deve ser um número inteiro.")
      .min(1, "O prazo estimado deve ser maior que zero.")
      .max(MAX_PG_INT, "O prazo estimado excede o limite permitido."),
    start_date: z
      .string({ required_error: "Informe a data de início." })
      .trim()
      .refine(
        isValidIsoDate,
        "Informe uma data de início válida no formato AAAA-MM-DD.",
      ),
    end_date: z
      .string()
      .trim()
      .refine(
        (value) => value === "" || isValidIsoDate(value),
        "Informe uma data final válida no formato AAAA-MM-DD.",
      ),
    progress_pct: z
      .number({
        required_error: "Informe o percentual de progresso.",
        invalid_type_error: "Informe um percentual de progresso válido.",
      })
      .min(0, "O progresso deve estar entre 0% e 100%.")
      .max(100, "O progresso deve estar entre 0% e 100%.")
      .refine(
        hasAtMostTwoDecimalPlaces,
        "O progresso deve ter no máximo 2 casas decimais.",
      ),
    observation: z.string().trim(),
    external_item_code: z
      .string()
      .trim()
      .refine((value) => {
        if (value === "") {
          return true;
        }
        if (!POSITIVE_INT_STRING_REGEX.test(value)) {
          return false;
        }
        const parsed = Number(value);
        return (
          Number.isSafeInteger(parsed) && parsed > 0 && parsed <= MAX_PG_INT
        );
      }, "O código externo deve ser um número inteiro positivo."),
  })
  .superRefine((data, ctx) => {
    if (
      data.end_date !== "" &&
      isValidIsoDate(data.start_date) &&
      isValidIsoDate(data.end_date) &&
      data.end_date < data.start_date
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end_date"],
        message: "A data final deve ser maior ou igual à data de início.",
      });
    }
  });

export type DemandResponse = z.infer<typeof demandResponseSchema>;
export type DemandListResponse = z.infer<typeof demandListResponseSchema>;
export type DemandFormValues = z.infer<typeof demandFormSchema>;

export interface DemandWritePayload {
  project_name: string;
  objective: string;
  area_code: AreaCode;
  requester_name: string;
  owner_name: string;
  status: DemandStatus;
  impact: DemandImpact;
  urgency: DemandUrgency;
  effort: DemandEffort;
  requires_exclusive_dedication: boolean;
  estimated_days: number;
  start_date: string;
  end_date: string | null;
  progress_pct: number;
  observation: string | null;
  external_item_code: number | null;
}

export interface DemandListParams {
  page?: number;
  page_size?: number;
  area_code?: AreaCode;
  status?: DemandStatus;
  owner?: string;
  search?: string;
  sort_by?: DemandSortBy;
  sort_order?: SortOrder;
}

export function toDemandWritePayload(
  values: DemandFormValues,
): DemandWritePayload {
  const endDate = values.end_date.trim();
  const observation = values.observation.trim();
  const externalItemCode = values.external_item_code.trim();

  return {
    project_name: values.project_name.trim(),
    objective: values.objective.trim(),
    area_code: values.area_code,
    requester_name: values.requester_name.trim(),
    owner_name: values.owner_name.trim(),
    status: values.status,
    impact: values.impact,
    urgency: values.urgency,
    effort: values.effort,
    requires_exclusive_dedication: values.requires_exclusive_dedication,
    estimated_days: values.estimated_days,
    start_date: values.start_date.trim(),
    end_date: endDate === "" ? null : endDate,
    progress_pct: Number(values.progress_pct.toFixed(2)),
    observation: observation === "" ? null : observation,
    external_item_code:
      externalItemCode === "" ? null : Number(externalItemCode),
  };
}

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

function buildOptions<T extends string>(
  values: readonly T[],
  labels: Record<T, string>,
): readonly SelectOption<T>[] {
  return values.map((value) => ({
    value,
    label: labels[value],
  }));
}

export const AREA_LABELS: Record<AreaCode, string> = {
  TI: "TI",
  SEGURANCA: "Segurança",
  BANCO_DE_DADOS: "Banco de Dados",
  DESENVOLVIMENTO: "Desenvolvimento",
  INFRAESTRUTURA: "Infraestrutura",
};

export const STATUS_LABELS: Record<DemandStatus, string> = {
  PLANNING: "Planejamento",
  IN_PROGRESS: "Em andamento",
  PAUSED: "Pausado",
  COMPLETED: "Concluído",
  CANCELLED: "Cancelado",
};

export const IMPACT_LABELS: Record<DemandImpact, string> = {
  LOW: "Baixo",
  MEDIUM: "Médio",
  HIGH: "Alto",
  CRITICAL: "Crítico",
};

export const URGENCY_LABELS: Record<DemandUrgency, string> = {
  LOW: "Baixa",
  MEDIUM: "Média",
  HIGH: "Alta",
  CRITICAL: "Crítica",
};

export const EFFORT_LABELS: Record<DemandEffort, string> = {
  LOW: "Baixo",
  MEDIUM: "Médio",
  HIGH: "Alto",
  VERY_HIGH: "Muito alto",
};

export const SORT_BY_LABELS: Record<DemandSortBy, string> = {
  priority_score: "Prioridade",
  created_at: "Data de criação",
  start_date: "Data de início",
  project_name: "Projeto",
  progress_pct: "Progresso (%)",
  estimated_days: "Prazo estimado",
};

export const SORT_ORDER_LABELS: Record<SortOrder, string> = {
  desc: "Decrescente",
  asc: "Crescente",
};

export const AREA_OPTIONS = buildOptions(areaCodeSchema.options, AREA_LABELS);
export const STATUS_OPTIONS = buildOptions(
  demandStatusSchema.options,
  STATUS_LABELS,
);
export const IMPACT_OPTIONS = buildOptions(
  demandImpactSchema.options,
  IMPACT_LABELS,
);
export const URGENCY_OPTIONS = buildOptions(
  demandUrgencySchema.options,
  URGENCY_LABELS,
);
export const EFFORT_OPTIONS = buildOptions(
  demandEffortSchema.options,
  EFFORT_LABELS,
);
export const SORT_BY_OPTIONS = buildOptions(
  demandSortBySchema.options,
  SORT_BY_LABELS,
);
export const SORT_ORDER_OPTIONS = buildOptions(
  sortOrderSchema.options,
  SORT_ORDER_LABELS,
);
