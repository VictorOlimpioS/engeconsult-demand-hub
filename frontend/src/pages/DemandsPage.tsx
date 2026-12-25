import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Plus, X } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { DeleteDemandDialog } from "@/components/demands/DeleteDemandDialog";
import { DemandDetailDialog } from "@/components/demands/DemandDetailDialog";
import {
  DemandFiltersBar,
  type PageSizeOption,
} from "@/components/demands/DemandFiltersBar";
import {
  DemandFormDialog,
  type DemandFormMode,
} from "@/components/demands/DemandFormDialog";
import { DemandsTable } from "@/components/demands/DemandsTable";
import { formatPriorityScore } from "@/components/demands/demand-presentation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";
import { useDemandsList } from "@/hooks/use-demands";
import {
  areaCodeSchema,
  type AreaCode,
  type DemandListParams,
  type DemandResponse,
  type DemandSortBy,
  type DemandStatus,
  type SortOrder,
} from "@/schemas/demand";

const FILTER_DEBOUNCE_MS = 350;
const TOAST_AUTO_DISMISS_MS = 3500;

interface FeedbackToast {
  id: number;
  variant: "success" | "destructive";
  message: string;
}

function parseAreaQueryParam(searchParams: URLSearchParams): AreaCode | "" {
  const parsed = areaCodeSchema.safeParse(searchParams.get("area"));
  return parsed.success ? parsed.data : "";
}

function parseOwnerQueryParam(searchParams: URLSearchParams): string {
  return (searchParams.get("owner") ?? "").trim();
}

