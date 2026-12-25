import { z } from "zod";

import {
  areaCodeSchema,
  demandEffortSchema,
  demandImpactSchema,
  demandStatusSchema,
  demandUrgencySchema,
  type AreaCode,
  type DemandEffort,
  type DemandImpact,
  type DemandStatus,
  type DemandUrgency,
} from "@/schemas/demand";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export type {
  AreaCode,
  DemandEffort,
  DemandImpact,
  DemandStatus,
  DemandUrgency,
};

export const priorityBandSchema = z.enum([
  "P1 - Crítica",
  "P2 - Alta",
  "P3 - Média",
  "P4 - Baixa",
]);

export const scheduleRiskStatusSchema = z.enum([
  "CONCLUIDA",
  "CANCELADA",
  "SEM_DATA_FINAL",
  "ATRASADA",
  "VENCE_EM_7_DIAS",
  "NO_PRAZO",
]);

export type PriorityBand = z.infer<typeof priorityBandSchema>;
export type ScheduleRiskStatus = z.infer<typeof scheduleRiskStatusSchema>;

export const priorityInsightItemSchema = z.object({
  demand_id: z.string().uuid(),
  external_item_code: z.number().int().nullable(),
  project_name: z.string(),
  objective: z.string(),
  area_code: areaCodeSchema,
  area_name: z.string(),
  requester_name: z.string(),
  owner_name: z.string(),
  status: demandStatusSchema,
  is_active: z.boolean(),
  impact: demandImpactSchema,
  urgency: demandUrgencySchema,
  effort: demandEffortSchema,
  // Pydantic v2 serializa Decimal como string no JSON.
  priority_score: z.coerce.number(),
  priority_band: priorityBandSchema,
  active_priority_rank: z.number().int().nullable(),
  requires_exclusive_dedication: z.boolean(),
  estimated_days: z.number().int(),
  progress_pct: z.coerce.number(),
  project_demand_count: z.number().int(),
  project_active_demand_count: z.number().int(),
  project_avg_priority_score: z.coerce.number(),
});

export const priorityInsightListResponseSchema = z.object({
  items: z.array(priorityInsightItemSchema),
  total: z.number().int(),
});

export const workloadInsightItemSchema = z.object({
  owner_id: z.number().int(),
  owner_name: z.string(),
  area_code: areaCodeSchema,
  area_name: z.string(),
  total_demands: z.number().int(),
  active_demands: z.number().int(),
  completed_demands: z.number().int(),
  cancelled_demands: z.number().int(),
  active_estimated_days: z.number().int(),
  critical_active_demands: z.number().int(),
  active_exclusive_demands: z.number().int(),
  owner_total_active_exclusive_demands: z.number().int(),
  has_exclusive_conflict: z.boolean(),
});

export const workloadInsightListResponseSchema = z.object({
  items: z.array(workloadInsightItemSchema),
  total: z.number().int(),
});

export const scheduleRiskInsightItemSchema = z.object({
  demand_id: z.string().uuid(),
  external_item_code: z.number().int().nullable(),
  project_name: z.string(),
  area_code: areaCodeSchema,
  area_name: z.string(),
  owner_name: z.string(),
  status: demandStatusSchema,
  start_date: z.string().regex(ISO_DATE_REGEX),
  end_date: z.string().regex(ISO_DATE_REGEX).nullable(),
  estimated_days: z.number().int(),
  progress_pct: z.coerce.number(),
  schedule_risk_status: scheduleRiskStatusSchema,
  days_overdue: z.number().int(),
  calendar_duration_days: z.number().int().nullable(),
  schedule_overrun_days: z.number().int().nullable(),
});

export const scheduleRiskInsightListResponseSchema = z.object({
  items: z.array(scheduleRiskInsightItemSchema),
  total: z.number().int(),
});

export const anomalyInsightItemSchema = z.object({
  demand_id: z.string().uuid(),
  external_item_code: z.number().int().nullable(),
  project_name: z.string(),
  area_code: areaCodeSchema,
  area_name: z.string(),
  owner_name: z.string(),
  status: demandStatusSchema,
  end_date: z.string().regex(ISO_DATE_REGEX).nullable(),
  progress_pct: z.coerce.number(),
  observation: z.string().nullable(),
  completed_below_100_pct: z.boolean(),
  completed_without_end_date: z.boolean(),
  planning_with_progress: z.boolean(),
  active_without_end_date: z.boolean(),
  observation_blocker_detected: z.boolean(),
  anomaly_count: z.number().int(),
  has_anomaly: z.boolean(),
  anomaly_summary: z.string().nullable(),
});

export const anomalyInsightListResponseSchema = z.object({
  items: z.array(anomalyInsightItemSchema),
  total: z.number().int(),
});

export type PriorityInsightItem = z.infer<typeof priorityInsightItemSchema>;
export type PriorityInsightListResponse = z.infer<
  typeof priorityInsightListResponseSchema
>;

export type WorkloadInsightItem = z.infer<typeof workloadInsightItemSchema>;
export type WorkloadInsightListResponse = z.infer<
  typeof workloadInsightListResponseSchema
>;

export type ScheduleRiskInsightItem = z.infer<
  typeof scheduleRiskInsightItemSchema
>;
export type ScheduleRiskInsightListResponse = z.infer<
  typeof scheduleRiskInsightListResponseSchema
>;

export type AnomalyInsightItem = z.infer<typeof anomalyInsightItemSchema>;
export type AnomalyInsightListResponse = z.infer<
  typeof anomalyInsightListResponseSchema
>;

export interface PriorityInsightsParams {
  only_active?: boolean;
  area_code?: AreaCode;
  priority_band?: PriorityBand;
}

export interface WorkloadInsightsParams {
  only_conflicts?: boolean;
  area_code?: AreaCode;
}

export interface ScheduleRiskInsightsParams {
  risk_status?: ScheduleRiskStatus;
  area_code?: AreaCode;
}

export interface AnomaliesInsightsParams {
  only_anomalies?: boolean;
  area_code?: AreaCode;
}

export const ANOMALY_FLAG_KEYS = [
  "completed_below_100_pct",
  "completed_without_end_date",
  "planning_with_progress",
  "active_without_end_date",
  "observation_blocker_detected",
] as const;

export type AnomalyFlagKey = (typeof ANOMALY_FLAG_KEYS)[number];

export const SCHEDULE_RISK_LABELS: Record<ScheduleRiskStatus, string> = {
  ATRASADA: "Atrasada",
  VENCE_EM_7_DIAS: "Vence em 7 dias",
  SEM_DATA_FINAL: "Sem data final",
  NO_PRAZO: "No prazo",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

export const ANOMALY_FLAG_LABELS: Record<AnomalyFlagKey, string> = {
  completed_below_100_pct: "Concluída com progresso < 100%",
  completed_without_end_date: "Concluída sem data final",
  planning_with_progress: "Planejamento com progresso > 0%",
  active_without_end_date: "Ativa sem data final",
  observation_blocker_detected: "Bloqueio detectado na observação",
};
