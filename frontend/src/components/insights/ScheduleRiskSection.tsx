import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CHART_COLORS,
  SCHEDULE_RISK_COLORS,
  formatDays,
  formatInteger,
  formatPercent,
  formatSignedDays,
  getScheduleRiskBadgeVariant,
} from "@/components/insights/chart-theme";
import { InsightInfoPopover } from "@/components/insights/InsightInfoPopover";
import {
  InsightSectionEmpty,
  InsightSectionError,
  InsightSectionSkeleton,
} from "@/components/insights/InsightSectionState";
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
import { aggregateScheduleRisk } from "@/lib/insights-aggregations";
import { cn } from "@/lib/utils";
import {
  SCHEDULE_RISK_LABELS,
  type ScheduleRiskInsightItem,
  type ScheduleRiskStatus,
} from "@/schemas/insight";

export interface ScheduleRiskSectionProps {
  items: readonly ScheduleRiskInsightItem[] | undefined;
  isLoading: boolean;
  isFetching?: boolean;
  error: Error | null;
  onRetry: () => void;
  onInspectDemand: (demandId: string) => void;
  onEditDemand?: (demandId: string) => void;
  loadingDemandId?: string | null;
}

interface ScheduleChartDatum {
  readonly status: ScheduleRiskStatus;
  readonly label: string;
  readonly shortLabel: string;
  readonly count: number;
  readonly sharePct: number;
}

interface ScheduleTooltipPayloadEntry {
  readonly payload?: ScheduleChartDatum;
}

interface ScheduleTooltipProps {
  readonly active?: boolean;
  readonly payload?: readonly ScheduleTooltipPayloadEntry[];
}

const SCHEDULE_SHORT_LABELS: Record<ScheduleRiskStatus, string> = {
  ATRASADA: "Atrasada",
  VENCE_EM_7_DIAS: "7 dias",
  SEM_DATA_FINAL: "Sem data",
  NO_PRAZO: "No prazo",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};

const SCHEDULE_INFO_ITEMS = [
  "As demandas são classificadas em 6 estados de prazo: Atrasada, Vence em 7 dias, Sem data final, No prazo, Concluída e Cancelada.",
  "Estouro de estimativa equivale à duração em dias corridos (data final menos data de início) menos o prazo estimado cadastrado.",
  "A tabela exibe até 6 demandas com atraso ativo ou estouro positivo de estimativa, priorizando os maiores desvios.",
] as const;

function ScheduleRiskTooltip({ active, payload }: ScheduleTooltipProps) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) {
    return null;
  }

  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1.5 font-semibold text-foreground">{datum.label}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Demandas</span>
          <span className="font-medium text-foreground">
            {formatInteger(datum.count)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Participação</span>
          <span className="font-medium text-foreground">
            {formatPercent(datum.sharePct, 1)}
          </span>
        </div>
      </div>
    </div>
  );
}

function getTopAttentionDemands(
  items: readonly ScheduleRiskInsightItem[],
  limit = 6,
): ScheduleRiskInsightItem[] {
  return items
    .filter(
      (item) =>
        item.days_overdue > 0 ||
        (item.schedule_overrun_days !== null && item.schedule_overrun_days > 0),
    )
    .sort((a, b) => {
      if (a.days_overdue !== b.days_overdue) {
        return b.days_overdue - a.days_overdue;
      }
      const overrunA = a.schedule_overrun_days ?? Number.MIN_SAFE_INTEGER;
      const overrunB = b.schedule_overrun_days ?? Number.MIN_SAFE_INTEGER;
      if (overrunA !== overrunB) {
        return overrunB - overrunA;
      }
      return a.project_name.localeCompare(b.project_name, "pt-BR");
    })
    .slice(0, limit);
}

