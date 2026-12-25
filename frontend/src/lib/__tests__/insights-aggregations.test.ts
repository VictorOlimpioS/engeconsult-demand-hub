import { describe, expect, it } from "vitest";

import {
  PRIORITY_BAND_ORDER,
  aggregateAnomalies,
  aggregatePriorityByBand,
  aggregateScheduleRisk,
  aggregateWorkloadByOwner,
  countOwnersWithExclusiveConflict,
  getTopActivePriorityDemands,
} from "@/lib/insights-aggregations";
import type {
  AnomalyInsightItem,
  PriorityInsightItem,
  ScheduleRiskInsightItem,
  WorkloadInsightItem,
} from "@/schemas/insight";

function buildPriorityItem(
  overrides: Partial<PriorityInsightItem> = {},
): PriorityInsightItem {
  return {
    demand_id: "11111111-1111-4111-8111-111111111111",
    external_item_code: 10,
    project_name: "Portal Corporativo",
    objective: "Modernizar atendimento interno",
    area_code: "TI",
    area_name: "TI",
    requester_name: "Maria Oliveira",
    owner_name: "Carlos Pereira",
    status: "IN_PROGRESS",
    is_active: true,
    impact: "CRITICAL",
    urgency: "HIGH",
    effort: "MEDIUM",
    priority_score: 8.5,
    priority_band: "P1 - Crítica",
    active_priority_rank: 1,
    requires_exclusive_dedication: false,
    estimated_days: 15,
    progress_pct: 40,
    project_demand_count: 1,
    project_active_demand_count: 1,
    project_avg_priority_score: 8.5,
    ...overrides,
  };
}

function buildWorkloadItem(
  overrides: Partial<WorkloadInsightItem> = {},
): WorkloadInsightItem {
  return {
    owner_id: 1,
    owner_name: "Carlos Pereira",
    area_code: "TI",
    area_name: "TI",
    total_demands: 2,
    active_demands: 2,
    completed_demands: 0,
    cancelled_demands: 0,
    active_estimated_days: 20,
    critical_active_demands: 1,
    active_exclusive_demands: 1,
    owner_total_active_exclusive_demands: 1,
    has_exclusive_conflict: false,
    ...overrides,
  };
}

function buildAnomalyItem(
  overrides: Partial<AnomalyInsightItem> = {},
): AnomalyInsightItem {
  return {
    demand_id: "22222222-2222-4222-8222-222222222222",
    external_item_code: 20,
    project_name: "Migração ERP",
    area_code: "DESENVOLVIMENTO",
    area_name: "Desenvolvimento",
    owner_name: "Ana Souza",
    status: "IN_PROGRESS",
    end_date: "2026-08-30",
    progress_pct: 50,
    observation: null,
    completed_below_100_pct: false,
    completed_without_end_date: false,
    planning_with_progress: false,
    active_without_end_date: false,
    observation_blocker_detected: false,
    anomaly_count: 0,
    has_anomaly: false,
    anomaly_summary: null,
    ...overrides,
  };
}

function buildScheduleRiskItem(
  overrides: Partial<ScheduleRiskInsightItem> = {},
): ScheduleRiskInsightItem {
  return {
    demand_id: "33333333-3333-4333-8333-333333333333",
    external_item_code: 30,
    project_name: "Hardening Firewall",
    area_code: "SEGURANCA",
    area_name: "Segurança",
    owner_name: "Bruno Lima",
    status: "IN_PROGRESS",
    start_date: "2026-01-10",
    end_date: "2026-02-10",
    estimated_days: 15,
    progress_pct: 60,
    schedule_risk_status: "NO_PRAZO",
    days_overdue: 0,
    calendar_duration_days: 31,
    schedule_overrun_days: null,
    ...overrides,
  };
}

