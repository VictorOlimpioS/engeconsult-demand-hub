import { useEffect, useMemo, useState } from "react";

import { DemandDetailDialog } from "@/components/demands/DemandDetailDialog";
import {
  DemandFiltersBar,
  type PageSizeOption,
} from "@/components/demands/DemandFiltersBar";
import { DemandsTable } from "@/components/demands/DemandsTable";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/auth-context";
import { useDemandsList } from "@/hooks/use-demands";
import type {
  AreaCode,
  DemandListParams,
  DemandResponse,
  DemandSortBy,
  DemandStatus,
  SortOrder,
} from "@/schemas/demand";

const FILTER_DEBOUNCE_MS = 350;

export function DemandsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [ownerInput, setOwnerInput] = useState("");
  const [debouncedOwner, setDebouncedOwner] = useState("");
  const [areaCode, setAreaCode] = useState<AreaCode | "">("");
  const [status, setStatus] = useState<DemandStatus | "">("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(10);
  const [sortBy, setSortBy] = useState<DemandSortBy>("priority_score");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [selectedDemand, setSelectedDemand] = useState<DemandResponse | null>(
    null,
  );

  const trimmedSearch = searchInput.trim();
  const trimmedOwner = ownerInput.trim();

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

  const totalCount = data?.total ?? 0;

  return (
    <section className="space-y-5">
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
          {demandsQuery.isPending ? (
            <Skeleton className="h-6 w-28 rounded-md" />
          ) : !demandsQuery.isError && data ? (
            <Badge variant="outline" className="tabular-nums">
              {totalCount} {totalCount === 1 ? "demanda" : "demandas"}
            </Badge>
          ) : null}

          {user ? (
            <Badge variant={isAdmin ? "default" : "secondary"}>
              {isAdmin ? "Administrador" : "Somente leitura"}
            </Badge>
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
    </section>
  );
}
