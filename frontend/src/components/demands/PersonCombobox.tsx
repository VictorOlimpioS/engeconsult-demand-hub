import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, User, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { PersonResponse } from "@/schemas/person";

export interface PersonComboboxProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  options: readonly PersonResponse[];
  isLoading?: boolean;
  allowCreate?: boolean;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  ariaInvalid?: boolean;
  ariaDescribedBy?: string;
  className?: string;
}

interface DropdownPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

const DROPDOWN_MAX_HEIGHT = 240;
const VIEWPORT_GAP = 6;
const VIEWPORT_MARGIN = 12;

function normalizeForSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

export function PersonCombobox({
  id,
  name,
  value,
  onChange,
  onBlur,
  options,
  isLoading = false,
  allowCreate = false,
  placeholder,
  disabled = false,
  maxLength,
  ariaInvalid = false,
  ariaDescribedBy,
  className,
}: PersonComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? `${generatedId}-input`;
  const listboxId = `${generatedId}-listbox`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [dropdownPosition, setDropdownPosition] =
    useState<DropdownPosition | null>(null);

  const trimmedValue = value.trim();
  const normalizedQuery = useMemo(() => normalizeForSearch(value), [value]);

  const filteredOptions = useMemo(() => {
    if (!normalizedQuery) {
      return options;
    }

    return options.filter((person) =>
      normalizeForSearch(person.full_name).includes(normalizedQuery),
    );
  }, [options, normalizedQuery]);

  const hasExactMatch = useMemo(() => {
    if (!trimmedValue) {
      return false;
    }

    const lowered = trimmedValue.toLowerCase();
    return options.some(
      (person) => person.full_name.trim().toLowerCase() === lowered,
    );
  }, [options, trimmedValue]);

  const showCreateOption =
    allowCreate && trimmedValue.length > 0 && !hasExactMatch;
  const totalSelectableCount =
    filteredOptions.length + (showCreateOption ? 1 : 0);

  const resolvedActiveIndex =
    activeIndex >= 0 && activeIndex < totalSelectableCount ? activeIndex : -1;

  const updatePosition = useCallback(() => {
    const anchor = containerRef.current;
    if (!anchor) {
      return;
    }

    const rect = anchor.getBoundingClientRect();
    const spaceBelow =
      window.innerHeight - rect.bottom - VIEWPORT_MARGIN - VIEWPORT_GAP;
    const spaceAbove = rect.top - VIEWPORT_MARGIN - VIEWPORT_GAP;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;

    if (openUpward) {
      setDropdownPosition({
        left: rect.left,
        width: rect.width,
        bottom: window.innerHeight - rect.top + VIEWPORT_GAP,
        maxHeight: Math.max(120, Math.min(DROPDOWN_MAX_HEIGHT, spaceAbove)),
      });
    } else {
      setDropdownPosition({
        left: rect.left,
        width: rect.width,
        top: rect.bottom + VIEWPORT_GAP,
        maxHeight: Math.max(120, Math.min(DROPDOWN_MAX_HEIGHT, spaceBelow)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!isOpen || disabled) {
      return;
    }

    updatePosition();

    const handleReposition = () => {
      updatePosition();
    };

    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);

    return () => {
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [isOpen, disabled, updatePosition]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleDocumentMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }

      if (
        containerRef.current?.contains(target) ||
        listboxRef.current?.contains(target)
      ) {
        return;
      }

      setIsOpen(false);
      setActiveIndex(-1);
    };

    // Capture phase prevents Escape from propagating to parent modal listeners.
    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("mousedown", handleDocumentMouseDown);
    window.addEventListener("keydown", handleWindowKeyDown, true);

    return () => {
      document.removeEventListener("mousedown", handleDocumentMouseDown);
      window.removeEventListener("keydown", handleWindowKeyDown, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || resolvedActiveIndex < 0) {
      return;
    }

    const optionElement = document.getElementById(
      `${listboxId}-option-${resolvedActiveIndex}`,
    );
    optionElement?.scrollIntoView({ block: "nearest" });
  }, [isOpen, resolvedActiveIndex, listboxId]);

  const handleSelectValue = (selected: string) => {
    onChange(selected);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(totalSelectableCount > 0 ? 0 : -1);
        return;
      }
      if (totalSelectableCount > 0) {
        setActiveIndex((prev) =>
          prev < 0 || prev >= totalSelectableCount - 1 ? 0 : prev + 1,
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(
          totalSelectableCount > 0 ? totalSelectableCount - 1 : -1,
        );
        return;
      }
      if (totalSelectableCount > 0) {
        setActiveIndex((prev) =>
          prev <= 0 ? totalSelectableCount - 1 : prev - 1,
        );
      }
      return;
    }

    if (event.key === "Enter" && isOpen && resolvedActiveIndex >= 0) {
      event.preventDefault();
      if (resolvedActiveIndex < filteredOptions.length) {
        const selectedPerson = filteredOptions[resolvedActiveIndex];
        if (selectedPerson) {
          handleSelectValue(selectedPerson.full_name);
        }
      } else if (showCreateOption) {
        handleSelectValue(trimmedValue);
      }
      return;
    }

    if (event.key === "Tab" && isOpen) {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const menuVisible = isOpen && !disabled && dropdownPosition !== null;
  const activeDescendantId =
    menuVisible && resolvedActiveIndex >= 0
      ? `${listboxId}-option-${resolvedActiveIndex}`
      : undefined;
  const showClearButton = !allowCreate && value.length > 0 && !disabled;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <User
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#0F3D4C]"
        aria-hidden="true"
      />
      <input
        ref={inputRef}
        id={inputId}
        name={name}
        type="text"
        role="combobox"
        aria-expanded={menuVisible}
        aria-controls={listboxId}
        aria-autocomplete="list"
        aria-activedescendant={activeDescendantId}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        autoComplete="off"
        disabled={disabled}
        maxLength={maxLength}
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          if (!disabled) {
            setIsOpen(true);
          }
        }}
        onBlur={() => {
          onBlur?.();
        }}
        onChange={(event) => {
          onChange(event.target.value);
          if (!isOpen) {
            setIsOpen(true);
          }
          setActiveIndex(-1);
        }}
        onKeyDown={handleInputKeyDown}
        className={cn(
          "block h-9 w-full rounded-md border border-input bg-card py-1.5 pl-10 text-sm text-foreground shadow-xs transition-colors placeholder:text-muted-foreground focus-visible:border-[#0F3D4C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D4C]/35 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive",
          showClearButton ? "pr-14" : "pr-8",
        )}
      />

      <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
        {showClearButton ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Limpar pessoa selecionada"
            onMouseDown={(event) => {
              event.preventDefault();
              onChange("");
              setActiveIndex(-1);
              inputRef.current?.focus();
            }}
            className="inline-flex size-6 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        ) : null}

        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={
            menuVisible ? "Recolher lista de pessoas" : "Abrir lista de pessoas"
          }
          onMouseDown={(event) => {
            event.preventDefault();
            if (disabled) {
              return;
            }
            if (isOpen) {
              setIsOpen(false);
              setActiveIndex(-1);
            } else {
              setIsOpen(true);
              inputRef.current?.focus();
            }
          }}
          className="inline-flex size-6 items-center justify-center rounded text-[#0F3D4C]/80 transition-colors hover:bg-muted hover:text-[#0F3D4C] disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
        >
          <ChevronDown
            className={cn(
              "size-4 transition-transform duration-150",
              menuVisible && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>
      </div>

      {menuVisible && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={listboxRef}
              id={listboxId}
              role="listbox"
              style={{
                position: "fixed",
                left: dropdownPosition.left,
                width: dropdownPosition.width,
                top: dropdownPosition.top,
                bottom: dropdownPosition.bottom,
                maxHeight: dropdownPosition.maxHeight,
              }}
              className="z-[60] flex flex-col overflow-hidden rounded-md border border-border bg-card text-card-foreground shadow-lg"
            >
              <div className="overflow-y-auto py-1">
                {isLoading && options.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    Carregando pessoas...
                  </div>
                ) : filteredOptions.length > 0 ? (
                  filteredOptions.map((person, index) => {
                    const isActive = index === resolvedActiveIndex;
                    const isSelected =
                      trimmedValue.length > 0 &&
                      person.full_name.trim().toLowerCase() ===
                        trimmedValue.toLowerCase();

                    return (
                      <div
                        key={person.id}
                        id={`${listboxId}-option-${index}`}
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          handleSelectValue(person.full_name);
                        }}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm transition-colors",
                          isActive
                            ? "bg-[#0F3D4C]/10 text-[#0F3D4C]"
                            : "text-foreground hover:bg-[#0F3D4C]/5",
                          isSelected && "font-medium",
                        )}
                      >
                        <span className="truncate">{person.full_name}</span>
                        {isSelected ? (
                          <Check
                            className="size-4 shrink-0 text-[#0F3D4C]"
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>
                    );
                  })
                ) : !showCreateOption ? (
                  <div className="px-3 py-2 text-xs text-muted-foreground">
                    {allowCreate
                      ? "Digite o nome completo para cadastrar uma nova pessoa."
                      : "Nenhuma pessoa encontrada. O texto digitado será usado como busca parcial."}
                  </div>
                ) : null}
              </div>

              {showCreateOption ? (
                <div
                  id={`${listboxId}-option-${filteredOptions.length}`}
                  role="option"
                  aria-selected={false}
                  onMouseEnter={() => setActiveIndex(filteredOptions.length)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    handleSelectValue(trimmedValue);
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 border-t border-border px-3 py-2 text-sm transition-colors",
                    resolvedActiveIndex === filteredOptions.length
                      ? "bg-[#0F3D4C]/10 text-[#0F3D4C]"
                      : "bg-muted/30 text-foreground hover:bg-[#0F3D4C]/10 hover:text-[#0F3D4C]",
                  )}
                >
                  <Plus
                    className="size-4 shrink-0 text-[#0F3D4C]"
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    Usar novo nome:{" "}
                    <span className="font-medium">
                      &ldquo;{trimmedValue}&rdquo;
                    </span>
                  </span>
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
