import type { BadgeProps } from "@/components/ui/badge";
import type {
  DemandEffort,
  DemandImpact,
  DemandStatus,
  DemandUrgency,
} from "@/schemas/demand";

const PRIORITY_NUMBER_FORMAT = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PROGRESS_NUMBER_FORMAT = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const AUDIT_DATETIME_FORMAT = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

export const STATUS_BADGE_VARIANT: Record<DemandStatus, BadgeVariant> = {
  PLANNING: "secondary",
  IN_PROGRESS: "info",
  PAUSED: "warning",
  COMPLETED: "success",
  CANCELLED: "destructive",
};

export const IMPACT_BADGE_VARIANT: Record<DemandImpact, BadgeVariant> = {
  LOW: "secondary",
  MEDIUM: "info",
  HIGH: "warning",
  CRITICAL: "destructive",
};

export const URGENCY_BADGE_VARIANT: Record<DemandUrgency, BadgeVariant> = {
  LOW: "secondary",
  MEDIUM: "info",
  HIGH: "warning",
  CRITICAL: "destructive",
};

export const EFFORT_BADGE_VARIANT: Record<DemandEffort, BadgeVariant> = {
  LOW: "secondary",
  MEDIUM: "info",
  HIGH: "warning",
  VERY_HIGH: "destructive",
};

export function formatPriorityScore(score: number): string {
  return PRIORITY_NUMBER_FORMAT.format(score);
}

export function formatProgressPct(progressPct: number): string {
  return `${PROGRESS_NUMBER_FORMAT.format(progressPct)}%`;
}

export function clampProgressPct(progressPct: number): number {
  return Math.min(100, Math.max(0, progressPct));
}

// Formata YYYY-MM-DD diretamente para evitar deslocamento de fuso horario no Date UTC.
export function formatIsoDatePtBr(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) {
    return isoDate;
  }

  const [year, month, day] = parts;
  return `${day}/${month}/${year}`;
}

export function formatAuditDateTimePtBr(isoDateTime: string): string {
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) {
    return isoDateTime;
  }

  return AUDIT_DATETIME_FORMAT.format(parsed);
}

export function formatEstimatedDaysFull(days: number): string {
  return days === 1 ? "1 dia" : `${days} dias`;
}
