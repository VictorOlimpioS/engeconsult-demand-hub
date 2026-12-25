import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  PersonCombobox,
  type PersonComboboxProps,
} from "@/components/demands/PersonCombobox";
import type { PersonResponse } from "@/schemas/person";

const PEOPLE_FIXTURES: readonly PersonResponse[] = [
  { id: 1, full_name: "João Silva" },
  { id: 2, full_name: "Maria José" },
  { id: 3, full_name: "André Costa" },
];

interface HarnessProps
  extends Omit<PersonComboboxProps, "value" | "onChange"> {
  initialValue?: string;
  onChangeSpy?: (value: string) => void;
}

function ControlledPersonCombobox({
  initialValue = "",
  onChangeSpy,
  ...rest
}: HarnessProps) {
  const [value, setValue] = useState(initialValue);

  return (
    <PersonCombobox
      {...rest}
      value={value}
      onChange={(nextValue) => {
        setValue(nextValue);
        onChangeSpy?.(nextValue);
      }}
    />
  );
}

describe("PersonCombobox", () => {
  it("filters options case-insensitively and ignoring accents", async () => {
    const user = userEvent.setup();

    render(
      <ControlledPersonCombobox
        options={PEOPLE_FIXTURES}
        placeholder="Buscar pessoa"
      />,
    );

    const input = screen.getByRole("combobox");
    await user.type(input, "joao");

    const listbox = screen.getByRole("listbox");
    const options = within(listbox).getAllByRole("option");

    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent("João Silva");
    expect(within(listbox).queryByText("Maria José")).not.toBeInTheDocument();
    expect(within(listbox).queryByText("André Costa")).not.toBeInTheDocument();

    await user.clear(input);
    await user.type(input, "JOSE");

    const updatedOptions = within(screen.getByRole("listbox")).getAllByRole(
      "option",
    );
    expect(updatedOptions).toHaveLength(1);
    expect(updatedOptions[0]).toHaveTextContent("Maria José");
  });

  it("supports keyboard navigation with ArrowDown, Enter, and Escape", async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(
      <ControlledPersonCombobox
        options={PEOPLE_FIXTURES}
        onChangeSpy={onChangeSpy}
      />,
    );

    const input = screen.getByRole("combobox");
    await user.click(input);

    const listbox = screen.getByRole("listbox");
    expect(input).toHaveAttribute("aria-expanded", "true");
    expect(within(listbox).getAllByRole("option")).toHaveLength(3);

    // First ArrowDown highlights index 0 ("João Silva"), second highlights index 1 ("Maria José").
    await user.keyboard("{ArrowDown}");
    const firstActiveId = input.getAttribute("aria-activedescendant");
    expect(firstActiveId).toBeTruthy();
    expect(document.getElementById(firstActiveId ?? "")).toHaveTextContent(
      "João Silva",
    );

    await user.keyboard("{ArrowDown}");
    const secondActiveId = input.getAttribute("aria-activedescendant");
    expect(secondActiveId).toBeTruthy();
    expect(document.getElementById(secondActiveId ?? "")).toHaveTextContent(
      "Maria José",
    );

    await user.keyboard("{Enter}");

    expect(onChangeSpy).toHaveBeenLastCalledWith("Maria José");
    expect(input).toHaveValue("Maria José");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(input).toHaveAttribute("aria-expanded", "false");

    // Reopen with ArrowDown and dismiss with Escape without altering selection.
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(input).toHaveAttribute("aria-expanded", "false");
    expect(input).toHaveValue("Maria José");
  });

  it("shows creation option and selects new name when allowCreate is true", async () => {
    const user = userEvent.setup();
    const onChangeSpy = vi.fn();

    render(
      <ControlledPersonCombobox
        options={PEOPLE_FIXTURES}
        allowCreate
        onChangeSpy={onChangeSpy}
      />,
    );

    const input = screen.getByRole("combobox");
    await user.type(input, "Fernanda Lima");

    const listbox = screen.getByRole("listbox");
    const createOption = within(listbox).getByRole("option", {
      name: /Usar novo nome:/i,
    });
    expect(createOption).toHaveTextContent("Fernanda Lima");

    await user.click(createOption);

    expect(onChangeSpy).toHaveBeenLastCalledWith("Fernanda Lima");
    expect(input).toHaveValue("Fernanda Lima");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("does not show creation option when allowCreate is false", async () => {
    const user = userEvent.setup();

    render(
      <ControlledPersonCombobox
        options={PEOPLE_FIXTURES}
        allowCreate={false}
      />,
    );

    const input = screen.getByRole("combobox");
    await user.type(input, "Fernanda Lima");

    const listbox = screen.getByRole("listbox");
    expect(
      within(listbox).queryByText(/Usar novo nome:/i),
    ).not.toBeInTheDocument();
    expect(
      within(listbox).getByText(
        "Nenhuma pessoa encontrada. O texto digitado será usado como busca parcial.",
      ),
    ).toBeInTheDocument();
  });
});
