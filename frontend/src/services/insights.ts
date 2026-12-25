import { apiRequest } from "@/lib/api-client";
import {
  anomalyInsightListResponseSchema,
  priorityInsightListResponseSchema,
  scheduleRiskInsightListResponseSchema,
  workloadInsightListResponseSchema,
  type AnomaliesInsightsParams,
  type AnomalyInsightListResponse,
  type PriorityInsightListResponse,
  type PriorityInsightsParams,
  type ScheduleRiskInsightListResponse,
  type ScheduleRiskInsightsParams,
  type WorkloadInsightListResponse,
  type WorkloadInsightsParams,
} from "@/schemas/insight";

const INSIGHTS_BASE_ENDPOINT = "/api/v1/insights";

function buildQueryString(
  entries: ReadonlyArray<readonly [string, string | boolean | undefined]>,
): string {
  const searchParams = new URLSearchParams();

  for (const [key, value] of entries) {
    if (value !== undefined) {
      searchParams.set(key, String(value));
    }
  }

  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

export async function getPriorityInsights(
  params: PriorityInsightsParams = {},
  signal?: AbortSignal,
): Promise<PriorityInsightListResponse> {
  const queryString = buildQueryString([
    ["only_active", params.only_active],
    ["area_code", params.area_code],
    ["priority_band", params.priority_band],
  ]);

  return apiRequest(`${INSIGHTS_BASE_ENDPOINT}/priority${queryString}`, {
    method: "GET",
    schema: priorityInsightListResponseSchema,
    signal,
  });
}

export async function getWorkloadInsights(
  params: WorkloadInsightsParams = {},
  signal?: AbortSignal,
): Promise<WorkloadInsightListResponse> {
  const queryString = buildQueryString([
    ["only_conflicts", params.only_conflicts],
    ["area_code", params.area_code],
  ]);

  return apiRequest(`${INSIGHTS_BASE_ENDPOINT}/workload${queryString}`, {
    method: "GET",
    schema: workloadInsightListResponseSchema,
    signal,
  });
}

export async function getScheduleRiskInsights(
  params: ScheduleRiskInsightsParams = {},
  signal?: AbortSignal,
): Promise<ScheduleRiskInsightListResponse> {
  const queryString = buildQueryString([
    ["risk_status", params.risk_status],
    ["area_code", params.area_code],
  ]);

  return apiRequest(`${INSIGHTS_BASE_ENDPOINT}/schedule-risk${queryString}`, {
    method: "GET",
    schema: scheduleRiskInsightListResponseSchema,
    signal,
  });
}

export async function getAnomaliesInsights(
  params: AnomaliesInsightsParams = {},
  signal?: AbortSignal,
): Promise<AnomalyInsightListResponse> {
  const queryString = buildQueryString([
    ["only_anomalies", params.only_anomalies],
    ["area_code", params.area_code],
  ]);

  return apiRequest(`${INSIGHTS_BASE_ENDPOINT}/anomalies${queryString}`, {
    method: "GET",
    schema: anomalyInsightListResponseSchema,
    signal,
  });
}
