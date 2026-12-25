import { Search, X } from "lucide-react";

import { PersonCombobox } from "@/components/demands/PersonCombobox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { usePeopleList } from "@/hooks/use-people";
import {
  AREA_OPTIONS,
  STATUS_OPTIONS,
  areaCodeSchema,
  demandStatusSchema,
  type AreaCode,
  type DemandStatus,
} from "@/schemas/demand";

export const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

export interface DemandFiltersBarProps {
  search: string;
  owner: string;
  areaCode: AreaCode | "";
  status: DemandStatus | "";
  pageSize: PageSizeOption;
  hasActiveFilters: boolean;
  onSearchChange: (value: string) => void;
  onOwnerChange: (value: string) => void;
  onAreaCodeChange: (value: AreaCode | "") => void;
  onStatusChange: (value: DemandStatus | "") => void;
  onPageSizeChange: (value: PageSizeOption) => void;
  onClearFilters: () => void;
}

function isPageSizeOption(value: number): value is PageSizeOption {
  return value === 10 || value === 20 || value === 50;
}

export function DemandFiltersBar({
  search,
  owner,
  areaCode,
  status,
  pageSize,
  hasActiveFilters,
  onSearchChange,
  onOwnerChange,
  onAreaCodeChange,
  onStatusChange,
  onPageSizeChange,
  onClearFilters,
}: DemandFiltersBarProps) {
  const { data: peopleData, isLoading: isPeopleLoading } = usePeopleList();
  const peopleOptions = peopleData?.items ?? [];

  const handleAreaChange = (rawValue: string) => {
    if (rawValue === "") {
      onAreaCodeChange("");
      return;
    }

    const parsed = areaCodeSchema.safeParse(rawValue);
    if (parsed.success) {
      onAreaCodeChange(parsed.data);
    }
  };

  const handleStatusChange = (rawValue: string) => {
    if (rawValue === "") {
      onStatusChange("");
      return;
    }

    const parsed = demandStatusSchema.safeParse(rawValue);
    if (parsed.success) {
      onStatusChange(parsed.data);
    }
  };

  const handlePageSizeChange = (rawValue: string) => {
    const parsed = Number(rawValue);
    if (isPageSizeOption(parsed)) {
      onPageSizeChange(parsed);
    }
  };

  return (
    <div
      aria-label="Filtros de demandas"
      className="rounded-lg border border-border bg-card p-4 shadow-xs sm:p-5"
    >
      <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.45fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(6rem,0.75fr)]">
        <div className="space-y-1.5 sm:col-span-2 lg:col-span-1">
          <label
            htmlFor="demands-filter-search"
            className="block text-xs font-medium text-muted-foreground"
          >
            Busca geral
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#0F3D4C]"
              aria-hidden="true"
            />
            <Input
              id="demands-filter-search"
              type="search"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Buscar por projeto, objetivo, solicitante ou responsável..."
              className="pl-10"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="demands-filter-owner"
            className="block text-xs font-medium text-muted-foreground"
          >
            Responsável
          </label>
          <PersonCombobox
            id="demands-filter-owner"
            value={owner}
            onChange={onOwnerChange}
            options={peopleOptions}
            isLoading={isPeopleLoading}
            allowCreate={false}
            placeholder="Filtrar por responsável..."
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="demands-filter-area"
            className="block text-xs font-medium text-muted-foreground"
          >
            Área
          </label>
          <Select
            id="demands-filter-area"
            value={areaCode}
            onChange={(event) => handleAreaChange(event.target.value)}
          >
            <option value="">Todas as áreas</option>
            {AREA_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="demands-filter-status"
            className="block text-xs font-medium text-muted-foreground"
          >
            Status
          </label>
          <Select
            id="demands-filter-status"
            value={status}
            onChange={(event) => handleStatusChange(event.target.value)}
          >
            <option value="">Todos os status</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="demands-filter-page-size"
            className="block text-xs font-medium text-muted-foreground"
          >
            Por página
          </label>
          <Select
            id="demands-filter-page-size"
            value={String(pageSize)}
            onChange={(event) => handlePageSizeChange(event.target.value)}
          >
            {PAGE_SIZE_OPTIONS.map((option) => (
              <option key={option} value={String(option)}>
                {option}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {hasActiveFilters ? (
        <div className="mt-3.5 flex justify-end border-t border-border/70 pt-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClearFilters}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
            Limpar filtros
          </Button>
        </div>
      ) : null}
    </div>
  );
}
