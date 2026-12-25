import { STATUS_LABELS, type AreaCode } from "@/schemas/demand";
import {
  ANOMALY_FLAG_KEYS,
  ANOMALY_FLAG_LABELS,
  SCHEDULE_RISK_LABELS,
  type AnomalyInsightItem,
  type PriorityInsightItem,
  type ScheduleRiskInsightItem,
} from "@/schemas/insight";

const CSV_DELIMITER = ";";
const CSV_LINE_BREAK = "\r\n";
const CSV_FORMULA_PREFIX_CHARS = new Set(["=", "+", "-", "@", "\t", "\r"]);

export type CsvCellValue = string | number | boolean | null | undefined;

function getTodayIsoDate(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getAreaSlug(selectedArea: AreaCode | ""): string {
  if (selectedArea === "") {
    return "todas-areas";
  }
  return selectedArea.toLowerCase().replaceAll("_", "-");
}

function formatPtBrDecimal(value: number): string {
  return value.toFixed(2).replace(".", ",");
}

// Neutraliza injecao de formulas em planilhas (Excel/Calc) antes do escape RFC 4180.
export function sanitizeCsvText(value: string): string {
  if (value.length === 0) {
    return "";
  }

  const firstRawChar = value.charAt(0);
  const firstAfterSpaces = value.replace(/^[ \u00A0]+/, "").charAt(0);
  const firstNonWhitespace = value.trimStart().charAt(0);
  if (
    CSV_FORMULA_PREFIX_CHARS.has(firstRawChar) ||
    CSV_FORMULA_PREFIX_CHARS.has(firstAfterSpaces) ||
    CSV_FORMULA_PREFIX_CHARS.has(firstNonWhitespace)
  ) {
    return `'${value}`;
  }

  return value;
}

export function formatCsvCell(value: CsvCellValue): string {
  if (value === null || value === undefined) {
    return "";
  }

  let serialized: string;
  if (typeof value === "number") {
    serialized = Number.isFinite(value) ? String(value) : "";
  } else if (typeof value === "boolean") {
    serialized = value ? "Sim" : "Não";
  } else {
    serialized = sanitizeCsvText(value);
  }

  const requiresQuotes =
    serialized.includes(CSV_DELIMITER) ||
    serialized.includes('"') ||
    serialized.includes("\n") ||
    serialized.includes("\r");

  if (!requiresQuotes) {
    return serialized;
  }

  return `"${serialized.replaceAll('"', '""')}"`;
}

function serializeCsvRows(
  headers: readonly string[],
  rows: readonly (readonly CsvCellValue[])[],
): string {
  const lines = [
    headers.map((header) => formatCsvCell(header)).join(CSV_DELIMITER),
    ...rows.map((row) => row.map((cell) => formatCsvCell(cell)).join(CSV_DELIMITER)),
  ];
  return lines.join(CSV_LINE_BREAK);
}

function triggerCsvDownload(csvContent: string, filename: string): void {
  // BOM UTF-8 emitido apenas no Blob de download para compatibilidade com Excel PT-BR.
  const blob = new Blob(["\uFEFF", csvContent], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);

  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 0);
  }
}

export function buildExecutiveInsightsCsv(
  priorityItems: readonly PriorityInsightItem[],
  scheduleRiskItems: readonly ScheduleRiskInsightItem[],
): string {
  const scheduleByDemandId = new Map<string, ScheduleRiskInsightItem>();
  for (const scheduleItem of scheduleRiskItems) {
    scheduleByDemandId.set(scheduleItem.demand_id, scheduleItem);
  }

  const sortedItems = [...priorityItems].sort((a, b) => {
    if (a.is_active !== b.is_active) {
      return a.is_active ? -1 : 1;
    }
    const rankA = a.active_priority_rank ?? Number.MAX_SAFE_INTEGER;
    const rankB = b.active_priority_rank ?? Number.MAX_SAFE_INTEGER;
    if (rankA !== rankB) {
      return rankA - rankB;
    }
    if (a.priority_score !== b.priority_score) {
      return b.priority_score - a.priority_score;
    }
    return a.project_name.localeCompare(b.project_name, "pt-BR");
  });

  const headers = [
    "Ranking",
    "Item",
    "Projeto",
    "Área",
    "Responsável",
    "Status",
    "Faixa de Prioridade",
    "Score",
    "Prazo Estimado (dias)",
    "Status de Prazo",
    "Dias de Atraso",
    "Estouro (dias)",
  ] as const;

  const rows = sortedItems.map((item) => {
    const schedule = scheduleByDemandId.get(item.demand_id);

    return [
      item.active_priority_rank,
      item.external_item_code,
      item.project_name,
      item.area_name,
      item.owner_name,
      STATUS_LABELS[item.status],
      item.priority_band,
      formatPtBrDecimal(item.priority_score),
      item.estimated_days,
      schedule ? SCHEDULE_RISK_LABELS[schedule.schedule_risk_status] : "",
      schedule ? schedule.days_overdue : "",
      schedule ? schedule.schedule_overrun_days : "",
    ];
  });

  return serializeCsvRows(headers, rows);
}

export function exportExecutiveInsightsCsv(
  priorityItems: readonly PriorityInsightItem[],
  scheduleRiskItems: readonly ScheduleRiskInsightItem[],
  selectedArea: AreaCode | "",
): void {
  const csvContent = buildExecutiveInsightsCsv(priorityItems, scheduleRiskItems);
  const filename = `insights-executivo-${getAreaSlug(selectedArea)}-${getTodayIsoDate()}.csv`;
  triggerCsvDownload(csvContent, filename);
}

export function buildAnomaliesInsightsCsv(
  anomalyItems: readonly AnomalyInsightItem[],
): string {
  const sortedItems = [...anomalyItems].sort((a, b) => {
    if (a.anomaly_count !== b.anomaly_count) {
      return b.anomaly_count - a.anomaly_count;
    }
    return a.project_name.localeCompare(b.project_name, "pt-BR");
  });

  const headers = [
    "Projeto",
    "Item",
    "Área",
    "Responsável",
    "Status",
    "Progresso (%)",
    "Total de Alertas",
    "Flags Ativas",
    "Resumo das Anomalias",
  ] as const;

  const rows = sortedItems.map((item) => {
    const activeFlags = ANOMALY_FLAG_KEYS.filter((key) => item[key]).map(
      (key) => ANOMALY_FLAG_LABELS[key],
    );

    return [
      item.project_name,
      item.external_item_code,
      item.area_name,
      item.owner_name,
      STATUS_LABELS[item.status],
      formatPtBrDecimal(item.progress_pct),
      item.anomaly_count,
      activeFlags.length > 0 ? activeFlags.join(" | ") : "Nenhuma",
      item.anomaly_summary ?? "Sem inconsistências detectadas",
    ];
  });

  return serializeCsvRows(headers, rows);
}

export function exportAnomaliesInsightsCsv(
  anomalyItems: readonly AnomalyInsightItem[],
  selectedArea: AreaCode | "",
): void {
  const csvContent = buildAnomaliesInsightsCsv(anomalyItems);
  const filename = `insights-anomalias-${getAreaSlug(selectedArea)}-${getTodayIsoDate()}.csv`;
  triggerCsvDownload(csvContent, filename);
}
