import { useState } from "react";
import { CheckCircle2, X } from "lucide-react";

import {
  formatInteger,
  formatPercent,
} from "@/components/insights/chart-theme";
import { InsightInfoPopover } from "@/components/insights/InsightInfoPopover";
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
import { Button } from "@/components/ui/button";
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
import {
  ANOMALY_FLAG_LABELS,
  type AnomalyFlagKey,
  type AnomalyInsightItem,
} from "@/schemas/insight";

export interface AnomaliesGovernanceSectionProps {
  items: readonly AnomalyInsightItem[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  isFetching?: boolean;
  onRetry: () => void;
  onInspectDemand: (demandId: string) => void;
  onEditDemand?: (demandId: string) => void;
  loadingDemandId?: string | null;
}

const ANOMALIES_INFO_ITEMS = [
  "Audita 5 regras automáticas: concluída com progresso < 100%, concluída sem data final, planejamento com progresso > 0%, ativa sem data final e bloqueio detectado na observação.",
  "A taxa de conformidade representa o percentual de demandas sem nenhum alerta sobre o total de demandas do escopo atual.",
  "Clique em um dos 5 indicadores de regra para filtrar diretamente as demandas afetadas na tabela abaixo.",
] as const;

export function AnomaliesGovernanceSection({
  items,
  isLoading,
  isError,
  error,
  isFetching = false,
  onRetry,
  onInspectDemand,
  onEditDemand,
  loadingDemandId = null,
}: AnomaliesGovernanceSectionProps) {
  const [onlyAnomalies, setOnlyAnomalies] = useState(true);
  const [selectedFlag, setSelectedFlag] = useState<AnomalyFlagKey | null>(null);

  const hasItems = items !== undefined;
  const canEdit = onEditDemand !== undefined;
  const isActionBusy = loadingDemandId !== null;
  const summary = hasItems ? aggregateAnomalies(items) : null;

  const sortedItems = hasItems
    ? [...items].sort((a, b) => {
        if (a.anomaly_count !== b.anomaly_count) {
          return b.anomaly_count - a.anomaly_count;
        }
        return a.project_name.localeCompare(b.project_name, "pt-BR");
      })
    : [];

  const displayedItems = selectedFlag
    ? sortedItems.filter((item) => item[selectedFlag])
    : onlyAnomalies
      ? sortedItems.filter((item) => item.has_anomaly)
      : sortedItems;

  return (
    <Card
      id="section-anomalies"
      className={cn(
        "scroll-mt-6",
        isFetching && hasItems && "opacity-80 transition-opacity",
      )}
    >
      <CardHeader className="flex flex-col gap-3 pb-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <CardTitle>Qualidade Cadastral e Governança</CardTitle>
            <InsightInfoPopover
              title="Como funciona a auditoria de qualidade"
              items={ANOMALIES_INFO_ITEMS}
            />
          </div>
          <CardDescription>
            Inconsistências entre status, datas, progresso e bloqueios nas
            observações. Clique em um indicador para filtrar a tabela.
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
                  if (!event.target.checked && selectedFlag !== null) {
                    setSelectedFlag(null);
                  }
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
          <InsightSectionSkeleton label="Carregando auditoria de qualidade cadastral e anomalias" />
        ) : isError && !hasItems ? (
          <InsightSectionError
            error={
              error ??
              new Error("Não foi possível carregar a auditoria de anomalias.")
            }
            onRetry={onRetry}
            title="Falha ao carregar qualidade cadastral e anomalias"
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
                const isSelected = selectedFlag === flag.key;

                return (
                  <button
                    key={flag.key}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedFlag((current) =>
                        current === flag.key ? null : flag.key,
                      );
                    }}
                    className={cn(
                      "flex cursor-pointer flex-col justify-between gap-2 rounded-md border border-slate-200 bg-card px-3.5 py-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] focus-visible:ring-offset-1",
                      isSelected &&
                        "border-[#0F3D4C] bg-[#0F3D4C]/[0.03] ring-1 ring-[#0F3D4C] hover:border-[#0F3D4C] hover:bg-[#0F3D4C]/[0.05]",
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
                  </button>
                );
              })}
            </div>

            {selectedFlag !== null ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-[#0F3D4C]/[0.03] px-3.5 py-2 text-xs">
                <span className="text-foreground">
                  Regra selecionada:{" "}
                  <strong className="font-semibold">
                    {ANOMALY_FLAG_LABELS[selectedFlag]}
                  </strong>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSelectedFlag(null);
                  }}
                  className="h-7 gap-1 px-2 text-xs text-[#0F3D4C] hover:bg-[#0F3D4C]/10 hover:text-[#0F3D4C]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Limpar filtro de regra
                </Button>
              </div>
            ) : null}

            {displayedItems.length === 0 && selectedFlag !== null ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-slate-200 bg-muted/25 px-6 py-8 text-center">
                <p className="text-sm font-medium text-foreground">
                  Nenhuma demanda afetada pela regra &ldquo;
                  {ANOMALY_FLAG_LABELS[selectedFlag]}&rdquo; neste escopo.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelectedFlag(null);
                  }}
                >
                  Limpar filtro de regra
                </Button>
              </div>
            ) : displayedItems.length === 0 && onlyAnomalies ? (
              <div className="flex flex-col items-center justify-center gap-1.5 rounded-md border border-success-border bg-success-subtle/60 px-6 py-8 text-center">
                <CheckCircle2
                  className="h-5 w-5 text-success"
                  aria-hidden="true"
                />
                <p className="text-sm font-medium text-success">
                  Nenhuma anomalia encontrada neste escopo.
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {summary.totalDemands === 1
                    ? "A única demanda analisada está conforme."
                    : `Todas as ${formatInteger(summary.totalDemands)} demandas analisadas estão conformes.`}{" "}
                  Desmarque &ldquo;Somente com anomalias&rdquo; para auditar as
                  linhas limpas.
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
                      {canEdit ? (
                        <TableHead className="text-right">Ação</TableHead>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {displayedItems.map((item) => (
                      <TableRow key={item.demand_id}>
                        <TableCell>
                          <button
                            type="button"
                            disabled={isActionBusy}
                            onClick={() => {
                              onInspectDemand(item.demand_id);
                            }}
                            className="cursor-pointer rounded-xs text-left font-medium text-foreground underline-offset-2 transition-colors hover:text-[#0F3D4C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] disabled:cursor-wait disabled:opacity-60"
                          >
                            {item.project_name}
                          </button>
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
                        {onEditDemand ? (
                          <TableCell className="text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={isActionBusy}
                              onClick={() => {
                                onEditDemand(item.demand_id);
                              }}
                              className="cursor-pointer rounded-xs text-xs font-medium text-[#0F3D4C] underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] disabled:cursor-wait disabled:opacity-60"
                            >
                              Corrigir
                            </button>
                          </TableCell>
                        ) : null}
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
