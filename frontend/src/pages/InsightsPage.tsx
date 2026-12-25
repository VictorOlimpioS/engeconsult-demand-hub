import { useState } from "react";

import { AnomaliesGovernanceSection } from "@/components/insights/AnomaliesGovernanceSection";
import { InsightsHeaderBar } from "@/components/insights/InsightsHeaderBar";
import { InsightsKpiRow } from "@/components/insights/InsightsKpiRow";
import { PriorityRankingSection } from "@/components/insights/PriorityRankingSection";
import { ScheduleRiskSection } from "@/components/insights/ScheduleRiskSection";
import { WorkloadConflictsSection } from "@/components/insights/WorkloadConflictsSection";
import {
  useAnomaliesInsights,
  usePriorityInsights,
  useScheduleRiskInsights,
  useWorkloadInsights,
} from "@/hooks/use-insights";
import type { AreaCode } from "@/schemas/demand";

export function InsightsPage() {
  const [selectedArea, setSelectedArea] = useState<AreaCode | "">("");

  const areaCode = selectedArea === "" ? undefined : selectedArea;

  const priorityQuery = usePriorityInsights({ area_code: areaCode });
  const workloadQuery = useWorkloadInsights({ area_code: areaCode });
  const scheduleRiskQuery = useScheduleRiskInsights({ area_code: areaCode });
  const anomaliesQuery = useAnomaliesInsights({ area_code: areaCode });

  const priorityItems = priorityQuery.isError
    ? undefined
    : priorityQuery.data?.items;
  const workloadItems = workloadQuery.isError
    ? undefined
    : workloadQuery.data?.items;
  const scheduleRiskItems = scheduleRiskQuery.isError
    ? undefined
    : scheduleRiskQuery.data?.items;
  const anomalyItems = anomaliesQuery.isError
    ? undefined
    : anomaliesQuery.data?.items;

  const isRefreshing =
    priorityQuery.isFetching ||
    workloadQuery.isFetching ||
    scheduleRiskQuery.isFetching ||
    anomaliesQuery.isFetching;

  const handleRefresh = () => {
    void Promise.all([
      priorityQuery.refetch(),
      workloadQuery.refetch(),
      scheduleRiskQuery.refetch(),
      anomaliesQuery.refetch(),
    ]);
  };

  return (
    <section className="space-y-6">
      <InsightsHeaderBar
        selectedArea={selectedArea}
        onAreaChange={setSelectedArea}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

      <InsightsKpiRow
        priorityItems={priorityItems}
        priorityLoading={priorityQuery.isPending}
        priorityError={priorityQuery.isError}
        workloadItems={workloadItems}
        workloadLoading={workloadQuery.isPending}
        workloadError={workloadQuery.isError}
        scheduleRiskItems={scheduleRiskItems}
        scheduleRiskLoading={scheduleRiskQuery.isPending}
        scheduleRiskError={scheduleRiskQuery.isError}
        anomalyItems={anomalyItems}
        anomaliesLoading={anomaliesQuery.isPending}
        anomaliesError={anomaliesQuery.isError}
      />

      <PriorityRankingSection
        items={priorityItems}
        isLoading={priorityQuery.isPending}
        isFetching={priorityQuery.isFetching}
        error={priorityQuery.error}
        onRetry={() => {
          void priorityQuery.refetch();
        }}
      />

      <WorkloadConflictsSection
        items={workloadItems}
        isLoading={workloadQuery.isPending}
        isFetching={workloadQuery.isFetching}
        error={workloadQuery.error}
        onRetry={() => {
          void workloadQuery.refetch();
        }}
      />

      <ScheduleRiskSection
        items={scheduleRiskItems}
        isLoading={scheduleRiskQuery.isPending}
        isFetching={scheduleRiskQuery.isFetching}
        error={scheduleRiskQuery.error}
        onRetry={() => {
          void scheduleRiskQuery.refetch();
        }}
      />

      <AnomaliesGovernanceSection
        items={anomalyItems}
        isLoading={anomaliesQuery.isPending}
        isError={anomaliesQuery.isError}
        error={anomaliesQuery.error}
        isFetching={anomaliesQuery.isFetching}
        onRetry={() => {
          void anomaliesQuery.refetch();
        }}
      />
    </section>
  );
}

export default InsightsPage;