describe("insights-aggregations", () => {
  describe("VIEW 1 — priority (aggregatePriorityByBand e getTopActivePriorityDemands)", () => {
    it("counts real demand grain across P1..P4 without summing project_* window metrics across rows", () => {
      // Three rows belong to the same project and repeat identical SQL window metrics.
      const items: PriorityInsightItem[] = [
        buildPriorityItem({
          demand_id: "11111111-1111-4111-8111-111111111101",
          project_name: "Portal Corporativo",
          priority_band: "P1 - Crítica",
          priority_score: 9.0,
          active_priority_rank: 1,
          is_active: true,
          status: "IN_PROGRESS",
          project_demand_count: 3,
          project_active_demand_count: 2,
          project_avg_priority_score: 7.5,
        }),
        buildPriorityItem({
          demand_id: "11111111-1111-4111-8111-111111111102",
          project_name: "Portal Corporativo",
          priority_band: "P1 - Crítica",
          priority_score: 8.5,
          active_priority_rank: null,
          is_active: false,
          status: "COMPLETED",
          project_demand_count: 3,
          project_active_demand_count: 2,
          project_avg_priority_score: 7.5,
        }),
        buildPriorityItem({
          demand_id: "11111111-1111-4111-8111-111111111103",
          project_name: "Portal Corporativo",
          priority_band: "P2 - Alta",
          priority_score: 5.0,
          active_priority_rank: 2,
          is_active: true,
          status: "PLANNING",
          project_demand_count: 3,
          project_active_demand_count: 2,
          project_avg_priority_score: 7.5,
        }),
        buildPriorityItem({
          demand_id: "11111111-1111-4111-8111-111111111104",
          project_name: "Inventário de Ativos",
          priority_band: "P3 - Média",
          priority_score: 3.5,
          active_priority_rank: 3,
          is_active: true,
          status: "PAUSED",
          project_demand_count: 1,
          project_active_demand_count: 1,
          project_avg_priority_score: 3.5,
        }),
      ];

      const buckets = aggregatePriorityByBand(items);

      expect(buckets.map((bucket) => bucket.band)).toEqual(PRIORITY_BAND_ORDER);
      expect(buckets).toEqual([
        { band: "P1 - Crítica", total: 2, active: 1 },
        { band: "P2 - Alta", total: 1, active: 1 },
        { band: "P3 - Média", total: 1, active: 1 },
        { band: "P4 - Baixa", total: 0, active: 0 },
      ]);

      const totalAcrossBands = buckets.reduce(
        (acc, bucket) => acc + bucket.total,
        0,
      );
      const activeAcrossBands = buckets.reduce(
        (acc, bucket) => acc + bucket.active,
        0,
      );
      expect(totalAcrossBands).toBe(4);
      expect(activeAcrossBands).toBe(3);

      // Window metrics remain untouched per row when ranking active demands.
      const topActive = getTopActivePriorityDemands(items, 10);
      expect(topActive).toHaveLength(3);
      expect(topActive.map((item) => item.demand_id)).toEqual([
        "11111111-1111-4111-8111-111111111101",
        "11111111-1111-4111-8111-111111111103",
        "11111111-1111-4111-8111-111111111104",
      ]);
      expect(topActive[0]?.project_demand_count).toBe(3);
      expect(topActive[0]?.project_active_demand_count).toBe(2);
      expect(topActive[0]?.project_avg_priority_score).toBe(7.5);
    });

    it("handles empty inputs and zero limit safely", () => {
      expect(aggregatePriorityByBand([])).toEqual([
        { band: "P1 - Crítica", total: 0, active: 0 },
        { band: "P2 - Alta", total: 0, active: 0 },
        { band: "P3 - Média", total: 0, active: 0 },
        { band: "P4 - Baixa", total: 0, active: 0 },
      ]);

      expect(getTopActivePriorityDemands([buildPriorityItem()], 0)).toEqual([]);
    });
  });

  describe("VIEW 2 — workload (prevencao de dupla contagem BI)", () => {
    it("sums only additive metrics across areas without doubling owner_total_active_exclusive_demands and counts 1 conflicted owner", () => {
      // Same owner_id appears in two different areas with identical window count = 2.
      const items: WorkloadInsightItem[] = [
        buildWorkloadItem({
          owner_id: 7,
          owner_name: "Carlos Pereira",
          area_code: "TI",
          area_name: "TI",
          total_demands: 4,
          active_demands: 3,
          completed_demands: 1,
          cancelled_demands: 0,
          active_estimated_days: 20,
          critical_active_demands: 1,
          active_exclusive_demands: 1,
          owner_total_active_exclusive_demands: 2,
          has_exclusive_conflict: true,
        }),
        buildWorkloadItem({
          owner_id: 7,
          owner_name: "Carlos Pereira",
          area_code: "INFRAESTRUTURA",
          area_name: "Infraestrutura",
          total_demands: 3,
          active_demands: 2,
          completed_demands: 0,
          cancelled_demands: 1,
          active_estimated_days: 15,
          critical_active_demands: 2,
          active_exclusive_demands: 1,
          owner_total_active_exclusive_demands: 2,
          has_exclusive_conflict: true,
        }),
        buildWorkloadItem({
          owner_id: 9,
          owner_name: "Ana Souza",
          area_code: "DESENVOLVIMENTO",
          area_name: "Desenvolvimento",
          total_demands: 2,
          active_demands: 1,
          completed_demands: 1,
          cancelled_demands: 0,
          active_estimated_days: 10,
          critical_active_demands: 0,
          active_exclusive_demands: 1,
          owner_total_active_exclusive_demands: 1,
          has_exclusive_conflict: false,
        }),
      ];

      const aggregated = aggregateWorkloadByOwner(items);

      expect(aggregated).toHaveLength(2);
      expect(aggregated[0]).toEqual({
        owner_id: 7,
        owner_name: "Carlos Pereira",
        areas: ["TI", "INFRAESTRUTURA"],
        area_names: ["Infraestrutura", "TI"],
        total_demands: 7,
        active_demands: 5,
        completed_demands: 1,
        cancelled_demands: 1,
        active_estimated_days: 35,
        critical_active_demands: 3,
        active_exclusive_demands: 2,
        owner_total_active_exclusive_demands: 2,
        has_exclusive_conflict: true,
      });

      expect(aggregated[1]?.owner_id).toBe(9);
      expect(aggregated[1]?.has_exclusive_conflict).toBe(false);

      // Must deduplicate by owner_id: 1 conflicted owner, never 2.
      expect(countOwnersWithExclusiveConflict(items)).toBe(1);
    });

    it("returns zero conflicted owners when no owner has exclusive conflict", () => {
      const items: WorkloadInsightItem[] = [
        buildWorkloadItem({ owner_id: 1, has_exclusive_conflict: false }),
        buildWorkloadItem({ owner_id: 2, has_exclusive_conflict: false }),
      ];

      expect(countOwnersWithExclusiveConflict(items)).toBe(0);
    });
  });

  describe("VIEW 3 — schedule risk (aggregateScheduleRisk)", () => {
    it("summarizes risk buckets, max overdue days, and sorted overrun demands", () => {
      const items: ScheduleRiskInsightItem[] = [
        buildScheduleRiskItem({
          demand_id: "33333333-3333-4333-8333-333333333301",
          project_name: "Backup Offsite",
          schedule_risk_status: "ATRASADA",
          days_overdue: 12,
          schedule_overrun_days: 5,
        }),
        buildScheduleRiskItem({
          demand_id: "33333333-3333-4333-8333-333333333302",
          project_name: "Upgrade Banco",
          schedule_risk_status: "ATRASADA",
          days_overdue: 4,
          schedule_overrun_days: 14,
        }),
        buildScheduleRiskItem({
          demand_id: "33333333-3333-4333-8333-333333333303",
          project_name: "Portal BI",
          schedule_risk_status: "NO_PRAZO",
          days_overdue: 0,
          schedule_overrun_days: 0,
        }),
      ];

      const summary = aggregateScheduleRisk(items);

      expect(summary.totalDemands).toBe(3);
      expect(summary.overdueCount).toBe(2);
      expect(summary.maxDaysOverdue).toBe(12);
      expect(summary.overrunCount).toBe(2);
      expect(summary.overrunDemands.map((item) => item.project_name)).toEqual([
        "Upgrade Banco",
        "Backup Offsite",
      ]);
    });
  });

  describe("VIEW 4 — anomalies (aggregateAnomalies)", () => {
    it("returns 0% compliance and zeroed flags for an empty scope (0 items)", () => {
      const summary = aggregateAnomalies([]);

      expect(summary.totalDemands).toBe(0);
      expect(summary.anomalousCount).toBe(0);
      expect(summary.cleanCount).toBe(0);
      expect(summary.complianceRatePct).toBe(0);
      expect(summary.flagCounts).toEqual({
        completed_below_100_pct: 0,
        completed_without_end_date: 0,
        planning_with_progress: 0,
        active_without_end_date: 0,
        observation_blocker_detected: 0,
      });
    });

    it("returns 100% compliance for 1 clean demand and 0% for 1 anomalous demand", () => {
      const cleanSummary = aggregateAnomalies([buildAnomalyItem()]);
      expect(cleanSummary.totalDemands).toBe(1);
      expect(cleanSummary.cleanCount).toBe(1);
      expect(cleanSummary.anomalousCount).toBe(0);
      expect(cleanSummary.complianceRatePct).toBe(100);

      const anomalousSummary = aggregateAnomalies([
        buildAnomalyItem({
          status: "COMPLETED",
          end_date: null,
          progress_pct: 80,
          completed_below_100_pct: true,
          completed_without_end_date: true,
          anomaly_count: 2,
          has_anomaly: true,
          anomaly_summary:
            "Concluída com progresso < 100%; Concluída sem data final",
        }),
      ]);
      expect(anomalousSummary.totalDemands).toBe(1);
      expect(anomalousSummary.cleanCount).toBe(0);
      expect(anomalousSummary.anomalousCount).toBe(1);
      expect(anomalousSummary.complianceRatePct).toBe(0);
      expect(anomalousSummary.flagCounts.completed_below_100_pct).toBe(1);
      expect(anomalousSummary.flagCounts.completed_without_end_date).toBe(1);
    });

    it("computes compliance rate over 100% of the scope even when a single demand has multiple flags", () => {
      const items: AnomalyInsightItem[] = [
        buildAnomalyItem({
          demand_id: "22222222-2222-4222-8222-222222222201",
          has_anomaly: false,
          anomaly_count: 0,
        }),
        buildAnomalyItem({
          demand_id: "22222222-2222-4222-8222-222222222202",
          has_anomaly: false,
          anomaly_count: 0,
        }),
        buildAnomalyItem({
          demand_id: "22222222-2222-4222-8222-222222222203",
          status: "PLANNING",
          end_date: null,
          progress_pct: 25,
          planning_with_progress: true,
          active_without_end_date: true,
          observation_blocker_detected: true,
          anomaly_count: 3,
          has_anomaly: true,
          anomaly_summary: "Múltiplas pendências cadastrais",
        }),
      ];

      const summary = aggregateAnomalies(items);

      expect(summary.totalDemands).toBe(3);
      expect(summary.cleanCount).toBe(2);
      expect(summary.anomalousCount).toBe(1);
      expect(summary.complianceRatePct).toBe(66.7);
      expect(summary.flagCounts).toEqual({
        completed_below_100_pct: 0,
        completed_without_end_date: 0,
        planning_with_progress: 1,
        active_without_end_date: 1,
        observation_blocker_detected: 1,
      });
    });
  });
});
