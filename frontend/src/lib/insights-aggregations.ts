import {
  ANOMALY_FLAG_KEYS,
  ANOMALY_FLAG_LABELS,
  SCHEDULE_RISK_LABELS,
  type AnomalyFlagKey,
  type AnomalyInsightItem,
  type AreaCode,
  type PriorityBand,
  type PriorityInsightItem,
  type ScheduleRiskInsightItem,
  type ScheduleRiskStatus,
  type WorkloadInsightItem,
} from "@/schemas/insight";

export const PRIORITY_BAND_ORDER: readonly PriorityBand[] = [
  "P1 - Crítica",
  "P2 - Alta",
  "P3 - Média",
  "P4 - Baixa",
] as const;

export const SCHEDULE_RISK_ORDER: readonly ScheduleRiskStatus[] = [
  "ATRASADA",
  "VENCE_EM_7_DIAS",
  "SEM_DATA_FINAL",
  "NO_PRAZO",
  "CONCLUIDA",
  "CANCELADA",
] as const;

export interface PriorityBandBucket {
  readonly band: PriorityBand;
  readonly total: number;
  readonly active: number;
}

export interface AggregatedOwnerWorkload {
  readonly owner_id: number;
  readonly owner_name: string;
  readonly areas: readonly AreaCode[];
  readonly area_names: readonly string[];
  readonly total_demands: number;
  readonly active_demands: number;
  readonly completed_demands: number;
  readonly cancelled_demands: number;
  readonly active_estimated_days: number;
  readonly critical_active_demands: number;
  readonly active_exclusive_demands: number;
  // Coluna de janela no nivel do responsavel: nunca somar entre areas.
  readonly owner_total_active_exclusive_demands: number;
  readonly has_exclusive_conflict: boolean;
}

export interface ScheduleRiskBucket {
  readonly status: ScheduleRiskStatus;
  readonly label: string;
  readonly count: number;
}

export interface ScheduleRiskSummary {
  readonly buckets: readonly ScheduleRiskBucket[];
  readonly totalDemands: number;
  readonly overdueCount: number;
  readonly maxDaysOverdue: number;
  readonly overrunCount: number;
  readonly overrunDemands: readonly ScheduleRiskInsightItem[];
}

export interface AnomalyFlagBucket {
  readonly key: AnomalyFlagKey;
  readonly label: string;
  readonly count: number;
}

export interface AnomaliesSummary {
  readonly totalDemands: number;
  readonly anomalousCount: number;
  readonly cleanCount: number;
  readonly complianceRatePct: number;
  readonly flagCounts: Readonly<Record<AnomalyFlagKey, number>>;
  readonly flags: readonly AnomalyFlagBucket[];
}

export function aggregatePriorityByBand(
  items: readonly PriorityInsightItem[],
): PriorityBandBucket[] {
  const counts = new Map<PriorityBand, { total: number; active: number }>();

  for (const band of PRIORITY_BAND_ORDER) {
    counts.set(band, { total: 0, active: 0 });
  }

  for (const item of items) {
    const entry = counts.get(item.priority_band);
    if (!entry) {
      continue;
    }

    entry.total += 1;
    if (item.is_active) {
      entry.active += 1;
    }
  }

  return PRIORITY_BAND_ORDER.map((band) => {
    const entry = counts.get(band) ?? { total: 0, active: 0 };
    return {
      band,
      total: entry.total,
      active: entry.active,
    };
  });
}

export function getTopActivePriorityDemands(
  items: readonly PriorityInsightItem[],
  limit = 10,
): PriorityInsightItem[] {
  const safeLimit = Math.max(0, limit);
  if (safeLimit === 0) {
    return [];
  }

  return items
    .filter((item) => item.is_active)
    .sort((a, b) => {
      const rankA = a.active_priority_rank ?? Number.MAX_SAFE_INTEGER;
      const rankB = b.active_priority_rank ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      if (a.priority_score !== b.priority_score) {
        return b.priority_score - a.priority_score;
      }
      if (a.estimated_days !== b.estimated_days) {
        return a.estimated_days - b.estimated_days;
      }
      return a.project_name.localeCompare(b.project_name, "pt-BR");
    })
    .slice(0, safeLimit);
}

interface MutableOwnerWorkload {
  owner_id: number;
  owner_name: string;
  areasSet: Set<AreaCode>;
  areaNamesSet: Set<string>;
  total_demands: number;
  active_demands: number;
  completed_demands: number;
  cancelled_demands: number;
  active_estimated_days: number;
  critical_active_demands: number;
  active_exclusive_demands: number;
  owner_total_active_exclusive_demands: number;
  has_exclusive_conflict: boolean;
}

