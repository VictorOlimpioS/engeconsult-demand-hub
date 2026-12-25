import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  AnomaliesGovernanceSection,
  type AnomaliesGovernanceSectionProps,
} from "@/components/insights/AnomaliesGovernanceSection";
import {
  ANOMALY_FLAG_KEYS,
  ANOMALY_FLAG_LABELS,
  type AnomalyInsightItem,
} from "@/schemas/insight";

function buildAnomalyItem(
  overrides: Partial<AnomalyInsightItem> = {},
): AnomalyInsightItem {
  return {
    demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
    external_item_code: 10,
    project_name: "Demanda Conforme",
    area_code: "TI",
    area_name: "TI",
    owner_name: "Carlos Pereira",
    status: "IN_PROGRESS",
    end_date: "2026-09-01",
    progress_pct: 50,
    observation: null,
    completed_below_100_pct: false,
    completed_without_end_date: false,
    planning_with_progress: false,
    active_without_end_date: false,
    observation_blocker_detected: false,
    anomaly_count: 0,
    has_anomaly: false,
    anomaly_summary: null,
    ...overrides,
  };
}

function buildSectionProps(
  overrides: Partial<AnomaliesGovernanceSectionProps> = {},
): AnomaliesGovernanceSectionProps {
  return {
    items: [],
    isLoading: false,
    isError: false,
    error: null,
    onRetry: vi.fn(),
    onInspectDemand: vi.fn(),
    ...overrides,
  };
}

