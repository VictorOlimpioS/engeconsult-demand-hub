import type { BadgeProps } from "@/components/ui/badge";
import type { PriorityBand, ScheduleRiskStatus } from "@/schemas/insight";

export const CHART_COLORS = {
  petrolDark: "#0B2B36",
  petrolPrimary: "#0F3D4C",
  petrolMid: "#1E5B6E",
  petrolLight: "#3B8296",
  slateDark: "#64748B",
  slateMid: "#94A3B8",
  slateLight: "#CBD5E1",
  semanticDanger: "#B91C1C",
  semanticWarning: "#B45309",
  semanticSuccess: "#15803D",
  gridStroke: "#E2E8F0",
  axisTick: "#475569",
  cursorFill: "#EDF1F5",
} as const;

export const SCHEDULE_RISK_COLORS: Record<ScheduleRiskStatus, string> = {
  ATRASADA: CHART_COLORS.semanticDanger,
  VENCE_EM_7_DIAS: CHART_COLORS.semanticWarning,
  SEM_DATA_FINAL: CHART_COLORS.semanticWarning,
  NO_PRAZO: CHART_COLORS.semanticSuccess,
  CONCLUIDA: CHART_COLORS.semanticSuccess,
  CANCELADA: CHART_COLORS.slateMid,
};

export function getPriorityBandBadgeVariant(
  band: PriorityBand,
): BadgeProps["variant"] {
  switch (band) {
    case "P1 - Crítica":
      return "destructive";
    case "P2 - Alta":
      return "warning";
    case "P3 - Média":
      return "info";
    case "P4 - Baixa":
      return "secondary";
  }
}

export function getScheduleRiskBadgeVariant(
  status: ScheduleRiskStatus,
): BadgeProps["variant"] {
  switch (status) {
    case "ATRASADA":
      return "destructive";
    case "VENCE_EM_7_DIAS":
    case "SEM_DATA_FINAL":
      return "warning";
    case "NO_PRAZO":
    case "CONCLUIDA":
      return "success";
    case "CANCELADA":
      return "secondary";
  }
}

const integerFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 0,
});

const decimalOneFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const decimalTwoFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatInteger(value: number): string {
  return integerFormatter.format(value);
}

export function formatDecimal(value: number, fractionDigits: 1 | 2 = 1): string {
  return fractionDigits === 2
    ? decimalTwoFormatter.format(value)
    : decimalOneFormatter.format(value);
}

export function formatPercent(value: number, fractionDigits: 1 | 2 = 1): string {
  return `${formatDecimal(value, fractionDigits)}%`;
}

export function formatDays(value: number): string {
  return `${formatInteger(value)} d`;
}

export function formatSignedDays(value: number): string {
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${formatInteger(value)} d`;
}
