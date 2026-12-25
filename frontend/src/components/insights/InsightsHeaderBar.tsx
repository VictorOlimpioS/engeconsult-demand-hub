import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Download, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { AREA_OPTIONS, type AreaCode } from "@/schemas/demand";

export interface InsightsHeaderBarProps {
  selectedArea: AreaCode | "";
  onAreaChange: (area: AreaCode | "") => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  onExportExecutiveCsv: () => void;
  onExportAnomaliesCsv: () => void;
  canExportExecutive: boolean;
  canExportAnomalies: boolean;
}

export function InsightsHeaderBar({
  selectedArea,
  onAreaChange,
  onRefresh,
  isRefreshing,
  onExportExecutiveCsv,
  onExportAnomaliesCsv,
  canExportExecutive,
  canExportAnomalies,
}: InsightsHeaderBarProps) {
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const exportTriggerRef = useRef<HTMLButtonElement | null>(null);
  const exportMenuId = useId();

  const isExportDisabled =
    isRefreshing || (!canExportExecutive && !canExportAnomalies);
  const isMenuVisible = exportMenuOpen && !isExportDisabled;

  useEffect(() => {
    if (!isMenuVisible) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        exportMenuRef.current &&
        target instanceof Node &&
        !exportMenuRef.current.contains(target)
      ) {
        setExportMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExportMenuOpen(false);
        exportTriggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMenuVisible]);

  return (
    <header className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Insights e Governança
        </h1>
        <p className="text-sm text-muted-foreground">
          Indicadores consolidados em tempo real sobre priorização, carga da
          equipe, prazos e qualidade cadastral.
        </p>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="w-full sm:w-56">
          <label htmlFor="insights-area-filter" className="sr-only">
            Filtrar por área
          </label>
          <Select
            id="insights-area-filter"
            aria-label="Filtrar indicadores por área"
            value={selectedArea}
            onChange={(event) => {
              onAreaChange(event.target.value as AreaCode | "");
            }}
          >
            <option value="">Todas as áreas</option>
            {AREA_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <div ref={exportMenuRef} className="relative w-full sm:w-auto">
          <Button
            ref={exportTriggerRef}
            type="button"
            variant="outline"
            disabled={isExportDisabled}
            aria-expanded={isMenuVisible}
            aria-controls={exportMenuId}
            aria-haspopup="menu"
            onClick={() => {
              setExportMenuOpen((current) => !current);
            }}
            className="w-full justify-between sm:w-auto sm:justify-center"
          >
            <span className="inline-flex items-center gap-2">
              <Download className="h-4 w-4" aria-hidden="true" />
              Exportar CSV
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 text-muted-foreground transition-transform",
                isMenuVisible && "rotate-180",
              )}
              aria-hidden="true"
            />
          </Button>

          {isMenuVisible ? (
            <div
              id={exportMenuId}
              role="menu"
              aria-label="Opções de exportação CSV"
              className="absolute top-full right-0 z-30 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-slate-200 bg-popover p-1.5 text-popover-foreground shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                disabled={!canExportExecutive}
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportExecutiveCsv();
                }}
                className="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-sm px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-xs font-semibold text-foreground">
                  Relatório Executivo (Prioridade e Prazos)
                </span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  Ranking, score, prazo estimado, atrasos e estouros da área
                  atual.
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                disabled={!canExportAnomalies}
                onClick={() => {
                  setExportMenuOpen(false);
                  onExportAnomaliesCsv();
                }}
                className="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-sm px-3 py-2 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="text-xs font-semibold text-foreground">
                  Auditoria de Anomalias
                </span>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  Registros de qualidade cadastral, alertas e flags ativas.
                </span>
              </button>
            </div>
          ) : null}
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="w-full sm:w-auto"
        >
          <RefreshCw
            className={cn("h-4 w-4", isRefreshing && "animate-spin")}
            aria-hidden="true"
          />
          Atualizar
        </Button>
      </div>
    </header>
  );
}
