import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  DemandsTable,
  type DemandsTableProps,
} from "@/components/demands/DemandsTable";
import type { DemandResponse } from "@/schemas/demand";

function buildDemand(overrides: Partial<DemandResponse> = {}): DemandResponse {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    external_item_code: 101,
    project_name: "Portal Corporativo",
    objective: "Unificar demandas de TI",
    area_code: "TI",
    area_name: "TI",
    requester_name: "Maria Oliveira",
    owner_name: "Carlos Pereira",
    status: "PLANNING",
    impact: "HIGH",
    urgency: "HIGH",
    effort: "MEDIUM",
    priority_score: 7.5,
    requires_exclusive_dedication: false,
    estimated_days: 20,
    start_date: "2026-03-01",
    end_date: "2026-03-31",
    progress_pct: 0,
    observation: null,
    created_at: "2026-03-01T10:00:00Z",
    updated_at: "2026-03-01T10:00:00Z",
    created_by: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    updated_by: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    ...overrides,
  };
}

function buildTableProps(
  overrides: Partial<DemandsTableProps> = {},
): DemandsTableProps {
  const items = overrides.items ?? [buildDemand()];
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: 10,
    totalPages: 1,
    sortBy: "priority_score",
    sortOrder: "desc",
    isPending: false,
    isFetching: false,
    isError: false,
    error: null,
    hasActiveFilters: false,
    onSortChange: vi.fn(),
    onPageChange: vi.fn(),
    onRetry: vi.fn(),
    onClearFilters: vi.fn(),
    onViewDetails: vi.fn(),
    ...overrides,
  };
}

describe("DemandsTable", () => {
  describe("RBAC visual (viewer vs admin)", () => {
    it("shows details action and omits action menu, Edit, and Delete in the DOM when canWrite is false (viewer)", async () => {
      const user = userEvent.setup();
      const demand = buildDemand();
      const onViewDetails = vi.fn();

      render(
        <DemandsTable
          {...buildTableProps({
            items: [demand],
            canWrite: false,
            onViewDetails,
            onEdit: vi.fn(),
            onDelete: vi.fn(),
          })}
        />,
      );

      const detailsButton = screen.getByRole("button", {
        name: "Ver detalhes",
      });
      expect(detailsButton).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Ações da demanda" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      expect(screen.queryByText("Editar")).not.toBeInTheDocument();
      expect(screen.queryByText("Excluir")).not.toBeInTheDocument();

      await user.click(detailsButton);
      expect(onViewDetails).toHaveBeenCalledTimes(1);
      expect(onViewDetails).toHaveBeenCalledWith(demand);
    });

    it("opens the action menu via portal on document.body when canWrite is true (admin)", async () => {
      const user = userEvent.setup();
      const demand = buildDemand({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
        project_name: "Monitoramento SIEM",
        status: "PLANNING",
      });
      const onEdit = vi.fn();
      const onViewDetails = vi.fn();

      const { container } = render(
        <DemandsTable
          {...buildTableProps({
            items: [demand],
            canWrite: true,
            onViewDetails,
            onEdit,
            onDelete: vi.fn(),
          })}
        />,
      );

      const trigger = screen.getByRole("button", { name: "Ações da demanda" });
      expect(trigger).toHaveAttribute("aria-expanded", "false");

      await user.click(trigger);

      const menu = screen.getByRole("menu", {
        name: "Ações para Monitoramento SIEM",
      });
      expect(menu).toBeInTheDocument();
      expect(trigger).toHaveAttribute("aria-expanded", "true");
      // Portal renders directly into document.body, outside the component container.
      expect(menu.parentElement).toBe(document.body);
      expect(container.contains(menu)).toBe(false);

      expect(
        within(menu).getByRole("menuitem", { name: "Ver detalhes" }),
      ).toBeInTheDocument();

      const editItem = within(menu).getByRole("menuitem", { name: "Editar" });
      await user.click(editItem);

      expect(onEdit).toHaveBeenCalledTimes(1);
      expect(onEdit).toHaveBeenCalledWith(demand);
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
  });

  describe("IN_PROGRESS delete lock", () => {
    it("disables Excluir and prevents onDelete for IN_PROGRESS demands", async () => {
      const user = userEvent.setup();
      const inProgressDemand = buildDemand({
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
        project_name: "Migração Firewall",
        status: "IN_PROGRESS",
      });
      const onDelete = vi.fn();

      render(
        <DemandsTable
          {...buildTableProps({
            items: [inProgressDemand],
            canWrite: true,
            onEdit: vi.fn(),
            onDelete,
          })}
        />,
      );

      await user.click(
        screen.getByRole("button", { name: "Ações da demanda" }),
      );

      const menu = screen.getByRole("menu", {
        name: "Ações para Migração Firewall",
      });
      const deleteItem = within(menu).getByRole("menuitem", {
        name: /Excluir/i,
      });

      expect(deleteItem).toBeDisabled();
      expect(
        within(deleteItem).getByText("Pause ou cancele antes"),
      ).toBeInTheDocument();

      await user.click(deleteItem);
      expect(onDelete).not.toHaveBeenCalled();
    });

    it.each(["PLANNING", "PAUSED"] as const)(
      "enables Excluir and calls onDelete with the demand when status is %s",
      async (status) => {
        const user = userEvent.setup();
        const deletableDemand = buildDemand({
          id:
            status === "PLANNING"
              ? "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4"
              : "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5",
          project_name: `Projeto ${status}`,
          status,
        });
        const onDelete = vi.fn();

        render(
          <DemandsTable
            {...buildTableProps({
              items: [deletableDemand],
              canWrite: true,
              onEdit: vi.fn(),
              onDelete,
            })}
          />,
        );

        await user.click(
          screen.getByRole("button", { name: "Ações da demanda" }),
        );

        const menu = screen.getByRole("menu", {
          name: `Ações para Projeto ${status}`,
        });
        const deleteItem = within(menu).getByRole("menuitem", {
          name: "Excluir",
        });

        expect(deleteItem).toBeEnabled();
        await user.click(deleteItem);

        expect(onDelete).toHaveBeenCalledTimes(1);
        expect(onDelete).toHaveBeenCalledWith(deletableDemand);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
      },
    );
  });
});
