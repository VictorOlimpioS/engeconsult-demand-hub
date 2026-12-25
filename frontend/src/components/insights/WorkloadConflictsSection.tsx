import { Link } from "react-router-dom";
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
  formatDays,
  formatInteger,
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
import {
  aggregateWorkloadByOwner,
  countOwnersWithExclusiveConflict,
  type AggregatedOwnerWorkload,
} from "@/lib/insights-aggregations";
import { cn } from "@/lib/utils";
import type { AreaCode } from "@/schemas/demand";
import type { WorkloadInsightItem } from "@/schemas/insight";

export interface WorkloadConflictsSectionProps {
  items: readonly WorkloadInsightItem[] | undefined;
  isLoading: boolean;
  isFetching?: boolean;
  error: Error | null;
  onRetry: () => void;
  selectedArea?: AreaCode | "";
}

interface WorkloadTooltipPayloadEntry {
  readonly payload?: AggregatedOwnerWorkload;
}

interface WorkloadTooltipProps {
  readonly active?: boolean;
  readonly payload?: readonly WorkloadTooltipPayloadEntry[];
}

const WORKLOAD_INFO_ITEMS = [
  "A carga em dias estimados é consolidada por responsável único, evitando dupla contagem quando a pessoa atua em mais de uma área.",
  "Conflito exclusivo é sinalizado quando o responsável acumula 2 ou mais demandas ativas com dedicação exclusiva simultânea.",
  "A verificação de exclusividade considera todas as áreas da empresa, mesmo quando há um filtro de área aplicado no painel.",
] as const;

function buildOwnerDemandsUrl(
  ownerName: string,
  selectedArea: AreaCode | "",
): string {
  const params = new URLSearchParams();
  params.set("owner", ownerName);
  if (selectedArea !== "") {
    params.set("area", selectedArea);
  }
  return `/demands?${params.toString()}`;
}

