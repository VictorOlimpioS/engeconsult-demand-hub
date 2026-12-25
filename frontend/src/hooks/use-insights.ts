import { keepPreviousData, useQuery } from "@tanstack/react-query";

import type { ApiError } from "@/lib/api-client";
import type {
  AnomaliesInsightsParams,
  AnomalyInsightListResponse,
  PriorityInsightListResponse,
  PriorityInsightsParams,
  ScheduleRiskInsightListResponse,
  ScheduleRiskInsightsParams,
  WorkloadInsightListResponse,
  WorkloadInsightsParams,
} from "@/schemas/insight";
import {
  getAnomaliesInsights,
  getPriorityInsights,
  getScheduleRiskInsights,
  getWorkloadInsights,
} from "@/services/insights";

export const INSIGHTS_QUERY_KEY = ["insights"] as const;

export const insightsQueryKeys = {
  all: INSIGHTS_QUERY_KEY,
  priority: (params: PriorityInsightsParams = {}) =>
    [
      ...INSIGHTS_QUERY_KEY,
      "priority",
      params.area_code ?? "ALL",
      params,
    ] as const,
  workload: (params: WorkloadInsightsParams = {}) =>
    [
      ...INSIGHTS_QUERY_KEY,
      "workload",
      params.area_code ?? "ALL",
      params,
    ] as const,
  scheduleRisk: (params: ScheduleRiskInsightsParams = {}) =>
    [
      ...INSIGHTS_QUERY_KEY,
      "schedule-risk",
      params.area_code ?? "ALL",
      params,
    ] as const,
  anomalies: (params: AnomaliesInsightsParams = {}) =>
    [
      ...INSIGHTS_QUERY_KEY,
      "anomalies",
      params.area_code ?? "ALL",
      params,
    ] as const,
} as const;

export function usePriorityInsights(params: PriorityInsightsParams = {}) {
  return useQuery<PriorityInsightListResponse, ApiError>({
    queryKey: insightsQueryKeys.priority(params),
    queryFn: ({ signal }) => getPriorityInsights(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useWorkloadInsights(params: WorkloadInsightsParams = {}) {
  return useQuery<WorkloadInsightListResponse, ApiError>({
    queryKey: insightsQueryKeys.workload(params),
    queryFn: ({ signal }) => getWorkloadInsights(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useScheduleRiskInsights(
  params: ScheduleRiskInsightsParams = {},
) {
  return useQuery<ScheduleRiskInsightListResponse, ApiError>({
    queryKey: insightsQueryKeys.scheduleRisk(params),
    queryFn: ({ signal }) => getScheduleRiskInsights(params, signal),
    placeholderData: keepPreviousData,
  });
}

export function useAnomaliesInsights(params: AnomaliesInsightsParams = {}) {
  return useQuery<AnomalyInsightListResponse, ApiError>({
    queryKey: insightsQueryKeys.anomalies(params),
    queryFn: ({ signal }) => getAnomaliesInsights(params, signal),
    placeholderData: keepPreviousData,
  });
}
