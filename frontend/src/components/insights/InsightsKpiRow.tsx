import type { ComponentType } from "react";
import {
  Activity,
  AlertTriangle,
  Clock,
  ShieldCheck,
} from "lucide-react";

import {
  formatInteger,
  formatPercent,
} from "@/components/insights/chart-theme";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  aggregateAnomalies,
  aggregatePriorityByBand,
  aggregateScheduleRisk,
  aggregateWorkloadByOwner,
  countOwnersWithExclusiveConflict,
} from "@/lib/insights-aggregations";
import { cn } from "@/lib/utils";
import type {
  AnomalyInsightItem,
  PriorityInsightItem,
  ScheduleRiskInsightItem,
  WorkloadInsightItem,
} from "@/schemas/insight";

export interface InsightsKpiRowProps {
  priorityItems: readonly PriorityInsightItem[] | undefined;
  priorityLoading: boolean;
  priorityError: boolean;
  workloadItems: readonly WorkloadInsightItem[] | undefined;
  workloadLoading: boolean;
  workloadError: boolean;
  scheduleRiskItems: readonly ScheduleRiskInsightItem[] | undefined;
  scheduleRiskLoading: boolean;
  scheduleRiskError: boolean;
  anomalyItems: readonly AnomalyInsightItem[] | undefined;
  anomaliesLoading: boolean;
  anomaliesError: boolean;
}

interface KpiCardProps {
  title: string;
  value: string;
  detail: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  isLoading: boolean;
  hasError: boolean;
  tone?: "neutral" | "danger" | "warning" | "success";
}

function KpiCard({
  title,
  value,
  detail,
  icon: Icon,
  isLoading,
  hasError,
  tone = "neutral",
}: KpiCardProps) {
  const toneBorderClass =
    !isLoading && !hasError && tone === "danger"
      ? "border-destructive-border"
      : !isLoading && !hasError && tone === "warning"
        ? "border-warning-border"
        : "border-border";

  const toneIconClass =
    !isLoading && !hasError && tone === "danger"
      ? "bg-destructive-subtle text-destructive"
      : !isLoading && !hasError && tone === "warning"
        ? "bg-warning-subtle text-warning"
        : !isLoading && !hasError && tone === "success"
          ? "bg-success-subtle text-success"
          : "bg-accent text-accent-foreground";

  const toneValueClass =
    !isLoading && !hasError && tone === "danger"
      ? "text-destructive"
      : !isLoading && !hasError && tone === "warning"
        ? "text-warning"
        : "text-foreground";

  return (
    <Card className={cn("h-full", toneBorderClass)}>
      <CardContent className="flex h-full flex-col justify-between gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {title}
          </p>
          <div
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-md",
              toneIconClass,
            )}
          >
            <Icon className="h-4 w-4" aria-hidden={true} />
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2" aria-busy="true" aria-label={`Carregando ${title}`}>
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-4 w-40" />
          </div>
        ) : hasError ? (
          <div className="space-y-1">
            <p className="text-2xl font-semibold tracking-tight text-muted-foreground tabular-nums">
              —
            </p>
            <p className="text-xs text-muted-foreground">
              Indisponível no momento
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <p
              className={cn(
                "text-2xl font-semibold tracking-tight tabular-nums",
                toneValueClass,
              )}
            >
              {value}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">
              {detail}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function InsightsKpiRow({
  priorityItems,
  priorityLoading,
  priorityError,
  workloadItems,
  workloadLoading,
  workloadError,
  scheduleRiskItems,
  scheduleRiskLoading,
  scheduleRiskError,
  anomalyItems,
  anomaliesLoading,
  anomaliesError,
}: InsightsKpiRowProps) {
  const priorityBands = aggregatePriorityByBand(priorityItems ?? []);
  const activeDemandsTotal = priorityBands.reduce(
    (sum, bucket) => sum + bucket.active,
    0,
  );
  const totalDemandsInScope = priorityItems?.length ?? 0;
  const p1ActiveCount =
    priorityBands.find((bucket) => bucket.band === "P1 - Crítica")?.active ?? 0;

  const conflictOwnersCount = countOwnersWithExclusiveConflict(
    workloadItems ?? [],
  );
  const activeOwnersCount = aggregateWorkloadByOwner(
    workloadItems ?? [],
  ).filter((owner) => owner.active_demands > 0).length;

  const scheduleSummary = aggregateScheduleRisk(scheduleRiskItems ?? []);
  const withoutEndDateCount =
    scheduleSummary.buckets.find((bucket) => bucket.status === "SEM_DATA_FINAL")
      ?.count ?? 0;

  const anomaliesSummary = aggregateAnomalies(anomalyItems ?? []);

  const scheduleDetail =
    scheduleSummary.maxDaysOverdue > 0
      ? `${formatInteger(withoutEndDateCount)} sem data final · maior atraso: ${formatInteger(scheduleSummary.maxDaysOverdue)} d`
      : `${formatInteger(withoutEndDateCount)} sem data final · nenhum atraso ativo`;

  const complianceTone =
    anomaliesSummary.totalDemands === 0
      ? "neutral"
      : anomaliesSummary.complianceRatePct >= 80
        ? "success"
        : "warning";

  return (
    <section
      aria-label="Indicadores executivos principais"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <KpiCard
        title="Demandas Ativas"
        value={formatInteger(activeDemandsTotal)}
        detail={`${formatInteger(p1ActiveCount)} P1 - Crítica ativas · ${formatInteger(totalDemandsInScope)} no escopo`}
        icon={Activity}
        isLoading={priorityLoading && priorityItems === undefined}
        hasError={priorityError && priorityItems === undefined}
      />

      <KpiCard
        title="Conflitos Exclusivos"
        value={formatInteger(conflictOwnersCount)}
        detail={`${formatInteger(activeOwnersCount)} responsáveis com demandas ativas`}
        icon={AlertTriangle}
        isLoading={workloadLoading && workloadItems === undefined}
        hasError={workloadError && workloadItems === undefined}
        tone={conflictOwnersCount > 0 ? "danger" : "neutral"}
      />

      <KpiCard
        title="Prazos em Alerta"
        value={formatInteger(scheduleSummary.overdueCount)}
        detail={scheduleDetail}
        icon={Clock}
        isLoading={scheduleRiskLoading && scheduleRiskItems === undefined}
        hasError={scheduleRiskError && scheduleRiskItems === undefined}
        tone={
          scheduleSummary.overdueCount > 0
            ? "danger"
            : withoutEndDateCount > 0
              ? "warning"
              : "neutral"
        }
      />

      <KpiCard
        title="Conformidade Cadastral"
        value={
          anomaliesSummary.totalDemands === 0
            ? "—"
            : formatPercent(anomaliesSummary.complianceRatePct, 1)
        }
        detail={
          anomaliesSummary.totalDemands === 0
            ? "Nenhuma demanda no escopo"
            : `${formatInteger(anomaliesSummary.cleanCount)} de ${formatInteger(anomaliesSummary.totalDemands)} sem anomalias`
        }
        icon={ShieldCheck}
        isLoading={anomaliesLoading && anomalyItems === undefined}
        hasError={anomaliesError && anomalyItems === undefined}
        tone={complianceTone}
      />
    </section>
  );
}
