import { useEffect, useState } from "react";
import { AlertCircle, AlertTriangle, Loader2 } from "lucide-react";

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
import { useDeleteDemand } from "@/hooks/use-demands";
import { ApiError } from "@/lib/api-client";
import { AREA_LABELS, type DemandResponse } from "@/schemas/demand";

export interface DeleteDemandDialogProps {
  demand: DemandResponse | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (deletedDemand: DemandResponse) => void;
}

export function DeleteDemandDialog({
  demand,
  open,
  onOpenChange,
  onSuccess,
}: DeleteDemandDialogProps) {
  const deleteMutation = useDeleteDemand();
  const isPending = deleteMutation.isPending;
  const [deleteError, setDeleteError] = useState<ApiError | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    setDeleteError(null);
  }, [open, demand]);

  if (!demand) {
    return null;
  }

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isPending) {
      return;
    }

    onOpenChange(nextOpen);
  };

  const handleConfirmDelete = async () => {
    setDeleteError(null);

    try {
      await deleteMutation.mutateAsync(demand.id);
      onOpenChange(false);
      onSuccess(demand);
    } catch (error: unknown) {
      if (error instanceof ApiError) {
        setDeleteError(error);
      } else {
        setDeleteError(
          new ApiError({
            status: 0,
            code: "UNKNOWN_ERROR",
            message:
              "Não foi possível excluir a demanda. Tente novamente em instantes.",
          }),
        );
      }
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={handleDialogOpenChange}
      busy={isPending}
      className="max-w-lg"
    >
      <DialogHeader>
        <div className="flex items-center gap-2 text-destructive">
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <DialogTitle className="text-lg text-foreground">
            Excluir demanda
          </DialogTitle>
        </div>
        <DialogDescription>
          Confirme a remoção permanente deste registro do portfólio.
        </DialogDescription>
      </DialogHeader>

      <DialogContent className="space-y-4">
        {deleteError ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertTitle>Não foi possível excluir a demanda</AlertTitle>
            <AlertDescription className="space-y-1">
              <p>{deleteError.message}</p>
              {deleteError.requestId ? (
                <p className="text-xs text-destructive/80">
                  Identificador da requisição:{" "}
                  <span className="font-mono">{deleteError.requestId}</span>
                </p>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : null}

        <p className="text-sm leading-relaxed text-foreground">
          Você está prestes a excluir permanentemente a demanda abaixo. Esta
          ação não pode ser desfeita.
        </p>

        <dl className="space-y-2.5 rounded-lg border border-border bg-muted/35 p-4 text-sm">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">
              Projeto
            </dt>
            <dd className="mt-0.5 font-semibold text-foreground">
              {demand.project_name}
            </dd>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Área
              </dt>
              <dd className="mt-0.5 text-foreground">
                {AREA_LABELS[demand.area_code]}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-muted-foreground">
                Responsável
              </dt>
              <dd className="mt-0.5 text-foreground">{demand.owner_name}</dd>
            </div>
          </div>
        </dl>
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
        <Button
          type="button"
          variant="destructive"
          onClick={() => {
            void handleConfirmDelete();
          }}
          disabled={isPending}
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Excluindo...
            </>
          ) : (
            "Excluir demanda"
          )}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