describe("AnomaliesGovernanceSection", () => {
  it("toggles aria-pressed across all 5 rule cards, filters table rows, and toggles 'Somente com anomalias'", async () => {
    const user = userEvent.setup();

    const items: AnomalyInsightItem[] = [
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01",
        project_name: "Regra 1 - Concluída Incompleta",
        status: "COMPLETED",
        progress_pct: 80,
        completed_below_100_pct: true,
        anomaly_count: 1,
        has_anomaly: true,
        anomaly_summary: ANOMALY_FLAG_LABELS.completed_below_100_pct,
      }),
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02",
        project_name: "Regra 2 - Concluída Sem Data",
        status: "COMPLETED",
        end_date: null,
        progress_pct: 100,
        completed_without_end_date: true,
        anomaly_count: 1,
        has_anomaly: true,
        anomaly_summary: ANOMALY_FLAG_LABELS.completed_without_end_date,
      }),
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03",
        project_name: "Regra 3 - Planejamento Avançado",
        status: "PLANNING",
        progress_pct: 25,
        planning_with_progress: true,
        anomaly_count: 1,
        has_anomaly: true,
        anomaly_summary: ANOMALY_FLAG_LABELS.planning_with_progress,
      }),
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee04",
        project_name: "Regra 4 - Ativa Sem Data",
        status: "IN_PROGRESS",
        end_date: null,
        active_without_end_date: true,
        anomaly_count: 1,
        has_anomaly: true,
        anomaly_summary: ANOMALY_FLAG_LABELS.active_without_end_date,
      }),
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee05",
        project_name: "Regra 5 - Bloqueio Observação",
        observation: "Aguardando aprovação do fornecedor",
        observation_blocker_detected: true,
        anomaly_count: 1,
        has_anomaly: true,
        anomaly_summary: ANOMALY_FLAG_LABELS.observation_blocker_detected,
      }),
      buildAnomalyItem({
        demand_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeee06",
        project_name: "Demanda Sem Anomalias",
        has_anomaly: false,
        anomaly_count: 0,
      }),
    ];

    render(<AnomaliesGovernanceSection {...buildSectionProps({ items })} />);

    const onlyAnomaliesCheckbox = screen.getByRole("checkbox", {
      name: "Somente com anomalias",
    });
    expect(onlyAnomaliesCheckbox).toBeChecked();
    expect(screen.getByText("5 de 6 demandas")).toBeInTheDocument();
    expect(
      screen.queryByText("Demanda Sem Anomalias"),
    ).not.toBeInTheDocument();

    const expectedProjectByFlag: Record<
      (typeof ANOMALY_FLAG_KEYS)[number],
      string
    > = {
      completed_below_100_pct: "Regra 1 - Concluída Incompleta",
      completed_without_end_date: "Regra 2 - Concluída Sem Data",
      planning_with_progress: "Regra 3 - Planejamento Avançado",
      active_without_end_date: "Regra 4 - Ativa Sem Data",
      observation_blocker_detected: "Regra 5 - Bloqueio Observação",
    };

    for (const flagKey of ANOMALY_FLAG_KEYS) {
      const cardButton = screen.getByRole("button", {
        name: new RegExp(ANOMALY_FLAG_LABELS[flagKey], "i"),
      });
      expect(cardButton).toHaveAttribute("aria-pressed", "false");

      await user.click(cardButton);
      expect(cardButton).toHaveAttribute("aria-pressed", "true");

      const table = screen.getByRole("table");
      expect(
        within(table).getByText(expectedProjectByFlag[flagKey]),
      ).toBeInTheDocument();
      // Header row + 1 matching body row.
      expect(within(table).getAllByRole("row")).toHaveLength(2);

      // Clicking the active rule card again clears the rule filter.
      await user.click(cardButton);
      expect(cardButton).toHaveAttribute("aria-pressed", "false");
    }

    // Unchecking "Somente com anomalias" shows clean demands as well.
    await user.click(onlyAnomaliesCheckbox);
    expect(onlyAnomaliesCheckbox).not.toBeChecked();
    expect(screen.getByText("6 de 6 demandas")).toBeInTheDocument();
    expect(screen.getByText("Demanda Sem Anomalias")).toBeInTheDocument();
    expect(screen.getByText("Conforme")).toBeInTheDocument();
  });

  it("renders singular copy when there is exactly 1 compliant demand in scope", () => {
    render(
      <AnomaliesGovernanceSection
        {...buildSectionProps({
          items: [buildAnomalyItem({ has_anomaly: false, anomaly_count: 0 })],
        })}
      />,
    );

    expect(screen.getByText("0 de 1 demanda")).toBeInTheDocument();
    expect(
      screen.getByText("Nenhuma anomalia encontrada neste escopo."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/A única demanda analisada está conforme\./i),
    ).toBeInTheDocument();
  });

  describe("RBAC visual (viewer vs admin)", () => {
    const anomalousDemand = buildAnomalyItem({
      demand_id: "ffffffff-ffff-4fff-8fff-fffffffffff1",
      project_name: "Migração Banco Legado",
      status: "IN_PROGRESS",
      end_date: null,
      active_without_end_date: true,
      anomaly_count: 1,
      has_anomaly: true,
      anomaly_summary: "Ativa sem data final",
    });

    it("renders zero 'Corrigir' buttons when viewer has no edit permission (isAdmin=false -> onEditDemand undefined)", async () => {
      const user = userEvent.setup();
      const onInspectDemand = vi.fn();

      render(
        <AnomaliesGovernanceSection
          {...buildSectionProps({
            items: [anomalousDemand],
            onInspectDemand,
            onEditDemand: undefined,
          })}
        />,
      );

      expect(
        screen.queryByRole("button", { name: "Corrigir" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("columnheader", { name: "Ação" }),
      ).not.toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Migração Banco Legado" }),
      );
      expect(onInspectDemand).toHaveBeenCalledTimes(1);
      expect(onInspectDemand).toHaveBeenCalledWith(anomalousDemand.demand_id);
    });

    it("renders 'Corrigir' button and invokes onEditDemand(demandId) for admin (isAdmin=true -> onEditDemand provided)", async () => {
      const user = userEvent.setup();
      const onEditDemand = vi.fn();

      render(
        <AnomaliesGovernanceSection
          {...buildSectionProps({
            items: [anomalousDemand],
            onEditDemand,
          })}
        />,
      );

      expect(
        screen.getByRole("columnheader", { name: "Ação" }),
      ).toBeInTheDocument();

      const fixButton = screen.getByRole("button", { name: "Corrigir" });
      expect(fixButton).toBeInTheDocument();

      await user.click(fixButton);
      expect(onEditDemand).toHaveBeenCalledTimes(1);
      expect(onEditDemand).toHaveBeenCalledWith(anomalousDemand.demand_id);
    });
  });
});
