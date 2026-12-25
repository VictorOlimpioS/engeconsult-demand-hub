import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildAnomaliesInsightsCsv,
  buildExecutiveInsightsCsv,
  exportAnomaliesInsightsCsv,
  exportExecutiveInsightsCsv,
  formatCsvCell,
  sanitizeCsvText,
} from "@/lib/insights-csv";
import type {
  AnomalyInsightItem,
  PriorityInsightItem,
  ScheduleRiskInsightItem,
} from "@/schemas/insight";

function buildPriorityItem(
  overrides: Partial<PriorityInsightItem> = {},
): PriorityInsightItem {
  return {
    demand_id: "44444444-4444-4444-8444-444444444444",
    external_item_code: 42,
    project_name: "Portal de Demandas",
    objective: "Centralizar solicitações",
    area_code: "TI",
    area_name: "TI",
    requester_name: "Maria Oliveira",
    owner_name: "Carlos Pereira",
    status: "IN_PROGRESS",
    is_active: true,
    impact: "HIGH",
    urgency: "CRITICAL",
    effort: "LOW",
    priority_score: 8.75,
    priority_band: "P1 - Crítica",
    active_priority_rank: 1,
    requires_exclusive_dedication: false,
    estimated_days: 12,
    progress_pct: 55.5,
    project_demand_count: 1,
    project_active_demand_count: 1,
    project_avg_priority_score: 8.75,
    ...overrides,
  };
}

function buildScheduleItem(
  overrides: Partial<ScheduleRiskInsightItem> = {},
): ScheduleRiskInsightItem {
  return {
    demand_id: "44444444-4444-4444-8444-444444444444",
    external_item_code: 42,
    project_name: "Portal de Demandas",
    area_code: "TI",
    area_name: "TI",
    owner_name: "Carlos Pereira",
    status: "IN_PROGRESS",
    start_date: "2026-01-01",
    end_date: "2026-02-01",
    estimated_days: 12,
    progress_pct: 55.5,
    schedule_risk_status: "ATRASADA",
    days_overdue: 9,
    calendar_duration_days: 31,
    schedule_overrun_days: 19,
    ...overrides,
  };
}

function buildAnomalyItem(
  overrides: Partial<AnomalyInsightItem> = {},
): AnomalyInsightItem {
  return {
    demand_id: "55555555-5555-4555-8555-555555555555",
    external_item_code: 17,
    project_name: "Migração BI",
    area_code: "BANCO_DE_DADOS",
    area_name: "Banco de Dados",
    owner_name: "Ana Souza",
    status: "COMPLETED",
    end_date: null,
    progress_pct: 80,
    observation: "Aguardando aprovação final",
    completed_below_100_pct: true,
    completed_without_end_date: true,
    planning_with_progress: false,
    active_without_end_date: false,
    observation_blocker_detected: true,
    anomaly_count: 3,
    has_anomaly: true,
    anomaly_summary:
      "Concluída com progresso < 100%; Concluída sem data final",
    ...overrides,
  };
}

function readBlobAsBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(new Uint8Array(reader.result));
      } else {
        reject(new Error("Expected ArrayBuffer from FileReader"));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("Failed to read Blob"));
    };
    reader.readAsArrayBuffer(blob);
  });
}