export function aggregateWorkloadByOwner(
  items: readonly WorkloadInsightItem[],
): AggregatedOwnerWorkload[] {
  const byOwner = new Map<number, MutableOwnerWorkload>();

  for (const item of items) {
    const existing = byOwner.get(item.owner_id);
    if (!existing) {
      byOwner.set(item.owner_id, {
        owner_id: item.owner_id,
        owner_name: item.owner_name,
        areasSet: new Set<AreaCode>([item.area_code]),
        areaNamesSet: new Set<string>([item.area_name]),
        total_demands: item.total_demands,
        active_demands: item.active_demands,
        completed_demands: item.completed_demands,
        cancelled_demands: item.cancelled_demands,
        active_estimated_days: item.active_estimated_days,
        critical_active_demands: item.critical_active_demands,
        active_exclusive_demands: item.active_exclusive_demands,
        owner_total_active_exclusive_demands:
          item.owner_total_active_exclusive_demands,
        has_exclusive_conflict: item.has_exclusive_conflict,
      });
      continue;
    }

    existing.areasSet.add(item.area_code);
    existing.areaNamesSet.add(item.area_name);
    existing.total_demands += item.total_demands;
    existing.active_demands += item.active_demands;
    existing.completed_demands += item.completed_demands;
    existing.cancelled_demands += item.cancelled_demands;
    existing.active_estimated_days += item.active_estimated_days;
    existing.critical_active_demands += item.critical_active_demands;
    existing.active_exclusive_demands += item.active_exclusive_demands;
    existing.owner_total_active_exclusive_demands = Math.max(
      existing.owner_total_active_exclusive_demands,
      item.owner_total_active_exclusive_demands,
    );
    existing.has_exclusive_conflict =
      existing.has_exclusive_conflict || item.has_exclusive_conflict;
  }

  return Array.from(byOwner.values())
    .map<AggregatedOwnerWorkload>((owner) => ({
      owner_id: owner.owner_id,
      owner_name: owner.owner_name,
      areas: Array.from(owner.areasSet),
      area_names: Array.from(owner.areaNamesSet).sort((a, b) =>
        a.localeCompare(b, "pt-BR"),
      ),
      total_demands: owner.total_demands,
      active_demands: owner.active_demands,
      completed_demands: owner.completed_demands,
      cancelled_demands: owner.cancelled_demands,
      active_estimated_days: owner.active_estimated_days,
      critical_active_demands: owner.critical_active_demands,
      active_exclusive_demands: owner.active_exclusive_demands,
      owner_total_active_exclusive_demands:
        owner.owner_total_active_exclusive_demands,
      has_exclusive_conflict: owner.has_exclusive_conflict,
    }))
    .sort((a, b) => {
      if (a.active_estimated_days !== b.active_estimated_days) {
        return b.active_estimated_days - a.active_estimated_days;
      }
      if (a.active_demands !== b.active_demands) {
        return b.active_demands - a.active_demands;
      }
      return a.owner_name.localeCompare(b.owner_name, "pt-BR");
    });
}

export function countOwnersWithExclusiveConflict(
  items: readonly WorkloadInsightItem[],
): number {
  const conflictedOwnerIds = new Set<number>();

  for (const item of items) {
    if (item.has_exclusive_conflict) {
      conflictedOwnerIds.add(item.owner_id);
    }
  }

  return conflictedOwnerIds.size;
}

export function aggregateScheduleRisk(
  items: readonly ScheduleRiskInsightItem[],
): ScheduleRiskSummary {
  const counts = new Map<ScheduleRiskStatus, number>();
  for (const status of SCHEDULE_RISK_ORDER) {
    counts.set(status, 0);
  }

  let overdueCount = 0;
  let maxDaysOverdue = 0;
  const overrunDemands: ScheduleRiskInsightItem[] = [];

  for (const item of items) {
    counts.set(
      item.schedule_risk_status,
      (counts.get(item.schedule_risk_status) ?? 0) + 1,
    );

    if (item.schedule_risk_status === "ATRASADA") {
      overdueCount += 1;
    }

    if (item.days_overdue > maxDaysOverdue) {
      maxDaysOverdue = item.days_overdue;
    }

    if (
      item.schedule_overrun_days !== null &&
      item.schedule_overrun_days > 0
    ) {
      overrunDemands.push(item);
    }
  }

  overrunDemands.sort((a, b) => {
    const overrunDiff =
      (b.schedule_overrun_days ?? 0) - (a.schedule_overrun_days ?? 0);
    if (overrunDiff !== 0) {
      return overrunDiff;
    }
    return a.project_name.localeCompare(b.project_name, "pt-BR");
  });

  const buckets: ScheduleRiskBucket[] = SCHEDULE_RISK_ORDER.map((status) => ({
    status,
    label: SCHEDULE_RISK_LABELS[status],
    count: counts.get(status) ?? 0,
  }));

  return {
    buckets,
    totalDemands: items.length,
    overdueCount,
    maxDaysOverdue,
    overrunCount: overrunDemands.length,
    overrunDemands,
  };
}

export function aggregateAnomalies(
  items: readonly AnomalyInsightItem[],
): AnomaliesSummary {
  const flagCounts: Record<AnomalyFlagKey, number> = {
    completed_below_100_pct: 0,
    completed_without_end_date: 0,
    planning_with_progress: 0,
    active_without_end_date: 0,
    observation_blocker_detected: 0,
  };

  let anomalousCount = 0;

  for (const item of items) {
    if (item.has_anomaly) {
      anomalousCount += 1;
    }

    for (const key of ANOMALY_FLAG_KEYS) {
      if (item[key]) {
        flagCounts[key] += 1;
      }
    }
  }

  const totalDemands = items.length;
  const cleanCount = totalDemands - anomalousCount;
  const complianceRatePct =
    totalDemands === 0
      ? 0
      : Number(((cleanCount / totalDemands) * 100).toFixed(1));

  const flags: AnomalyFlagBucket[] = ANOMALY_FLAG_KEYS.map((key) => ({
    key,
    label: ANOMALY_FLAG_LABELS[key],
    count: flagCounts[key],
  }));

  return {
    totalDemands,
    anomalousCount,
    cleanCount,
    complianceRatePct,
    flagCounts,
    flags,
  };
}
