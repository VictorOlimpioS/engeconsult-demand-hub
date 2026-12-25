import { useEffect, useId, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { Controller, useForm, type DefaultValues } from "react-hook-form";

import { PersonCombobox } from "@/components/demands/PersonCombobox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCreateDemand, useUpdateDemand } from "@/hooks/use-demands";
import { usePeopleList } from "@/hooks/use-people";
import { ApiError } from "@/lib/api-client";
import {
  AREA_OPTIONS,
  EFFORT_OPTIONS,
  IMPACT_OPTIONS,
  STATUS_OPTIONS,
  URGENCY_OPTIONS,
  demandFormSchema,
  toDemandWritePayload,
  type DemandFormValues,
  type DemandResponse,
} from "@/schemas/demand";

export type DemandFormMode = "create" | "edit";

export interface DemandFormDialogProps {
  open: boolean;
  demand: DemandResponse | null;
  onOpenChange: (open: boolean) => void;
  onSuccess: (savedDemand: DemandResponse, mode: DemandFormMode) => void;
}

function getTodayLocalIsoDate(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function RequiredMark() {
  return (
    <span className="ml-0.5 font-semibold text-rose-600" aria-hidden="true">
      *
    </span>
  );
}

function buildInitialValues(
  demand: DemandResponse | null,
): DefaultValues<DemandFormValues> {
  if (!demand) {
    return {
      project_name: "",
      objective: "",
      area_code: "TI",
      status: "PLANNING",
      requester_name: "",
      owner_name: "",
      impact: "MEDIUM",
      urgency: "MEDIUM",
      effort: "MEDIUM",
      estimated_days: undefined,
      progress_pct: 0,
      start_date: getTodayLocalIsoDate(),
      end_date: "",
      external_item_code: "",
      requires_exclusive_dedication: false,
      observation: "",
    };
  }

  return {
    project_name: demand.project_name,
    objective: demand.objective,
    area_code: demand.area_code,
    status: demand.status,
    requester_name: demand.requester_name,
    owner_name: demand.owner_name,
    impact: demand.impact,
    urgency: demand.urgency,
    effort: demand.effort,
    estimated_days: demand.estimated_days,
    progress_pct: demand.progress_pct,
    start_date: demand.start_date,
    end_date: demand.end_date ?? "",
    external_item_code:
      demand.external_item_code !== null
        ? String(demand.external_item_code)
        : "",
    requires_exclusive_dedication: demand.requires_exclusive_dedication,
    observation: demand.observation ?? "",
  };
}

export function DemandFormDialog({
  open,
  demand,
  onOpenChange,
  onSuccess,
}: DemandFormDialogProps) {
  const mode: DemandFormMode = demand === null ? "create" : "edit";
  const formIdPrefix = useId();
  const errorAlertRef = useRef<HTMLDivElement | null>(null);
  const [submitError, setSubmitError] = useState<ApiError | null>(null);

  const createMutation = useCreateDemand();
  const updateMutation = useUpdateDemand();
  const { data: peopleData, isLoading: isPeopleLoading } = usePeopleList();
  const peopleOptions = peopleData?.items ?? [];
  const isPending = createMutation.isPending || updateMutation.isPending;

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DemandFormValues>({
    resolver: zodResolver(demandFormSchema),
    defaultValues: buildInitialValues(demand),
  });

  useEffect(() => {
    if (!open) {
      return;
    }

    reset(buildInitialValues(demand));
    setSubmitError(null);
  }, [open, demand, reset]);

  useEffect(() => {
    if (submitError) {
      errorAlertRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [submitError]);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isPending) {
      return;
    }

    onOpenChange(nextOpen);
  };

  const onValidSubmit = async (values: DemandFormValues) => {
    setSubmitError(null);
    const payload = toDemandWritePayload(values);

    try {
      const savedDemand =
        demand === null
          ? await createMutation.mutateAsync(payload)
          : await updateMutation.mutateAsync({
              id: demand.id,
              payload,
            });

      onOpenChange(false);
      onSuccess(savedDemand, mode);
    } catch (error: unknown) {
      if (error instanceof ApiError) {
        setSubmitError(error);
      } else {
        setSubmitError(
          new ApiError({
            status: 0,
            code: "UNKNOWN_ERROR",
            message:
              "Não foi possível salvar a demanda. Tente novamente em instantes.",
          }),
        );
      }
    }
  };

  const fieldId = (name: keyof DemandFormValues) => `${formIdPrefix}-${name}`;
  const errorId = (name: keyof DemandFormValues) =>
    `${formIdPrefix}-${name}-error`;

  return (
    <Dialog
      open={open}
      onOpenChange={handleDialogOpenChange}
      busy={isPending}
      className="max-w-3xl"
    >
      <DialogHeader>
        <DialogTitle className="text-lg">
          {mode === "create" ? "Nova demanda" : "Editar demanda"}
        </DialogTitle>
        <DialogDescription>
          {mode === "create" ? (
            <>
              Preencha os dados da demanda de TI. Campos marcados com
              <RequiredMark /> são obrigatórios.
            </>
          ) : (
            "Atualize os dados da demanda selecionada. As alterações recalculam a pontuação de prioridade no servidor."
          )}
        </DialogDescription>
      </DialogHeader>

      <form
        noValidate
        aria-busy={isPending}
        onSubmit={(event) => {
          void handleSubmit(onValidSubmit)(event);
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <DialogContent className="space-y-4">
          {submitError ? (
            <div ref={errorAlertRef}>
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertTitle>
                  {submitError.code === "DEMAND_CONFLICT"
                    ? "Conflito ao salvar demanda"
                    : "Não foi possível salvar a demanda"}
                </AlertTitle>
                <AlertDescription className="space-y-1">
                  <p>{submitError.message}</p>
                  {submitError.requestId ? (
                    <p className="text-xs text-destructive/80">
                      Identificador da requisição:{" "}
                      <span className="font-mono">{submitError.requestId}</span>
                    </p>
                  ) : null}
                </AlertDescription>
              </Alert>
            </div>
          ) : null}

          <div className="flex items-start gap-2.5 rounded-md border border-info-border bg-info-subtle px-3.5 py-2.5 text-xs text-info">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">
              A pontuação de prioridade é calculada automaticamente no servidor
              a partir de impacto, urgência e esforço.
            </p>
          </div>

          <fieldset disabled={isPending} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor={fieldId("project_name")}>
                  Projeto
                  <RequiredMark />
                </Label>
                <Input
                  id={fieldId("project_name")}
                  type="text"
                  maxLength={255}
                  placeholder="Ex.: Migração do portal corporativo"
                  aria-invalid={Boolean(errors.project_name)}
                  aria-describedby={
                    errors.project_name ? errorId("project_name") : undefined
                  }
                  {...register("project_name")}
                />
                {errors.project_name ? (
                  <p
                    id={errorId("project_name")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.project_name.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor={fieldId("objective")}>
                  Objetivo
                  <RequiredMark />
                </Label>
                <Textarea
                  id={fieldId("objective")}
                  rows={3}
                  maxLength={1000}
                  placeholder="Descreva o escopo e o resultado esperado da demanda"
                  aria-invalid={Boolean(errors.objective)}
                  aria-describedby={
                    errors.objective ? errorId("objective") : undefined
                  }
                  {...register("objective")}
                />
                {errors.objective ? (
                  <p
                    id={errorId("objective")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.objective.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("area_code")}>
                  Área
                  <RequiredMark />
                </Label>
                <Select
                  id={fieldId("area_code")}
                  aria-invalid={Boolean(errors.area_code)}
                  aria-describedby={
                    errors.area_code ? errorId("area_code") : undefined
                  }
                  {...register("area_code")}
                >
                  {AREA_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {errors.area_code ? (
                  <p
                    id={errorId("area_code")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.area_code.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("status")}>
                  Status
                  <RequiredMark />
                </Label>
                <Select
                  id={fieldId("status")}
                  aria-invalid={Boolean(errors.status)}
                  aria-describedby={
                    errors.status ? errorId("status") : undefined
                  }
                  {...register("status")}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {errors.status ? (
                  <p
                    id={errorId("status")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.status.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("requester_name")}>
                  Solicitante
                  <RequiredMark />
                </Label>
                <Controller
                  name="requester_name"
                  control={control}
                  render={({ field }) => (
                    <PersonCombobox
                      id={fieldId("requester_name")}
                      name={field.name}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      options={peopleOptions}
                      isLoading={isPeopleLoading}
                      allowCreate
                      disabled={isPending}
                      maxLength={200}
                      placeholder="Selecione ou digite o nome do solicitante"
                      ariaInvalid={Boolean(errors.requester_name)}
                      ariaDescribedBy={
                        errors.requester_name
                          ? errorId("requester_name")
                          : undefined
                      }
                    />
                  )}
                />
                {errors.requester_name ? (
                  <p
                    id={errorId("requester_name")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.requester_name.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("owner_name")}>
                  Responsável
                  <RequiredMark />
                </Label>
                <Controller
                  name="owner_name"
                  control={control}
                  render={({ field }) => (
                    <PersonCombobox
                      id={fieldId("owner_name")}
                      name={field.name}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                      options={peopleOptions}
                      isLoading={isPeopleLoading}
                      allowCreate
                      disabled={isPending}
                      maxLength={200}
                      placeholder="Selecione ou digite o nome do responsável"
                      ariaInvalid={Boolean(errors.owner_name)}
                      ariaDescribedBy={
                        errors.owner_name ? errorId("owner_name") : undefined
                      }
                    />
                  )}
                />
                {errors.owner_name ? (
                  <p
                    id={errorId("owner_name")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.owner_name.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("impact")}>
                  Impacto
                  <RequiredMark />
                </Label>
                <Select
                  id={fieldId("impact")}
                  aria-invalid={Boolean(errors.impact)}
                  aria-describedby={
                    errors.impact ? errorId("impact") : undefined
                  }
                  {...register("impact")}
                >
                  {IMPACT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {errors.impact ? (
                  <p
                    id={errorId("impact")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.impact.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("urgency")}>
                  Urgência
                  <RequiredMark />
                </Label>
                <Select
                  id={fieldId("urgency")}
                  aria-invalid={Boolean(errors.urgency)}
                  aria-describedby={
                    errors.urgency ? errorId("urgency") : undefined
                  }
                  {...register("urgency")}
                >
                  {URGENCY_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {errors.urgency ? (
                  <p
                    id={errorId("urgency")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.urgency.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("effort")}>
                  Esforço
                  <RequiredMark />
                </Label>
                <Select
                  id={fieldId("effort")}
                  aria-invalid={Boolean(errors.effort)}
                  aria-describedby={
                    errors.effort ? errorId("effort") : undefined
                  }
                  {...register("effort")}
                >
                  {EFFORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                {errors.effort ? (
                  <p
                    id={errorId("effort")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.effort.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("estimated_days")}>
                  Prazo estimado (dias)
                  <RequiredMark />
                </Label>
                <Input
                  id={fieldId("estimated_days")}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  placeholder="Ex.: 15"
                  aria-invalid={Boolean(errors.estimated_days)}
                  aria-describedby={
                    errors.estimated_days
                      ? errorId("estimated_days")
                      : undefined
                  }
                  {...register("estimated_days", { valueAsNumber: true })}
                />
                {errors.estimated_days ? (
                  <p
                    id={errorId("estimated_days")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.estimated_days.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("progress_pct")}>
                  Progresso (%)
                  <RequiredMark />
                </Label>
                <Input
                  id={fieldId("progress_pct")}
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0 a 100"
                  aria-invalid={Boolean(errors.progress_pct)}
                  aria-describedby={
                    errors.progress_pct ? errorId("progress_pct") : undefined
                  }
                  {...register("progress_pct", { valueAsNumber: true })}
                />
                {errors.progress_pct ? (
                  <p
                    id={errorId("progress_pct")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.progress_pct.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("external_item_code")}>
                  Código externo do item (opcional)
                </Label>
                <Input
                  id={fieldId("external_item_code")}
                  type="text"
                  inputMode="numeric"
                  placeholder="Ex.: 35"
                  aria-invalid={Boolean(errors.external_item_code)}
                  aria-describedby={
                    errors.external_item_code
                      ? errorId("external_item_code")
                      : undefined
                  }
                  {...register("external_item_code")}
                />
                {errors.external_item_code ? (
                  <p
                    id={errorId("external_item_code")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.external_item_code.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("start_date")}>
                  Data de início
                  <RequiredMark />
                </Label>
                <Input
                  id={fieldId("start_date")}
                  type="date"
                  aria-invalid={Boolean(errors.start_date)}
                  aria-describedby={
                    errors.start_date ? errorId("start_date") : undefined
                  }
                  {...register("start_date")}
                />
                {errors.start_date ? (
                  <p
                    id={errorId("start_date")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.start_date.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={fieldId("end_date")}>
                  Data final (opcional)
                </Label>
                <Input
                  id={fieldId("end_date")}
                  type="date"
                  aria-invalid={Boolean(errors.end_date)}
                  aria-describedby={
                    errors.end_date ? errorId("end_date") : undefined
                  }
                  {...register("end_date")}
                />
                {errors.end_date ? (
                  <p
                    id={errorId("end_date")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.end_date.message}
                  </p>
                ) : null}
              </div>

              <div className="md:col-span-2">
                <div className="flex items-start gap-2.5 rounded-md border border-border bg-muted/30 px-3.5 py-3">
                  <input
                    id={fieldId("requires_exclusive_dedication")}
                    type="checkbox"
                    className="mt-0.5 size-4 rounded border-input accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                    {...register("requires_exclusive_dedication")}
                  />
                  <div className="space-y-0.5">
                    <Label
                      htmlFor={fieldId("requires_exclusive_dedication")}
                      className="cursor-pointer"
                    >
                      Exige dedicação exclusiva
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      Marque caso o responsável precise atuar exclusivamente
                      nesta demanda durante o período ativo.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor={fieldId("observation")}>
                  Observações (opcional)
                </Label>
                <Textarea
                  id={fieldId("observation")}
                  rows={3}
                  placeholder="Dependências, bloqueios ou informações complementares"
                  aria-invalid={Boolean(errors.observation)}
                  aria-describedby={
                    errors.observation ? errorId("observation") : undefined
                  }
                  {...register("observation")}
                />
                {errors.observation ? (
                  <p
                    id={errorId("observation")}
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.observation.message}
                  </p>
                ) : null}
              </div>
            </div>
          </fieldset>
        </DialogContent>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleDialogOpenChange(false)}
            disabled={isPending}
          >
            Cancelar
          </Button>
          <Button type="submit" disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Salvando...
              </>
            ) : mode === "create" ? (
              "Criar demanda"
            ) : (
              "Salvar alterações"
            )}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