describe("insights-csv", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("CSV Formula Injection protection", () => {
    it.each([
      ["=SUM(A1:A10)", "'=SUM(A1:A10)"],
      ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
      ["-2+3+cmd|' /C calc'!A0", "'-2+3+cmd|' /C calc'!A0"],
      ["@SUM(1+1)*cmd|' /C calc'!A0", "'@SUM(1+1)*cmd|' /C calc'!A0"],
      ["\t=1+1", "'\t=1+1"],
      ["\r=1+1", "'\r=1+1"],
      ["   =HYPERLINK(\"http://evil.test\")", "'   =HYPERLINK(\"http://evil.test\")"],
      ["\u00A0 +1+2", "'\u00A0 +1+2"],
      ["  -10", "'  -10"],
      ["  @import", "'  @import"],
      ["\n=1+1", "'\n=1+1"],
    ])(
      "prefixes dangerous cell %j with a leading single quote",
      (input, expected) => {
        expect(sanitizeCsvText(input)).toBe(expected);
      },
    );

    it("leaves safe text and empty strings unchanged", () => {
      expect(sanitizeCsvText("")).toBe("");
      expect(sanitizeCsvText("Portal Corporativo 2026")).toBe(
        "Portal Corporativo 2026",
      );
      expect(sanitizeCsvText("Valor total = 100")).toBe("Valor total = 100");
    });

    it("applies formula prefix before RFC 4180 quoting for cells containing delimiters, quotes, or line breaks", () => {
      expect(formatCsvCell("=SUM(A1;B1)")).toBe("\"'=SUM(A1;B1)\"");
      expect(formatCsvCell('  =HYPERLINK("http://x.test";"Clique")')).toBe(
        '"\'  =HYPERLINK(""http://x.test"";""Clique"")"',
      );
      expect(formatCsvCell("\r+1")).toBe(`"'\r+1"`);
    });
  });

  describe("RFC 4180 serialization with semicolon delimiter", () => {
    it("quotes cells with semicolons, escapes double quotes, and preserves newlines", () => {
      expect(formatCsvCell("Item A; Item B")).toBe('"Item A; Item B"');
      expect(formatCsvCell('Projeto "Alpha"')).toBe('"Projeto ""Alpha"""');
      expect(formatCsvCell("Linha 1\nLinha 2")).toBe('"Linha 1\nLinha 2"');
      expect(formatCsvCell("Linha 1\r\nLinha 2")).toBe('"Linha 1\r\nLinha 2"');
      expect(formatCsvCell(null)).toBe("");
      expect(formatCsvCell(undefined)).toBe("");
      expect(formatCsvCell(true)).toBe("Sim");
      expect(formatCsvCell(false)).toBe("Não");
      expect(formatCsvCell(42)).toBe("42");
      expect(formatCsvCell(Number.NaN)).toBe("");
    });

    it("builds executive CSV with semicolon separator, CRLF line breaks, no BOM in string, and no users data", () => {
      const csv = buildExecutiveInsightsCsv(
        [
          buildPriorityItem({
            project_name: '=IMPORTXML("http://evil.test";"//a")',
            owner_name: 'Carlos "Admin" Pereira',
          }),
        ],
        [buildScheduleItem()],
      );

      expect(csv.startsWith("\uFEFF")).toBe(false);

      const lines = csv.split("\r\n");
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe(
        "Ranking;Item;Projeto;Área;Responsável;Status;Faixa de Prioridade;Score;Prazo Estimado (dias);Status de Prazo;Dias de Atraso;Estouro (dias)",
      );
      expect(lines[1]).toBe(
        '1;42;"\'=IMPORTXML(""http://evil.test"";""//a"")";TI;"Carlos ""Admin"" Pereira";Em andamento;P1 - Crítica;8,75;12;Atrasada;9;19',
      );

      // LGPD / schema isolation: no users table fields in header or payload.
      expect(lines[0]?.toLowerCase()).not.toMatch(
        /email|password|password_hash|role|created_by|updated_by|user_id/,
      );
    });

    it("builds anomalies CSV escaping multiline summaries and formula payloads without users columns", () => {
      const csv = buildAnomaliesInsightsCsv([
        buildAnomalyItem({
          project_name: "+Projeto Crítico",
          anomaly_summary: "Bloqueio na linha 1\nDependência \"externa\"; revisão",
        }),
      ]);

      expect(csv.startsWith("\uFEFF")).toBe(false);

      const lines = csv.split("\r\n");
      expect(lines[0]).toBe(
        "Projeto;Item;Área;Responsável;Status;Progresso (%);Total de Alertas;Flags Ativas;Resumo das Anomalias",
      );
      expect(csv).toContain("'+Projeto Crítico;17;Banco de Dados;Ana Souza;");
      expect(csv).toContain(
        '"Bloqueio na linha 1\nDependência ""externa""; revisão"',
      );
      expect(lines[0]?.toLowerCase()).not.toMatch(
        /email|password|password_hash|role|created_by|updated_by|user_id/,
      );
    });
  });

  describe("UTF-8 BOM in downloaded Blob only", () => {
    it("emits UTF-8 BOM (EF BB BF) only in the generated Blob when exporting executive and anomalies CSVs", async () => {
      const capturedBlobs: Blob[] = [];
      const originalCreateDescriptor = Object.getOwnPropertyDescriptor(
        URL,
        "createObjectURL",
      );
      const originalRevokeDescriptor = Object.getOwnPropertyDescriptor(
        URL,
        "revokeObjectURL",
      );

      const createObjectURLMock = vi.fn((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) {
          capturedBlobs.push(obj);
        }
        return "blob:http://localhost/test-csv";
      });
      const revokeObjectURLMock = vi.fn();

      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        writable: true,
        value: createObjectURLMock,
      });
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        writable: true,
        value: revokeObjectURLMock,
      });

      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});

      try {
        exportExecutiveInsightsCsv(
          [buildPriorityItem()],
          [buildScheduleItem()],
          "TI",
        );

        expect(createObjectURLMock).toHaveBeenCalledTimes(1);
        expect(clickSpy).toHaveBeenCalledTimes(1);

        const execBlob = capturedBlobs[0];
        expect(execBlob).toBeInstanceOf(Blob);
        if (!execBlob) {
          throw new Error("Expected executive CSV Blob");
        }

        const execBytes = await readBlobAsBytes(execBlob);
        // UTF-8 BOM bytes: 0xEF, 0xBB, 0xBF
        expect(Array.from(execBytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);

        const execTextWithBom = new TextDecoder("utf-8", {
          ignoreBOM: true,
        }).decode(execBytes);
        expect(execTextWithBom.startsWith("\uFEFFRanking;Item;Projeto;")).toBe(
          true,
        );
        expect(execTextWithBom.toLowerCase()).not.toContain("password_hash");

        exportAnomaliesInsightsCsv([buildAnomalyItem()], "");

        expect(createObjectURLMock).toHaveBeenCalledTimes(2);

        const anomalyBlob = capturedBlobs[1];
        expect(anomalyBlob).toBeInstanceOf(Blob);
        if (!anomalyBlob) {
          throw new Error("Expected anomalies CSV Blob");
        }

        const anomalyBytes = await readBlobAsBytes(anomalyBlob);
        expect(Array.from(anomalyBytes.slice(0, 3))).toEqual([
          0xef, 0xbb, 0xbf,
        ]);

        const anomalyTextWithBom = new TextDecoder("utf-8", {
          ignoreBOM: true,
        }).decode(anomalyBytes);
        expect(
          anomalyTextWithBom.startsWith("\uFEFFProjeto;Item;Área;Responsável;"),
        ).toBe(true);

        // Allow scheduled URL.revokeObjectURL cleanup to run before restoring descriptors.
        await new Promise((resolve) => window.setTimeout(resolve, 10));
        expect(revokeObjectURLMock).toHaveBeenCalledWith(
          "blob:http://localhost/test-csv",
        );
      } finally {
        if (originalCreateDescriptor) {
          Object.defineProperty(URL, "createObjectURL", originalCreateDescriptor);
        } else {
          Reflect.deleteProperty(URL, "createObjectURL");
        }

        if (originalRevokeDescriptor) {
          Object.defineProperty(URL, "revokeObjectURL", originalRevokeDescriptor);
        } else {
          Reflect.deleteProperty(URL, "revokeObjectURL");
        }
      }
    });
  });
});