export function DemandsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [searchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [ownerInput, setOwnerInput] = useState(() =>
    parseOwnerQueryParam(searchParams),
  );
  const [debouncedOwner, setDebouncedOwner] = useState(() =>
    parseOwnerQueryParam(searchParams),
  );
  const [areaCode, setAreaCode] = useState<AreaCode | "">(() =>
    parseAreaQueryParam(searchParams),
  );
  const [status, setStatus] = useState<DemandStatus | "">("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(10);
  const [sortBy, setSortBy] = useState<DemandSortBy>("priority_score");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [selectedDemand, setSelectedDemand] = useState<DemandResponse | null>(
    null,
  );
  const [formDialogOpen, setFormDialogOpen] = useState(false);
  const [editingDemand, setEditingDemand] = useState<DemandResponse | null>(
    null,
  );
  const [deletingDemand, setDeletingDemand] = useState<DemandResponse | null>(
    null,
  );
  const [feedback, setFeedback] = useState<FeedbackToast | null>(null);
  const toastSeqRef = useRef(0);

  const trimmedSearch = searchInput.trim();
  const trimmedOwner = ownerInput.trim();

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

  useEffect(() => {
    if (trimmedSearch === debouncedSearch && trimmedOwner === debouncedOwner) {
      return;
    }

    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmedSearch);
      setDebouncedOwner(trimmedOwner);
      setPage(1);
    }, FILTER_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmedSearch, trimmedOwner, debouncedSearch, debouncedOwner]);

  const queryParams = useMemo<DemandListParams>(() => {
    const params: DemandListParams = {
      page,
      page_size: pageSize,
      sort_by: sortBy,
      sort_order: sortOrder,
    };

    if (areaCode !== "") {
      params.area_code = areaCode;
    }
    if (status !== "") {
      params.status = status;
    }
    if (debouncedOwner !== "") {
      params.owner = debouncedOwner;
    }
    if (debouncedSearch !== "") {
      params.search = debouncedSearch;
    }

    return params;
  }, [
    page,
    pageSize,
    sortBy,
    sortOrder,
    areaCode,
    status,
    debouncedOwner,
    debouncedSearch,
  ]);

  const demandsQuery = useDemandsList(queryParams);
  const data = demandsQuery.data;

  const hasActiveFilters =
    trimmedSearch !== "" ||
    trimmedOwner !== "" ||
    areaCode !== "" ||
    status !== "";

  const handleAreaCodeChange = (nextAreaCode: AreaCode | "") => {
    setAreaCode(nextAreaCode);
    setPage(1);
  };

  const handleStatusChange = (nextStatus: DemandStatus | "") => {
    setStatus(nextStatus);
    setPage(1);
  };

  const handlePageSizeChange = (nextPageSize: PageSizeOption) => {
    setPageSize(nextPageSize);
    setPage(1);
  };

  const handleSortChange = (column: DemandSortBy) => {
    if (column === sortBy) {
      setSortOrder((current) => (current === "desc" ? "asc" : "desc"));
    } else {
      setSortBy(column);
      setSortOrder(column === "project_name" ? "asc" : "desc");
    }
    setPage(1);
  };

  const handleClearFilters = () => {
    setSearchInput("");
    setDebouncedSearch("");
    setOwnerInput("");
    setDebouncedOwner("");
    setAreaCode("");
    setStatus("");
    setPage(1);
  };

  const handleRetry = () => {
    void demandsQuery.refetch();
  };

  const handleOpenCreate = () => {
    setEditingDemand(null);
    setFormDialogOpen(true);
  };

  const handleOpenEdit = (demand: DemandResponse) => {
    setEditingDemand(demand);
    setFormDialogOpen(true);
  };

  const handleOpenDelete = (demand: DemandResponse) => {
    setDeletingDemand(demand);
  };

  const showFeedback = (
    variant: FeedbackToast["variant"],
    message: string,
  ) => {
    toastSeqRef.current += 1;
    setFeedback({ id: toastSeqRef.current, variant, message });
  };

  const handleFormSuccess = (
    savedDemand: DemandResponse,
    mode: DemandFormMode,
  ) => {
    const formattedScore = formatPriorityScore(savedDemand.priority_score);
    showFeedback(
      "success",
      mode === "create"
        ? `Demanda criada com sucesso. Pontuação de prioridade calculada: ${formattedScore}.`
        : `Demanda atualizada com sucesso. Pontuação de prioridade recalculada: ${formattedScore}.`,
    );
  };

  const handleDeleteSuccess = (deletedDemand: DemandResponse) => {
    if (selectedDemand?.id === deletedDemand.id) {
      setSelectedDemand(null);
    }

    // Evita manter a listagem presa em página vazia ao remover o último item da página atual.
    const currentItemsCount = data?.items.length ?? 0;
    if (page > 1 && currentItemsCount <= 1) {
      setPage((currentPage) => Math.max(1, currentPage - 1));
    }

    showFeedback("success", "Demanda excluída com sucesso.");
  };

  const totalCount = data?.total ?? 0;
  const isUpdating = demandsQuery.isFetching && !demandsQuery.isPending;

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Demandas de TI
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Acompanhamento operacional do portfólio de demandas, priorização e
            prazos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user && !isAdmin ? (
            <Badge variant="secondary">Somente leitura</Badge>
          ) : null}

          {isAdmin ? (
            <Button type="button" onClick={handleOpenCreate}>
              <Plus className="size-4" aria-hidden="true" />
              Nova demanda
            </Button>
          ) : null}
        </div>
      </div>

      <DemandFiltersBar
        search={searchInput}
        owner={ownerInput}
        areaCode={areaCode}
        status={status}
        pageSize={pageSize}
        hasActiveFilters={hasActiveFilters}
        onSearchChange={setSearchInput}
        onOwnerChange={setOwnerInput}
        onAreaCodeChange={handleAreaCodeChange}
        onStatusChange={handleStatusChange}
        onPageSizeChange={handlePageSizeChange}
        onClearFilters={handleClearFilters}
      />

      {!demandsQuery.isError ? (
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-muted-foreground">
          <div>
            {demandsQuery.isPending ? (
              <Skeleton className="h-4 w-32 rounded" />
            ) : data ? (
              <p className="tabular-nums">
                <span className="font-semibold text-foreground">
                  {totalCount}
                </span>{" "}
                {hasActiveFilters
                  ? totalCount === 1
                    ? "demanda encontrada"
                    : "demandas encontradas"
                  : totalCount === 1
                    ? "demanda"
                    : "demandas"}
              </p>
            ) : null}
          </div>

          {isUpdating ? (
            <span
              role="status"
              aria-live="polite"
              className="inline-flex items-center gap-1.5 font-medium text-[#0F3D4C]"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              Atualizando resultados...
            </span>
          ) : null}
        </div>
      ) : null}

      <DemandsTable
        items={data?.items ?? []}
        total={totalCount}
        page={data?.page ?? page}
        pageSize={data?.page_size ?? pageSize}
        totalPages={data?.total_pages ?? 1}
        sortBy={sortBy}
        sortOrder={sortOrder}
        isPending={demandsQuery.isPending}
        isFetching={demandsQuery.isFetching}
        isError={demandsQuery.isError}
        error={demandsQuery.error ?? null}
        hasActiveFilters={hasActiveFilters}
        onSortChange={handleSortChange}
        onPageChange={setPage}
        onRetry={handleRetry}
        onClearFilters={handleClearFilters}
        onViewDetails={setSelectedDemand}
        canWrite={isAdmin}
        onEdit={isAdmin ? handleOpenEdit : undefined}
        onDelete={isAdmin ? handleOpenDelete : undefined}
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
        <>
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

          <DeleteDemandDialog
            demand={deletingDemand}
            open={deletingDemand !== null}
            onOpenChange={(open) => {
              if (!open) {
                setDeletingDemand(null);
              }
            }}
            onSuccess={handleDeleteSuccess}
          />
        </>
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
              onClick={() => setFeedback(null)}
              aria-label="Fechar aviso"
              className="absolute top-2.5 right-2.5 inline-flex size-7 items-center justify-center rounded-md opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </Alert>
        </div>
      ) : null}
    </section>
  );
}
