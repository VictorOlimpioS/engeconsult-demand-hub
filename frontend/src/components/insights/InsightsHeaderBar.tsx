import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { AREA_OPTIONS, type AreaCode } from "@/schemas/demand";

export interface InsightsHeaderBarProps {
  selectedArea: AreaCode | "";
  onAreaChange: (area: AreaCode | "") => void;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export function InsightsHeaderBar({
  selectedArea,
  onAreaChange,
  onRefresh,
  isRefreshing,
}: InsightsHeaderBarProps) {
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Insights e Governança
        </h1>
        <p className="text-sm text-muted-foreground">
          Indicadores executivos em tempo real consolidados diretamente das 4
          VIEWs analíticas do schema{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
            analytics
          </code>
          .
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
