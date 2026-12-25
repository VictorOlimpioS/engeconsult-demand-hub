import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Inbox,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  AREA_LABELS,
  STATUS_LABELS,
  type DemandResponse,
  type DemandSortBy,
  type SortOrder,
} from "@/schemas/demand";
import {
  STATUS_BADGE_VARIANT,
  clampProgressPct,
  formatIsoDatePtBr,
  formatPriorityScore,
  formatProgressPct,
} from "./demand-presentation";

export interface DemandsTableProps {
  items: readonly DemandResponse[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sortBy: DemandSortBy;
  sortOrder: SortOrder;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: ApiError | null;
  hasActiveFilters: boolean;
  onSortChange: (column: DemandSortBy) => void;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onClearFilters: () => void;
  onViewDetails: (demand: DemandResponse) => void;
  canWrite?: boolean;
  onEdit?: (demand: DemandResponse) => void;
  onDelete?: (demand: DemandResponse) => void;
}

interface SortableColumnHeaderProps {
  label: string;
  column: DemandSortBy;
  activeSortBy: DemandSortBy;
  activeSortOrder: SortOrder;
  align?: "left" | "right";
  onSortChange: (column: DemandSortBy) => void;
}

function SortableColumnHeader({
  label,
  column,
  activeSortBy,
  activeSortOrder,
  align = "left",
  onSortChange,
}: SortableColumnHeaderProps) {
  const isActive = activeSortBy === column;
  const ariaSort = isActive
    ? activeSortOrder === "asc"
      ? "ascending"
      : "descending"
    : "none";

  return (
    <TableHead
      aria-sort={ariaSort}
      className={align === "right" ? "text-right" : undefined}
    >
      <button
        type="button"
        onClick={() => onSortChange(column)}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-sm text-xs font-semibold uppercase tracking-wide transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
          isActive ? "text-primary" : "text-muted-foreground",
          align === "right" && "ml-auto flex-row-reverse",
        )}
      >
        <span>{label}</span>
        {isActive ? (
          activeSortOrder === "asc" ? (
            <ArrowUp className="size-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ArrowDown className="size-3.5 shrink-0" aria-hidden="true" />
          )
        ) : (
          <ArrowUpDown
            className="size-3.5 shrink-0 opacity-50"
            aria-hidden="true"
          />
        )}
      </button>
    </TableHead>
  );
}

const SKELETON_ROW_INDICES = [0, 1, 2, 3, 4, 5, 6] as const;

