import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";

import { DemandDetailDialog } from "@/components/demands/DemandDetailDialog";
import { DemandFormDialog } from "@/components/demands/DemandFormDialog";
import { formatPriorityScore } from "@/components/demands/demand-presentation";
import { AnomaliesGovernanceSection } from "@/components/insights/AnomaliesGovernanceSection";
import { InsightsHeaderBar } from "@/components/insights/InsightsHeaderBar";
import { InsightsKpiRow } from "@/components/insights/InsightsKpiRow";
import { PriorityRankingSection } from "@/components/insights/PriorityRankingSection";
import { ScheduleRiskSection } from "@/components/insights/ScheduleRiskSection";
import { WorkloadConflictsSection } from "@/components/insights/WorkloadConflictsSection";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/contexts/auth-context";
import {
  useAnomaliesInsights,
  usePriorityInsights,
  useScheduleRiskInsights,
  useWorkloadInsights,
} from "@/hooks/use-insights";
import { ApiError } from "@/lib/api-client";
import {
  exportAnomaliesInsightsCsv,
  exportExecutiveInsightsCsv,
} from "@/lib/insights-csv";
import type { AreaCode, DemandResponse } from "@/schemas/demand";
import { getDemandById } from "@/services/demands";

const TOAST_AUTO_DISMISS_MS = 3500;

interface FeedbackToast {
  id: number;
  variant: "success" | "destructive";
  message: string;
}