function WorkloadTooltip({ active, payload }: WorkloadTooltipProps) {
  const owner = payload?.[0]?.payload;
  if (!active || !owner) {
    return null;
  }

  return (
    <div className="max-w-xs rounded-md border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-md">
      <p className="mb-1.5 font-semibold text-foreground">{owner.owner_name}</p>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Dias estimados ativos</span>
          <span className="font-medium text-foreground">
            {formatDays(owner.active_estimated_days)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Demandas ativas</span>
          <span className="font-medium text-foreground">
            {formatInteger(owner.active_demands)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Críticas ativas</span>
          <span className="font-medium text-foreground">
            {formatInteger(owner.critical_active_demands)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-muted-foreground">Exclusivas totais</span>
          <span
            className={cn(
              "font-medium",
              owner.has_exclusive_conflict
                ? "text-destructive"
                : "text-foreground",
            )}
          >
            {formatInteger(owner.owner_total_active_exclusive_demands)}
            {owner.has_exclusive_conflict ? " (conflito)" : ""}
          </span>
        </div>
      </div>
      <p className="mt-2 border-t border-border pt-1.5 text-[11px] text-muted-foreground">
        Áreas: {owner.area_names.join(", ")}
      </p>
    </div>
  );
}

export function WorkloadConflictsSection({
  items,
  isLoading,
  isFetching = false,
  error,
  onRetry,
  selectedArea = "",
}: WorkloadConflictsSectionProps) {
  const hasItems = items !== undefined;
  const owners = hasItems ? aggregateWorkloadByOwner(items) : [];
  const chartOwners = owners.filter((owner) => owner.active_estimated_days > 0);
  const conflictCount = hasItems ? countOwnersWithExclusiveConflict(items) : 0;
  const chartHeight = Math.min(
    420,
    Math.max(220, chartOwners.length * 40 + 40),
  );

  return (
    <Card
      id="section-workload"
      className={cn(
        "scroll-mt-6",
        isFetching && hasItems && "opacity-80 transition-opacity",
      )}
    >
      <CardHeader className="flex flex-col gap-2 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <CardTitle>Carga da Equipe e Conflitos Exclusivos</CardTitle>
            <InsightInfoPopover
              title="Como é calculada a carga da equipe"
              items={WORKLOAD_INFO_ITEMS}
            />
          </div>
          <CardDescription>
            Quem está sobrecarregado: dias estimados em aberto e alertas de
            dedicação exclusiva simultânea.
          </CardDescription>
        </div>

        {hasItems && conflictCount > 0 ? (
          <Badge variant="destructive" className="w-fit shrink-0 tabular-nums">
            {formatInteger(conflictCount)}{" "}
            {conflictCount === 1
              ? "responsável em conflito"
              : "responsáveis em conflito"}
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent>
        {isLoading && !hasItems ? (
          <InsightSectionSkeleton label="Carregando carga da equipe e conflitos exclusivos" />
        ) : error && !hasItems ? (
          <InsightSectionError
            error={error}
            onRetry={onRetry}
            title="Falha ao carregar carga de responsáveis"
          />
        ) : owners.length === 0 ? (
          <InsightSectionEmpty />
        ) : (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="flex flex-col gap-3 xl:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Dias Estimados Ativos por Responsável
                </h4>
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: CHART_COLORS.petrolPrimary }}
                    />
                    Carga regular
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-xs"
                      style={{ backgroundColor: CHART_COLORS.semanticDanger }}
                    />
                    Conflito exclusivo
                  </span>
                </div>
              </div>

              {chartOwners.length === 0 ? (
                <InsightSectionEmpty message="Nenhum responsável com dias estimados em aberto no filtro selecionado." />
              ) : (
                <div className="w-full min-w-0">
                  <ResponsiveContainer
                    width="100%"
                    height={chartHeight}
                    minWidth={0}
                  >
                    <BarChart
                      data={chartOwners}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                    >
                      <CartesianGrid
                        horizontal={false}
                        strokeDasharray="3 3"
                        stroke={CHART_COLORS.gridStroke}
                      />
                      <XAxis
                        type="number"
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={{ stroke: CHART_COLORS.gridStroke }}
                        tick={{ fill: CHART_COLORS.axisTick, fontSize: 12 }}
                      />
                      <YAxis
                        type="category"
                        dataKey="owner_name"
                        width={136}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fill: CHART_COLORS.axisTick, fontSize: 12 }}
                      />
                      <Tooltip
                        cursor={{ fill: CHART_COLORS.cursorFill }}
                        content={<WorkloadTooltip />}
                      />
                      <Bar
                        dataKey="active_estimated_days"
                        name="Dias estimados ativos"
                        radius={[0, 4, 4, 0]}
                        maxBarSize={24}
                      >
                        {chartOwners.map((owner) => (
                          <Cell
                            key={owner.owner_id}
                            fill={
                              owner.has_exclusive_conflict
                                ? CHART_COLORS.semanticDanger
                                : CHART_COLORS.petrolPrimary
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 xl:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Carga e Conflitos por Responsável
                </h4>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatInteger(owners.length)}{" "}
                  {owners.length === 1 ? "responsável" : "responsáveis"}
                </span>
              </div>

              <div className="rounded-md border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Responsável</TableHead>
                      <TableHead className="text-right">Ativas</TableHead>
                      <TableHead className="text-right">Críticas</TableHead>
                      <TableHead className="text-right">Dias Est.</TableHead>
                      <TableHead className="text-right">Exclusividade</TableHead>
                      <TableHead className="text-right">Ação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {owners.map((owner) => (
                      <TableRow key={owner.owner_id}>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {owner.owner_name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {owner.area_names.join(", ")}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-medium text-foreground tabular-nums">
                          {formatInteger(owner.active_demands)}
                        </TableCell>
                        <TableCell className="text-right text-muted-foreground tabular-nums">
                          {formatInteger(owner.critical_active_demands)}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap text-muted-foreground tabular-nums">
                          {formatDays(owner.active_estimated_days)}
                        </TableCell>
                        <TableCell className="text-right">
                          {owner.has_exclusive_conflict ? (
                            <Badge variant="destructive" className="tabular-nums">
                              Conflito (
                              {formatInteger(
                                owner.owner_total_active_exclusive_demands,
                              )}{" "}
                              excl.)
                            </Badge>
                          ) : owner.owner_total_active_exclusive_demands > 0 ? (
                            <Badge variant="outline" className="tabular-nums">
                              {formatInteger(
                                owner.owner_total_active_exclusive_demands,
                              )}{" "}
                              exclusiva
                            </Badge>
                          ) : (
                            <Badge variant="secondary">Sem exclusivas</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <Link
                            to={buildOwnerDemandsUrl(
                              owner.owner_name,
                              selectedArea,
                            )}
                            className="rounded-xs text-xs font-medium text-[#0F3D4C] underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C]"
                          >
                            Ver demandas
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
