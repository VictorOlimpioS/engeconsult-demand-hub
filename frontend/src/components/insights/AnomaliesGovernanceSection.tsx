import { useState } from "react";
import { CheckCircle2 } from "lucide-react";

import {
  formatInteger,
  formatPercent,
} from "@/components/insights/chart-theme";
import {
  InsightSectionEmpty,
  InsightSectionError,
  InsightSectionSkeleton,
} from "@/components/insights/InsightSectionState";
import {
  STATUS_BADGE_VARIANT,
  formatProgressPct,
} from "@/components/demands/demand-presentation";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { aggregateAnomalies } from "@/lib/insights-aggregations";
import { cn } from "@/lib/utils";
import { STATUS_LABELS } from "@/schemas/demand";
import type { AnomalyInsightItem } from "@/schemas/insight";

export interface AnomaliesGovernanceSectionProps {
  items: readonly AnomalyInsightItem[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isFetching?: boolean;
  onRetry: () => void;
}

export function AnomaliesGovernanceSection({
  items,
  isLoading,
  isError,
  error,
  isFetching = false,
  onRetry,
}: AnomaliesGovernanceSectionProps) {
  const [onlyAnomalies, setOnlyAnomalies] = useState(true);

  const hasItems = items !== undefined;
  const summary = hasItems ? aggregateAnomalies(items) : null;

  const sortedItems = hasItems
    ? [...items].sort((a, b) => {
        if (a.anomaly_count !== b.anomaly_count) {
          return b.anomaly_count - a.anomaly_count;
        }
        return a.project_name.localeCompare(b.project_name, "pt-BR");
      })
    : [];

  const displayedItems = onlyAnomalies
    ? sortedItems.filter((item) => item.has_anomaly)
    : sortedItems;

  return (
    <Card className={cn(isFetching && hasItems && "opacity-80 transition-opacity")}>
      <CardHeader className="flex flex-col gap-3 pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <CardTitle>Qualidade de Dados e Anomalias de Governança</CardTitle>
          <CardDescription>
            Auditoria automática das 5 regras de integridade cadastral e
            detecção de bloqueios operacionais nas observações.
          </CardDescription>
        </div>

        {summary && summary.totalDemands > 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatInteger(displayedItems.length)} de{" "}
              {formatInteger(summary.totalDemands)}{" "}
              {summary.totalDemands === 1 ? "demanda" : "demandas"}
            </span>
            <label
              htmlFor="anomalies-only-toggle"
              className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-1.5 text-xs font-medium text-foreground select-none hover:bg-muted/70"
            >
              <input
                id="anomalies-only-toggle"
                type="checkbox"
                checked={onlyAnomalies}
                onChange={(event) => {
                  setOnlyAnomalies(event.target.checked);
                }}
                className="h-3.5 w-3.5 cursor-pointer rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              Somente com anomalias
            </label>
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {isLoading && !hasItems ? (
          <InsightSectionSkeleton label="Carregando auditoria de qualidade de dados e anomalias" />
        ) : isError && !hasItems ? (
          <InsightSectionError
            error={
              error ??
              new Error("Não foi possível carregar a auditoria de anomalias.")
            }
            onRetry={onRetry}
            title="Falha ao carregar qualidade de dados e anomalias"
          />
        ) : !summary || summary.totalDemands === 0 ? (
          <InsightSectionEmpty />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {summary.flags.map((flag) => {
                const pct =
                  summary.totalDemands === 0
                    ? 0
                    : (flag.count / summary.totalDemands) * 100;
                const hasFindings = flag.count > 0;

                return (
                  <div
                    key={flag.key}
                    className={cn(
                      "flex flex-col justify-between gap-2 rounded-md border px-3.5 py-3",
                      hasFindings
                        ? "border-warning-border bg-warning-subtle/40"
                        : "border-border bg-muted/25",
                    )}
                  >
                    <p className="text-xs font-medium leading-snug text-foreground">
                      {flag.label}
                    </p>
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <span
                        className={cn(
                          "text-lg font-semibold",
                          hasFindings
                            ? "text-warning"
                            : "text-muted-foreground",
                        )}
                      >
                        {formatInteger(flag.count)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatPercent(pct, 1)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {displayedItems.length === 0 && onlyAnomalies ? (
              <div className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-success-border bg-success-subtle/60 px-6 py-8 text-center">
                <CheckCircle2
                  className="h-5 w-5 text-success"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-success">
                  Nenhuma anomalia encontrada neste escopo.
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  Todas as {formatInteger(summary.totalDemands)}{" "}
                  {summary.totalDemands === 1
                    ? "demanda analisada está conforme"
                    : "demandas analisadas estão conformes"}
                  . Desmarque &ldquo;Somente com anomalias&rdquo; para auditar
                  as linhas limpas.
                </p>
              </div>
            ) : (
              <div className="rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Projeto</TableHead>
                      <TableHead>Área</TableHead>
                      <TableHead>Responsável</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Progresso</TableHead>
                      <TableHead className="text-right">Alertas</TableHead>
                      <TableHead>Resumo das Anomalias</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedItems.map((item) => (
                      <TableRow key={item.demand_id}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {item.project_name}
                          </div>
                          {item.external_item_code !== null ? (
                            <div className="text-xs text-muted-foreground tabular-nums">
                              #{item.external_item_code}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {item.area_name}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">
                          {item.owner_name}
                        </TableCell>
                        <TableCell>
                          <Badge variant={STATUS_BADGE_VARIANT[item.status]}>
                            {STATUS_LABELS[item.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap text-muted-foreground tabular-nums">
                          {formatProgressPct(item.progress_pct)}
                        </TableCell>
                        <TableCell className="text-right">
                          {item.anomaly_count === 0 ? (
                            <Badge variant="success">Conforme</Badge>
                          ) : item.anomaly_count >= 2 ? (
                            <Badge variant="destructive" className="tabular-nums">
                              {formatInteger(item.anomaly_count)} alertas
                            </Badge>
                          ) : (
                            <Badge variant="warning" className="tabular-nums">
                              1 alerta
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="min-w-64 text-xs leading-relaxed">
                          {item.anomaly_summary ? (
                            <span className="text-foreground">
                              {item.anomaly_summary}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              Sem inconsistências detectadas
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