export function ScheduleRiskSection({
  items,
  isLoading,
  isFetching = false,
  error,
  onRetry,
  onInspectDemand,
  onEditDemand,
  loadingDemandId = null,
}: ScheduleRiskSectionProps) {
  const hasItems = items !== undefined;
  const canEdit = onEditDemand !== undefined;
  const isActionBusy = loadingDemandId !== null;
  const summary = hasItems ? aggregateScheduleRisk(items) : null;
  const chartData: ScheduleChartDatum[] = summary
    ? summary.buckets.map((bucket) => ({
        status: bucket.status,
        label: bucket.label,
        shortLabel: SCHEDULE_SHORT_LABELS[bucket.status],
        count: bucket.count,
        sharePct:
          summary.totalDemands === 0
            ? 0
            : Number(((bucket.count / summary.totalDemands) * 100).toFixed(1)),
      }))
    : [];
  const attentionDemands = hasItems ? getTopAttentionDemands(items, 6) : [];

  return (
    <Card
      id="section-schedule"
      className={cn(
        "scroll-mt-6",
        isFetching && hasItems && "opacity-80 transition-opacity",
      )}
    >
      <CardHeader className="flex flex-col gap-2 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <CardTitle>Risco de Prazo e Estouro de Estimativa</CardTitle>
            <InsightInfoPopover
              title="Como é avaliado o risco de prazo"
              items={SCHEDULE_INFO_ITEMS}
            />
          </div>
          <CardDescription>
            O que venceu ou estourou o prazo: situação do cronograma e desvio
            entre dias corridos e prazo estimado.
          </CardDescription>
        </div>

        {summary && summary.overrunCount > 0 ? (
          <Badge variant="warning" className="w-fit shrink-0 tabular-nums">
            {formatInteger(summary.overrunCount)} com estouro de estimativa
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent>
        {isLoading && !hasItems ? (
          <InsightSectionSkeleton label="Carregando risco de prazo e estouro de estimativa" />
        ) : error && !hasItems ? (
          <InsightSectionError
            error={error}
            onRetry={onRetry}
            title="Falha ao carregar risco de prazo"
          />
        ) : !items || items.length === 0 ? (
          <InsightSectionEmpty />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="flex flex-col gap-3 xl:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Distribuição por Status de Prazo
                </h4>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatInteger(items.length)}{" "}
                  {items.length === 1 ? "demanda" : "demandas"}
                </span>
              </div>

              <div className="w-full min-w-0">
                <ResponsiveContainer width="100%" height={260} minWidth={0}>
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      strokeDasharray="3 3"
                      stroke={CHART_COLORS.gridStroke}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      tickLine={false}
                      axisLine={{ stroke: CHART_COLORS.gridStroke }}
                      tick={{ fill: CHART_COLORS.axisTick, fontSize: 11 }}
                      interval={0}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: CHART_COLORS.axisTick, fontSize: 12 }}
                    />
                    <Tooltip
                      cursor={{ fill: CHART_COLORS.cursorFill }}
                      content={<ScheduleRiskTooltip />}
                    />
                    <Bar
                      dataKey="count"
                      name="Demandas"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    >
                      {chartData.map((bucket) => (
                        <Cell
                          key={bucket.status}
                          fill={SCHEDULE_RISK_COLORS[bucket.status]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Maiores Atrasos e Estouros de Estimativa
                </h4>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Top 6 prioritárias
                </span>
              </div>

              {attentionDemands.length === 0 ? (
                <InsightSectionEmpty message="Nenhuma demanda com atraso ou estouro de estimativa no filtro selecionado." />
              ) : (
                <div className="rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Projeto</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Atraso</TableHead>
                        <TableHead className="text-right">Estouro</TableHead>
                        {canEdit ? (
                          <TableHead className="text-right">Ação</TableHead>
                        ) : null}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {attentionDemands.map((demand) => {
                        const hasOverrun =
                          demand.schedule_overrun_days !== null &&
                          demand.schedule_overrun_days > 0;

                        return (
                          <TableRow key={demand.demand_id}>
                            <TableCell>
                              <button
                                type="button"
                                disabled={isActionBusy}
                                onClick={() => {
                                  onInspectDemand(demand.demand_id);
                                }}
                                className="cursor-pointer rounded-xs text-left font-medium text-foreground underline-offset-2 transition-colors hover:text-[#0F3D4C] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] disabled:cursor-wait disabled:opacity-60"
                              >
                                {demand.project_name}
                              </button>
                              <div className="text-xs text-muted-foreground tabular-nums">
                                {demand.area_name} · {demand.owner_name}
                                {demand.external_item_code !== null
                                  ? ` · #${demand.external_item_code}`
                                  : ""}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={getScheduleRiskBadgeVariant(
                                  demand.schedule_risk_status,
                                )}
                              >
                                {
                                  SCHEDULE_RISK_LABELS[
                                    demand.schedule_risk_status
                                  ]
                                }
                              </Badge>
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap tabular-nums">
                              {demand.days_overdue > 0 ? (
                                <span className="font-semibold text-destructive">
                                  {formatDays(demand.days_overdue)}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right whitespace-nowrap tabular-nums">
                              {hasOverrun &&
                              demand.schedule_overrun_days !== null ? (
                                <div>
                                  <div className="font-semibold text-warning">
                                    {formatSignedDays(
                                      demand.schedule_overrun_days,
                                    )}
                                  </div>
                                  {demand.calendar_duration_days !== null ? (
                                    <div className="text-[11px] text-muted-foreground">
                                      {formatInteger(
                                        demand.calendar_duration_days,
                                      )}{" "}
                                      d cal. vs{" "}
                                      {formatInteger(demand.estimated_days)} d
                                      est.
                                    </div>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </TableCell>
                            {onEditDemand ? (
                              <TableCell className="text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={isActionBusy}
                                  onClick={() => {
                                    onEditDemand(demand.demand_id);
                                  }}
                                  className="cursor-pointer rounded-xs text-xs font-medium text-[#0F3D4C] underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C] disabled:cursor-wait disabled:opacity-60"
                                >
                                  Corrigir
                                </button>
                              </TableCell>
                            ) : null}
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
