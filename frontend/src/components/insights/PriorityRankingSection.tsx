import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  CHART_COLORS,
  formatDays,
  formatDecimal,
  formatInteger,
  getPriorityBandBadgeVariant,
} from "@/components/insights/chart-theme";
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
import {
  aggregatePriorityByBand,
  getTopActivePriorityDemands,
} from "@/lib/insights-aggregations";
import { cn } from "@/lib/utils";
import type { PriorityBand, PriorityInsightItem } from "@/schemas/insight";

export interface PriorityRankingSectionProps {
  items: readonly PriorityInsightItem[] | undefined;
  isLoading: boolean;
  isFetching?: boolean;
  error: Error | null;
  onRetry: () => void;
}

interface PriorityChartDatum {
  readonly band: PriorityBand;
  readonly shortLabel: string;
  readonly active: number;
  readonly total: number;
}

interface PriorityTooltipPayloadEntry {
  readonly payload?: PriorityChartDatum;
}

interface PriorityTooltipProps {
  readonly active?: boolean;
  readonly payload?: readonly PriorityTooltipPayloadEntry[];
}

const BAND_SHORT_LABELS: Record<PriorityBand, string> = {
  "P1 - Crítica": "P1",
  "P2 - Alta": "P2",
  "P3 - Média": "P3",
  "P4 - Baixa": "P4",
};

function PriorityBandTooltip({ active, payload }: PriorityTooltipProps) {
  const datum = payload?.[0]?.payload;
  if (!active || !datum) {
    return null;
  }

  return (
    <div className="rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1.5 font-semibold text-foreground">{datum.band}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span
              className="inline-block h-2 w-2 rounded-xs"
              style={{ backgroundColor: CHART_COLORS.petrolPrimary }}
            />
            Ativas
          </span>
          <span className="font-medium text-foreground">
            {formatInteger(datum.active)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span
              className="inline-block h-2 w-2 rounded-xs"
              style={{ backgroundColor: CHART_COLORS.slateMid }}
            />
            Total
          </span>
          <span className="font-medium text-foreground">
            {formatInteger(datum.total)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PriorityRankingSection({
  items,
  isLoading,
  isFetching = false,
  error,
  onRetry,
}: PriorityRankingSectionProps) {
  const hasItems = items !== undefined;
  const chartData: PriorityChartDatum[] = hasItems
    ? aggregatePriorityByBand(items).map((bucket) => ({
        band: bucket.band,
        shortLabel: BAND_SHORT_LABELS[bucket.band],
        active: bucket.active,
        total: bucket.total,
      }))
    : [];
  const topActiveDemands = hasItems ? getTopActivePriorityDemands(items, 5) : [];

  return (
    <Card className={cn(isFetching && hasItems && "opacity-80 transition-opacity")}>
      <CardHeader className="pb-4">
        <CardTitle>Prioridade e Ranking do Portfólio</CardTitle>
        <CardDescription>
          Distribuição por faixa de prioridade (ativas vs. total no escopo) e as
          5 demandas prioritárias da fila ativa.
        </CardDescription>
      </CardHeader>

      <CardContent>
        {isLoading && !hasItems ? (
          <InsightSectionSkeleton label="Carregando prioridade e ranking do portfólio" />
        ) : error && !hasItems ? (
          <InsightSectionError
            error={error}
            onRetry={onRetry}
            title="Falha ao carregar priorização do portfólio"
          />
        ) : !items || items.length === 0 ? (
          <InsightSectionEmpty />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="flex flex-col gap-3 xl:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Distribuição por Faixa
                </h4>
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: CHART_COLORS.petrolPrimary }}
                    />
                    Ativas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: CHART_COLORS.slateMid }}
                    />
                    Total
                  </span>
                </div>
              </div>

              <div className="w-full min-w-0">
                <ResponsiveContainer width="100%" height={260} minWidth={0}>
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                    barGap={6}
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
                      tick={{ fill: CHART_COLORS.axisTick, fontSize: 12 }}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: CHART_COLORS.axisTick, fontSize: 12 }}
                    />
                    <Tooltip
                      cursor={{ fill: CHART_COLORS.cursorFill }}
                      content={<PriorityBandTooltip />}
                    />
                    <Bar
                      dataKey="active"
                      name="Ativas"
                      fill={CHART_COLORS.petrolPrimary}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="total"
                      name="Total"
                      fill={CHART_COLORS.slateMid}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Top 5 da Fila Ativa
                </h4>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Ordenado por ranking ativo
                </span>
              </div>

              {topActiveDemands.length === 0 ? (
                <InsightSectionEmpty message="Nenhuma demanda ativa para ranquear no filtro selecionado." />
              ) : (
                <div className="rounded-md border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-14">Rank</TableHead>
                        <TableHead>Projeto</TableHead>
                        <TableHead>Responsável</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                        <TableHead className="text-right">Prazo</TableHead>
                        <TableHead className="text-right">Faixa</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {topActiveDemands.map((demand, index) => (
                        <TableRow key={demand.demand_id}>
                          <TableCell className="font-semibold text-foreground tabular-nums">
                            #{demand.active_priority_rank ?? index + 1}
                          </TableCell>
                          <TableCell>
                            <div className="font-medium text-foreground">
                              {demand.project_name}
                            </div>
                            <div className="text-xs text-muted-foreground tabular-nums">
                              {demand.area_name}
                              {demand.external_item_code !== null
                                ? ` · #${demand.external_item_code}`
                                : ""}
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-muted-foreground">
                            {demand.owner_name}
                          </TableCell>
                          <TableCell className="text-right font-semibold text-foreground tabular-nums">
                            {formatDecimal(demand.priority_score, 2)}
                          </TableCell>
                          <TableCell className="text-right whitespace-nowrap text-muted-foreground tabular-nums">
                            {formatDays(demand.estimated_days)}
                          </TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant={getPriorityBandBadgeVariant(
                                demand.priority_band,
                              )}
                            >
                              {demand.priority_band}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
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
