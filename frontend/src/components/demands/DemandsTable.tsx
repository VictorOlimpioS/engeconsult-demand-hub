import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Inbox,
  MoreHorizontal,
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
  className?: string;
  onSortChange: (column: DemandSortBy) => void;
}

function SortableColumnHeader({
  label,
  column,
  activeSortBy,
  activeSortOrder,
  align = "left",
  className,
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
      className={cn(
        "px-4",
        align === "right" && "text-right",
        className,
      )}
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
const ACTION_MENU_WIDTH = 208;
const ACTION_MENU_ESTIMATED_HEIGHT = 176;
const VIEWPORT_MARGIN = 8;

interface OpenActionMenu {
  demandId: string;
  triggerRect: DOMRect;
  triggerEl: HTMLButtonElement;
}

function computeActionMenuStyle(triggerRect: DOMRect): CSSProperties {
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(
      triggerRect.right - ACTION_MENU_WIDTH,
      window.innerWidth - ACTION_MENU_WIDTH - VIEWPORT_MARGIN,
    ),
  );
  const spaceBelow = window.innerHeight - triggerRect.bottom;
  const openUpward =
    spaceBelow < ACTION_MENU_ESTIMATED_HEIGHT && triggerRect.top > spaceBelow;

  if (openUpward) {
    return {
      left,
      bottom: window.innerHeight - triggerRect.top + 6,
    };
  }

  return {
    left,
    top: triggerRect.bottom + 6,
  };
}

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

  const [openMenu, setOpenMenu] = useState<OpenActionMenu | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeMenuDemand = openMenu
    ? (items.find((item) => item.id === openMenu.demandId) ?? null)
    : null;

  useEffect(() => {
    if (!openMenu || !activeMenuDemand) {
      return;
    }

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (
        menuRef.current?.contains(target) ||
        openMenu.triggerEl.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        openMenu.triggerEl.focus();
      }
    };

    const handleViewportChange = () => {
      setOpenMenu(null);
    };

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleViewportChange, {
      capture: true,
      passive: true,
    });
    window.addEventListener("resize", handleViewportChange);

    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, [openMenu, activeMenuDemand]);

  const handleToggleMenu = (
    demand: DemandResponse,
    triggerEl: HTMLButtonElement,
  ) => {
    if (openMenu?.demandId === demand.id) {
      setOpenMenu(null);
      return;
    }

    setOpenMenu({
      demandId: demand.id,
      triggerRect: triggerEl.getBoundingClientRect(),
      triggerEl,
    });
  };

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
            <TableHead className="px-4">Área</TableHead>
            <TableHead className="px-4">Responsável</TableHead>
            <TableHead className="px-4">Status</TableHead>
            <SortableColumnHeader
              label="Prioridade"
              column="priority_score"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              align="right"
              className="pr-6"
              onSortChange={onSortChange}
            />
            <SortableColumnHeader
              label="Progresso"
              column="progress_pct"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              className="pl-6"
              onSortChange={onSortChange}
            />
            <SortableColumnHeader
              label="Prazo"
              column="estimated_days"
              activeSortBy={sortBy}
              activeSortOrder={sortOrder}
              onSortChange={onSortChange}
            />
            <TableHead className="w-px px-4 text-right">Ações</TableHead>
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
                <TableCell className="px-4">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </TableCell>
                <TableCell className="px-4">
                  <Skeleton className="h-5 w-24 rounded-md" />
                </TableCell>
                <TableCell className="px-4">
                  <Skeleton className="h-4 w-28" />
                </TableCell>
                <TableCell className="px-4">
                  <Skeleton className="h-5 w-24 rounded-md" />
                </TableCell>
                <TableCell className="px-4 pr-6 text-right">
                  <Skeleton className="ml-auto h-4 w-12" />
                </TableCell>
                <TableCell className="px-4 pl-6">
                  <div className="space-y-1.5">
                    <Skeleton className="h-3.5 w-10" />
                    <Skeleton className="h-1.5 w-20 rounded-full" />
                  </div>
                </TableCell>
                <TableCell className="px-4">
                  <div className="space-y-1.5">
                    <Skeleton className="h-4 w-12" />
                    <Skeleton className="h-3 w-20" />
                  </div>
                </TableCell>
                <TableCell className="w-px px-4 text-right">
                  <Skeleton className="ml-auto h-8 w-8 rounded-md" />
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
              const isMenuOpen = activeMenuDemand?.id === demand.id;

              return (
                <TableRow key={demand.id}>
                  <TableCell className="min-w-60 px-4">
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onViewDetails(demand)}
                        className="cursor-pointer text-left font-medium leading-snug text-foreground underline-offset-4 transition-colors hover:text-[#0F3D4C] hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {demand.project_name}
                      </button>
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

                  <TableCell className="whitespace-nowrap px-4">
                    <Badge variant="outline">
                      {AREA_LABELS[demand.area_code]}
                    </Badge>
                  </TableCell>

                  <TableCell className="min-w-36 whitespace-nowrap px-4 text-foreground">
                    {demand.owner_name}
                  </TableCell>

                  <TableCell className="whitespace-nowrap px-4">
                    <Badge variant={STATUS_BADGE_VARIANT[demand.status]}>
                      {STATUS_LABELS[demand.status]}
                    </Badge>
                  </TableCell>

                  <TableCell className="whitespace-nowrap px-4 pr-6 text-right font-semibold text-foreground tabular-nums">
                    {formatPriorityScore(demand.priority_score)}
                  </TableCell>

                  <TableCell className="min-w-32 whitespace-nowrap px-4 pl-6">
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

                  <TableCell className="whitespace-nowrap px-4">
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

                  <TableCell className="w-px whitespace-nowrap px-4 text-right">
                    {canWrite ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label="Ações da demanda"
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        onClick={(event) =>
                          handleToggleMenu(demand, event.currentTarget)
                        }
                        className="size-8 px-0 text-muted-foreground hover:bg-accent hover:text-[#0F3D4C]"
                      >
                        <MoreHorizontal className="size-4" aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onViewDetails(demand)}
                      >
                        <Eye className="size-3.5" aria-hidden="true" />
                        Ver detalhes
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>

      {canWrite && openMenu && activeMenuDemand && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={`Ações para ${activeMenuDemand.project_name}`}
              style={computeActionMenuStyle(openMenu.triggerRect)}
              className="fixed z-50 w-52 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onViewDetails(activeMenuDemand);
                }}
                className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent hover:text-[#0F3D4C] focus-visible:bg-accent focus-visible:outline-none"
              >
                <Eye className="size-4 shrink-0 text-[#0F3D4C]" aria-hidden="true" />
                <span>Ver detalhes</span>
              </button>

              {showEditAction ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenu(null);
                    onEdit(activeMenuDemand);
                  }}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent hover:text-[#0F3D4C] focus-visible:bg-accent focus-visible:outline-none"
                >
                  <Pencil className="size-4 shrink-0 text-[#0F3D4C]" aria-hidden="true" />
                  <span>Editar</span>
                </button>
              ) : null}

              {showDeleteAction ? (
                <>
                  <div
                    role="separator"
                    className="my-1 border-t border-border"
                  />
                  {activeMenuDemand.status === "IN_PROGRESS" ? (
                    <button
                      type="button"
                      role="menuitem"
                      disabled
                      className="flex w-full cursor-not-allowed items-start gap-2 rounded-sm px-2.5 py-2 text-left text-sm text-muted-foreground opacity-65"
                    >
                      <Trash2
                        className="mt-0.5 size-4 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="leading-tight">
                        <span className="block font-medium">Excluir</span>
                        <span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">
                          Pause ou cancele antes
                        </span>
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenu(null);
                        onDelete(activeMenuDemand);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm text-destructive transition-colors hover:bg-destructive-subtle focus-visible:bg-destructive-subtle focus-visible:outline-none"
                    >
                      <Trash2 className="size-4 shrink-0" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  )}
                </>
              ) : null}
            </div>,
            document.body,
          )
        : null}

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