export function InsightsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [selectedArea, setSelectedArea] = useState<AreaCode | "">("");
  const [selectedDemand, setSelectedDemand] = useState<DemandResponse | null>(
    null,
  );
  const [editingDemand, setEditingDemand] = useState<DemandResponse | null>(
    null,
  );
  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [loadingDemandId, setLoadingDemandId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackToast | null>(null);

  const isLoadingDemandRef = useRef(false);
  const isMountedRef = useRef(true);
  const toastSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!feedback) {
      return;
    }

    const timer = window.setTimeout(() => {
      setFeedback(null);
    }, TOAST_AUTO_DISMISS_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [feedback]);

  const showFeedback = useCallback(
    (variant: FeedbackToast["variant"], message: string) => {
      toastSeqRef.current += 1;
      setFeedback({ id: toastSeqRef.current, variant, message });
    },
    [],
  );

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

  const canExportExecutive =
    !priorityQuery.isPending &&
    !scheduleRiskQuery.isPending &&
    Boolean(priorityItems && priorityItems.length > 0);
  const canExportAnomalies =
    !anomaliesQuery.isPending &&
    Boolean(anomalyItems && anomalyItems.length > 0);

  const handleRefresh = () => {
    void Promise.all([
      priorityQuery.refetch(),
      workloadQuery.refetch(),
      scheduleRiskQuery.refetch(),
      anomaliesQuery.refetch(),
    ]);
  };

  const handleExportExecutiveCsv = () => {
    if (!priorityItems || priorityItems.length === 0) {
      return;
    }

    exportExecutiveInsightsCsv(
      priorityItems,
      scheduleRiskItems ?? [],
      selectedArea,
    );
  };

  const handleExportAnomaliesCsv = () => {
    if (!anomalyItems || anomalyItems.length === 0) {
      return;
    }

    exportAnomaliesInsightsCsv(anomalyItems, selectedArea);
  };

  const loadDemandForAction = useCallback(
    async (demandId: string, action: "inspect" | "edit") => {
      if (isLoadingDemandRef.current) {
        return;
      }
      if (action === "edit" && !isAdmin) {
        return;
      }

      isLoadingDemandRef.current = true;
      setLoadingDemandId(demandId);

      try {
        const demand = await getDemandById(demandId);
        if (!isMountedRef.current) {
          return;
        }

        if (action === "inspect") {
          setSelectedDemand(demand);
        } else {
          setEditingDemand(demand);
          setFormDialogOpen(true);
        }
      } catch (error: unknown) {
        if (!isMountedRef.current) {
          return;
        }

        const message =
          error instanceof ApiError
            ? error.message
            : "Não foi possível carregar os dados da demanda selecionada.";
        showFeedback("destructive", message);
      } finally {
        isLoadingDemandRef.current = false;
        if (isMountedRef.current) {
          setLoadingDemandId(null);
        }
      }
    },
    [isAdmin, showFeedback],
  );

  const handleInspectDemand = useCallback(
    (demandId: string) => {
      void loadDemandForAction(demandId, "inspect");
    },
    [loadDemandForAction],
  );

  const handleEditDemand = useCallback(
    (demandId: string) => {
      void loadDemandForAction(demandId, "edit");
    },
    [loadDemandForAction],
  );

  const handleFormSuccess = (savedDemand: DemandResponse) => {
    const formattedScore = formatPriorityScore(savedDemand.priority_score);
    showFeedback(
      "success",
      `Demanda atualizada com sucesso. Pontuação de prioridade recalculada: ${formattedScore}.`,
    );
  };

  const editHandler = isAdmin ? handleEditDemand : undefined;

  return (
    <section className="space-y-6">
      <InsightsHeaderBar
        selectedArea={selectedArea}
        onAreaChange={setSelectedArea}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        onExportExecutiveCsv={handleExportExecutiveCsv}
        onExportAnomaliesCsv={handleExportAnomaliesCsv}
        canExportExecutive={canExportExecutive}
        canExportAnomalies={canExportAnomalies}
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
        onInspectDemand={handleInspectDemand}
        onEditDemand={editHandler}
        loadingDemandId={loadingDemandId}
      />

      <WorkloadConflictsSection
        items={workloadItems}
        isLoading={workloadQuery.isPending}
        isFetching={workloadQuery.isFetching}
        error={workloadQuery.error}
        onRetry={() => {
          void workloadQuery.refetch();
        }}
        selectedArea={selectedArea}
      />

      <ScheduleRiskSection
        items={scheduleRiskItems}
        isLoading={scheduleRiskQuery.isPending}
        isFetching={scheduleRiskQuery.isFetching}
        error={scheduleRiskQuery.error}
        onRetry={() => {
          void scheduleRiskQuery.refetch();
        }}
        onInspectDemand={handleInspectDemand}
        onEditDemand={editHandler}
        loadingDemandId={loadingDemandId}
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
        onInspectDemand={handleInspectDemand}
        onEditDemand={editHandler}
        loadingDemandId={loadingDemandId}
      />

      <DemandDetailDialog
        demand={selectedDemand}
        open={selectedDemand !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedDemand(null);
          }
        }}
      />

      {isAdmin ? (
        <DemandFormDialog
          open={formDialogOpen}
          demand={editingDemand}
          onOpenChange={(open) => {
            setFormDialogOpen(open);
            if (!open) {
              setEditingDemand(null);
            }
          }}
          onSuccess={handleFormSuccess}
        />
      ) : null}

      {feedback ? (
        <div className="fixed right-5 bottom-5 z-50 w-[calc(100vw-2.5rem)] max-w-md">
          <Alert
            variant={feedback.variant}
            role={feedback.variant === "success" ? "status" : "alert"}
            aria-live="polite"
            className="pr-11 shadow-lg"
          >
            {feedback.variant === "success" ? (
              <CheckCircle2 aria-hidden="true" />
            ) : (
              <AlertCircle aria-hidden="true" />
            )}
            <AlertDescription className="font-medium">
              {feedback.message}
            </AlertDescription>
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
              }}
              aria-label="Fechar aviso"
              className="absolute top-2.5 right-2.5 inline-flex size-7 cursor-pointer items-center justify-center rounded-md opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </Alert>
        </div>
      ) : null}
    </section>
  );
}

export default InsightsPage;
