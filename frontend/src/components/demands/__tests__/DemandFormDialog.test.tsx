import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DemandFormDialog,
  type DemandFormDialogProps,
} from "@/components/demands/DemandFormDialog";
import type { DemandResponse, DemandWritePayload } from "@/schemas/demand";
import { createDemand, updateDemand } from "@/services/demands";
import { listPeople } from "@/services/people";

vi.mock("@/services/demands", () => ({
  createDemand: vi.fn(),
  updateDemand: vi.fn(),
}));

vi.mock("@/services/people", () => ({
  listPeople: vi.fn(),
}));

const createDemandMock = vi.mocked(createDemand);
const updateDemandMock = vi.mocked(updateDemand);
const listPeopleMock = vi.mocked(listPeople);

function buildDemandResponse(
  overrides: Partial<DemandResponse> = {},
): DemandResponse {
  return {
    id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
    external_item_code: 35,
    project_name: "Modernização do ERP",
    objective: "Reduzir tempo de fechamento contábil",
    area_code: "DESENVOLVIMENTO",
    area_name: "Desenvolvimento",
    requester_name: "Maria Oliveira",
    owner_name: "João Silva",
    status: "IN_PROGRESS",
    impact: "HIGH",
    urgency: "CRITICAL",
    effort: "MEDIUM",
    priority_score: 9.25,
    requires_exclusive_dedication: true,
    estimated_days: 30,
    start_date: "2026-04-01",
    end_date: "2026-05-15",
    progress_pct: 45,
    observation: "Integração em homologação",
    created_at: "2026-04-01T08:00:00Z",
    updated_at: "2026-04-10T14:30:00Z",
    created_by: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
    updated_by: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2",
    ...overrides,
  };
}

function renderDemandFormDialog(
  props: Partial<DemandFormDialogProps> = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  const defaultProps: DemandFormDialogProps = {
    open: true,
    demand: null,
    onOpenChange: vi.fn(),
    onSuccess: vi.fn(),
    ...props,
  };

  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <DemandFormDialog {...defaultProps} />
      </QueryClientProvider>,
    ),
    props: defaultProps,
  };
}