export function DemandsTable({
  items,
  total,
  page,
  pageSize,
  totalPages,
  sortBy,
  sortOrder,
  isPending,
  isFetching,
  isError,
  error,
  hasActiveFilters,
  onSortChange,
  onPageChange,
  onRetry,
  onClearFilters,
  onViewDetails,
  canWrite = false,
  onEdit,
  onDelete,
}: DemandsTableProps) {
  const showEditAction = canWrite === true && onEdit !== undefined;
  const showDeleteAction = canWrite === true && onDelete !== undefined;
  const isUpdating = isFetching && !isPending;
  const safeTotalPages = Math.max(totalPages, 1);

  if (isError) {
    return (
      <Alert variant="destructive" className="shadow-xs">
        <AlertCircle aria-hidden="true" />
        <AlertTitle>Não foi possível carregar as demandas</AlertTitle>
        <AlertDescription className="mt-1 space-y-3">
          <p>
            {error?.message ??
              "Ocorreu um erro inesperado ao consultar a listagem de demandas."}
          </p>
          {error?.requestId ? (
            <p className="text-xs text-destructive/80">
              Identificador da requisição:{" "}
              <span className="font-mono">{error.requestId}</span>
            </p>
          ) : null}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRetry}
              className="border-destructive-border bg-card text-destructive hover:bg-destructive-subtle"
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem =
    total === 0 ? 0 : Math.min((page - 1) * pageSize + items.length, total);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      {isUpdating ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-end gap-2 border-b border-border bg-accent/50 px-4 py-1.5 text-xs font-medium text-accent-foreground"
        >
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          Atualizando resultados...
        </div>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <SortableColumnHeader
              label="Projeto"
              column="project_name"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              onSortChange={onSortChange}
            />
            <TableHead>Área</TableHead>
            <TableHead>Responsável</TableHead>
            <TableHead>Status</TableHead>
            <SortableColumnHeader
              label="Prioridade"
              column="priority_score"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              align="right"
              onSortChange={onSortChange}
            />
            <SortableColumnHeader
              label="Progresso"
              column="progress_pct"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              onSortChange={onSortChange}
            />
            <SortableColumnHeader
              label="Prazo"
              column="estimated_days"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              onSortChange={onSortChange}
            />
            <TableHead className="text-right">Ações</TableHead>
          </TableRow>
        </TableHeader>

        <TableBody
          className={cn(
            "transition-opacity duration-150",
            isUpdating && "opacity-65",
          )}
        >
          {isPending ? (
            SKELETON_ROW_INDICES.map((index) => (
              <TableRow key={index} className="hover:bg-transparent">
                <TableCell>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-24 rounded-md" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-4 w-28" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-24 rounded-md" />
                </TableCell>
                <TableCell className="text-right">
                  <Skeleton className="ml-auto h-4 w-12" />
                </TableCell>
                <TableCell>
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-10" />
                    <Skeleton className="h-1.5 w-20 rounded-full" />
                  </div>
                </TableCell>
                <TableCell>
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-12" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <Skeleton className="ml-auto h-8 w-24 rounded-md" />
                </TableCell>
              </TableRow>
            ))
          ) : items.length === 0 ? (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={8} className="py-12 text-center">
                <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                  <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Inbox className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">
                      {hasActiveFilters
                        ? "Nenhuma demanda encontrada para os filtros aplicados"
                        : "Nenhuma demanda cadastrada"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {hasActiveFilters
                        ? "Ajuste os termos de busca ou limpe os filtros ativos para visualizar o portfólio completo."
                        : "Assim que demandas forem ingeridas ou cadastradas, elas aparecerão nesta listagem."}
                    </p>
                  </div>
                  {hasActiveFilters ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={onClearFilters}
                    >
                      Limpar filtros
                    </Button>
                  ) : null}
                </div>
              </TableCell>
            </TableRow>
          ) : (
            items.map((demand) => {
              const clampedProgress = clampProgressPct(demand.progress_pct);

              return (
                <TableRow key={demand.id}>
                  <TableCell className="min-w-56 max-w-xs">
                    <div className="space-y-1">
                      <p className="font-medium leading-snug text-foreground">
                        {demand.project_name}
                      </p>
                      {demand.external_item_code !== null ||
                      demand.requires_exclusive_dedication ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {demand.external_item_code !== null ? (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              Item #{demand.external_item_code}
                            </span>
                          ) : null}
                          {demand.requires_exclusive_dedication ? (
                            <span className="inline-flex items-center rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              Exclusiva
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    <Badge variant="outline">
                      {AREA_LABELS[demand.area_code]}
                    </Badge>
                  </TableCell>

                  <TableCell className="min-w-36 whitespace-nowrap text-foreground">
                    {demand.owner_name}
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    <Badge variant={STATUS_BADGE_VARIANT[demand.status]}>
                      {STATUS_LABELS[demand.status]}
                    </Badge>
                  </TableCell>

                  <TableCell className="whitespace-nowrap text-right font-semibold text-foreground tabular-nums">
                    {formatPriorityScore(demand.priority_score)}
                  </TableCell>

                  <TableCell className="min-w-28 whitespace-nowrap">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-foreground tabular-nums">
                        {formatProgressPct(demand.progress_pct)}
                      </span>
                      <div
                        className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-primary transition-[width]"
                          style={{ width: `${clampedProgress}%` }}
                        />
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="whitespace-nowrap">
                    <div className="space-y-0.5 tabular-nums">
                      <span className="block text-sm font-medium text-foreground">
                        {demand.estimated_days} d
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {demand.end_date
                          ? formatIsoDatePtBr(demand.end_date)
                          : "Sem data final"}
                      </span>
                    </div>
                  </TableCell>

                  <TableCell className="whitespace-nowrap text-right">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onViewDetails(demand)}
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Ver detalhes
                      </Button>

                      {showEditAction ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onEdit(demand)}
                          aria-label={`Editar ${demand.project_name}`}
                        >
                          <Pencil className="size-3.5" aria-hidden="true" />
                          Editar
                        </Button>
                      ) : null}

                      {showDeleteAction ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => onDelete(demand)}
                          aria-label={`Excluir ${demand.project_name}`}
                          className="text-destructive hover:bg-destructive-subtle hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                          Excluir
                        </Button>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      {!isPending && total > 0 ? (
        <div className="flex flex-col gap-3 border-t border-border bg-muted/30 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground tabular-nums">
            Mostrando <span className="font-medium text-foreground">{startItem}</span>
            –<span className="font-medium text-foreground">{endItem}</span> de{" "}
            <span className="font-medium text-foreground">{total}</span>{" "}
            {total === 1 ? "demanda" : "demandas"}
          </p>

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="text-xs text-muted-foreground tabular-nums">
              Página <span className="font-medium text-foreground">{page}</span>{" "}
              de{" "}
              <span className="font-medium text-foreground">
                {safeTotalPages}
              </span>
            </span>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1 || isFetching}
              >
                <ChevronLeft className="size-3.5" aria-hidden="true" />
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= safeTotalPages || isFetching}
              >
                Próxima
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
