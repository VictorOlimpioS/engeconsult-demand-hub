import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  EFFORT_LABELS,
  IMPACT_LABELS,
  STATUS_LABELS,
  URGENCY_LABELS,
  type DemandResponse,
} from "@/schemas/demand";
import {
  EFFORT_BADGE_VARIANT,
  IMPACT_BADGE_VARIANT,
  STATUS_BADGE_VARIANT,
  URGENCY_BADGE_VARIANT,
  clampProgressPct,
  formatAuditDateTimePtBr,
  formatEstimatedDaysFull,
  formatIsoDatePtBr,
  formatPriorityScore,
  formatProgressPct,
} from "./demand-presentation";

export interface DemandDetailDialogProps {
  demand: DemandResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface DetailFieldProps {
  label: string;
  value: ReactNode;
  tabular?: boolean;
}

function DetailField({ label, value, tabular = false }: DetailFieldProps) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd
        className={
          tabular
            ? "text-sm text-foreground tabular-nums"
            : "text-sm text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}

export function DemandDetailDialog({
  demand,
  open,
  onOpenChange,
}: DemandDetailDialogProps) {
  if (!demand) {
    return null;
  }

  const clampedProgress = clampProgressPct(demand.progress_pct);

  return (
    <Dialog open={open} onOpenChange={onOpenChange} className="max-w-3xl">
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{demand.area_name}</Badge>
          <Badge variant={STATUS_BADGE_VARIANT[demand.status]}>
            {STATUS_LABELS[demand.status]}
          </Badge>
          {demand.external_item_code !== null ? (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Item #{demand.external_item_code}
            </span>
          ) : null}
        </div>
        <DialogTitle className="mt-1 text-lg">{demand.project_name}</DialogTitle>
        <DialogDescription>
          Visualização detalhada dos atributos, priorização e auditoria da
          demanda.
        </DialogDescription>
      </DialogHeader>

      <DialogContent className="space-y-6">
        <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/35 p-4 sm:grid-cols-3">
          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Pontuação de prioridade
            </p>
            <p className="text-xl font-semibold text-primary tabular-nums">
              {formatPriorityScore(demand.priority_score)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Calculada pelo servidor
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-muted-foreground">
              Progresso
            </p>
            <p className="text-xl font-semibold text-foreground tabular-nums">
              {formatProgressPct(demand.progress_pct)}
            </p>
            <div
              className="h-1.5 w-full max-w-36 overflow-hidden rounded-full bg-muted"
              aria-hidden="true"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${clampedProgress}%` }}
              />
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              Prazo estimado
            </p>
            <p className="text-xl font-semibold text-foreground tabular-nums">
              {formatEstimatedDaysFull(demand.estimated_days)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              Dedicação exclusiva:{" "}
              {demand.requires_exclusive_dedication ? "Sim" : "Não"}
            </p>
          </div>
        </div>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Objetivo
          </h3>
          <p className="rounded-md border border-border bg-card p-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
            {demand.objective}
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Responsabilidade e classificação
          </h3>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <DetailField label="Solicitante" value={demand.requester_name} />
            <DetailField label="Responsável" value={demand.owner_name} />
            <DetailField label="Área" value={demand.area_name} />
            <DetailField
              label="Impacto"
              value={
                <Badge variant={IMPACT_BADGE_VARIANT[demand.impact]}>
                  {IMPACT_LABELS[demand.impact]}
                </Badge>
              }
            />
            <DetailField
              label="Urgência"
              value={
                <Badge variant={URGENCY_BADGE_VARIANT[demand.urgency]}>
                  {URGENCY_LABELS[demand.urgency]}
                </Badge>
              }
            />
            <DetailField
              label="Esforço"
              value={
                <Badge variant={EFFORT_BADGE_VARIANT[demand.effort]}>
                  {EFFORT_LABELS[demand.effort]}
                </Badge>
              }
            />
            <DetailField
              label="Dedicação exclusiva"
              value={demand.requires_exclusive_dedication ? "Sim" : "Não"}
            />
            <DetailField
              label="Data de início"
              value={formatIsoDatePtBr(demand.start_date)}
              tabular
            />
            <DetailField
              label="Data final"
              value={
                demand.end_date
                  ? formatIsoDatePtBr(demand.end_date)
                  : "Sem data final cadastrada"
              }
              tabular
            />
          </dl>
        </section>

        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Observações
          </h3>
          <p className="rounded-md border border-border bg-card p-3 text-sm leading-relaxed whitespace-pre-wrap break-words text-foreground">
            {demand.observation ?? "Sem observações"}
          </p>
        </section>

        <section className="border-t border-border pt-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Auditoria
          </h3>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <DetailField
              label="Criado em"
              value={formatAuditDateTimePtBr(demand.created_at)}
              tabular
            />
            <DetailField
              label="Última atualização"
              value={formatAuditDateTimePtBr(demand.updated_at)}
              tabular
            />
          </dl>
        </section>
      </DialogContent>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onOpenChange(false)}
        >
          Fechar
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