describe("DemandFormDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listPeopleMock.mockResolvedValue({
      items: [
        { id: 1, full_name: "João Silva" },
        { id: 2, full_name: "Maria Oliveira" },
      ],
      total: 2,
    });
  });

  it("validates required fields and blocks submission when form is incomplete", async () => {
    const user = userEvent.setup();
    const { props } = renderDemandFormDialog({ demand: null });

    await user.click(screen.getByRole("button", { name: "Criar demanda" }));

    expect(
      await screen.findByText("Informe o nome do projeto."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Informe o objetivo da demanda."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Informe o nome do solicitante."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Informe o nome do responsável."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Informe um prazo estimado válido."),
    ).toBeInTheDocument();

    expect(createDemandMock).not.toHaveBeenCalled();
    expect(props.onSuccess).not.toHaveBeenCalled();
  });

  it("blocks submission when end_date is earlier than start_date", async () => {
    const user = userEvent.setup();
    const { props } = renderDemandFormDialog({ demand: null });

    await user.type(
      screen.getByLabelText(/Projeto/i),
      "Auditoria de Acessos",
    );
    await user.type(
      screen.getByLabelText(/Objetivo/i),
      "Revisar permissões críticas",
    );
    await user.type(screen.getByLabelText(/Solicitante/i), "Maria Oliveira");
    await user.type(screen.getByLabelText(/Responsável/i), "João Silva");
    await user.type(screen.getByLabelText(/Prazo estimado/i), "15");

    const startDateInput = screen.getByLabelText(/Data de início/i);
    await user.clear(startDateInput);
    await user.type(startDateInput, "2026-06-20");

    const endDateInput = screen.getByLabelText(/Data final/i);
    await user.type(endDateInput, "2026-06-10");

    await user.click(screen.getByRole("button", { name: "Criar demanda" }));

    expect(
      await screen.findByText(
        "A data final deve ser maior ou igual à data de início.",
      ),
    ).toBeInTheDocument();
    expect(endDateInput).toHaveAttribute("aria-invalid", "true");
    expect(createDemandMock).not.toHaveBeenCalled();
    expect(props.onSuccess).not.toHaveBeenCalled();
  });

  it("submits a clean create payload without priority_score or server audit fields", async () => {
    const user = userEvent.setup();
    const createdDemand = buildDemandResponse({
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
      project_name: "Portal de Governança",
      objective: "Automatizar coleta de métricas",
      area_code: "SEGURANCA",
      area_name: "Segurança",
      status: "PLANNING",
      impact: "CRITICAL",
      urgency: "HIGH",
      effort: "LOW",
      estimated_days: 14,
      progress_pct: 10.5,
      start_date: "2026-07-01",
      end_date: "2026-07-20",
      external_item_code: 88,
      requires_exclusive_dedication: true,
      observation: null,
    });
    createDemandMock.mockResolvedValueOnce(createdDemand);

    const { props } = renderDemandFormDialog({ demand: null });

    await user.type(
      screen.getByLabelText(/Projeto/i),
      "  Portal de Governança  ",
    );
    await user.type(
      screen.getByLabelText(/Objetivo/i),
      "  Automatizar coleta de métricas  ",
    );
    await user.selectOptions(screen.getByLabelText(/Área/i), "SEGURANCA");
    await user.selectOptions(screen.getByLabelText(/Status/i), "PLANNING");
    await user.type(screen.getByLabelText(/Solicitante/i), "  Maria Oliveira ");
    await user.type(screen.getByLabelText(/Responsável/i), " João Silva  ");
    await user.selectOptions(screen.getByLabelText(/Impacto/i), "CRITICAL");
    await user.selectOptions(screen.getByLabelText(/Urgência/i), "HIGH");
    await user.selectOptions(screen.getByLabelText(/Esforço/i), "LOW");
    await user.type(screen.getByLabelText(/Prazo estimado/i), "14");

    const progressInput = screen.getByLabelText(/Progresso/i);
    await user.clear(progressInput);
    await user.type(progressInput, "10.5");

    await user.type(screen.getByLabelText(/Código externo do item/i), "88");

    const startDateInput = screen.getByLabelText(/Data de início/i);
    await user.clear(startDateInput);
    await user.type(startDateInput, "2026-07-01");

    await user.type(screen.getByLabelText(/Data final/i), "2026-07-20");
    await user.click(screen.getByLabelText(/Exige dedicação exclusiva/i));

    await user.click(screen.getByRole("button", { name: "Criar demanda" }));

    await waitFor(() => {
      expect(createDemandMock).toHaveBeenCalledTimes(1);
    });

    const expectedPayload: DemandWritePayload = {
      project_name: "Portal de Governança",
      objective: "Automatizar coleta de métricas",
      area_code: "SEGURANCA",
      requester_name: "Maria Oliveira",
      owner_name: "João Silva",
      status: "PLANNING",
      impact: "CRITICAL",
      urgency: "HIGH",
      effort: "LOW",
      requires_exclusive_dedication: true,
      estimated_days: 14,
      start_date: "2026-07-01",
      end_date: "2026-07-20",
      progress_pct: 10.5,
      observation: null,
      external_item_code: 88,
    };

    const sentPayload = createDemandMock.mock.calls[0]?.[0];
    expect(sentPayload).toEqual(expectedPayload);
    expect(sentPayload).not.toBeUndefined();
    if (sentPayload) {
      expect("priority_score" in sentPayload).toBe(false);
      expect("created_by" in sentPayload).toBe(false);
      expect("updated_by" in sentPayload).toBe(false);
      expect("created_at" in sentPayload).toBe(false);
      expect("updated_at" in sentPayload).toBe(false);
    }

    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSuccess).toHaveBeenCalledWith(createdDemand, "create");
  });

  it("submits a clean edit payload without priority_score or created_by", async () => {
    const user = userEvent.setup();
    const existingDemand = buildDemandResponse();
    const updatedDemand = buildDemandResponse({
      project_name: "Modernização do ERP v2",
      progress_pct: 80,
      observation: null,
      end_date: null,
    });
    updateDemandMock.mockResolvedValueOnce(updatedDemand);

    const { props } = renderDemandFormDialog({ demand: existingDemand });

    const projectInput = screen.getByLabelText(/Projeto/i);
    expect(projectInput).toHaveValue("Modernização do ERP");

    await user.clear(projectInput);
    await user.type(projectInput, "Modernização do ERP v2");

    const progressInput = screen.getByLabelText(/Progresso/i);
    await user.clear(progressInput);
    await user.type(progressInput, "80");

    await user.clear(screen.getByLabelText(/Data final/i));
    await user.clear(screen.getByLabelText(/Observações/i));

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    await waitFor(() => {
      expect(updateDemandMock).toHaveBeenCalledTimes(1);
    });

    const expectedPayload: DemandWritePayload = {
      project_name: "Modernização do ERP v2",
      objective: existingDemand.objective,
      area_code: existingDemand.area_code,
      requester_name: existingDemand.requester_name,
      owner_name: existingDemand.owner_name,
      status: existingDemand.status,
      impact: existingDemand.impact,
      urgency: existingDemand.urgency,
      effort: existingDemand.effort,
      requires_exclusive_dedication:
        existingDemand.requires_exclusive_dedication,
      estimated_days: existingDemand.estimated_days,
      start_date: existingDemand.start_date,
      end_date: null,
      progress_pct: 80,
      observation: null,
      external_item_code: existingDemand.external_item_code,
    };

    const callArgs = updateDemandMock.mock.calls[0];
    expect(callArgs?.[0]).toBe(existingDemand.id);
    expect(callArgs?.[1]).toEqual(expectedPayload);

    const sentPayload = callArgs?.[1];
    expect(sentPayload).not.toBeUndefined();
    if (sentPayload) {
      expect("priority_score" in sentPayload).toBe(false);
      expect("created_by" in sentPayload).toBe(false);
      expect("updated_by" in sentPayload).toBe(false);
      expect("id" in sentPayload).toBe(false);
    }

    expect(props.onOpenChange).toHaveBeenCalledWith(false);
    expect(props.onSuccess).toHaveBeenCalledWith(updatedDemand, "edit");
  });
});
