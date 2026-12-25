import { AlertCircle, Inbox, RefreshCw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api-client";

export interface InsightSectionSkeletonProps {
  label?: string;
}

export function InsightSectionSkeleton({
  label = "Carregando indicadores da seção",
}: InsightSectionSkeletonProps) {
  return (
    <div
      className="grid grid-cols-1 gap-6 xl:grid-cols-12"
      aria-busy="true"
      aria-label={label}
    >
      <div className="space-y-3 xl:col-span-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-64 w-full rounded-md" />
      </div>
      <div className="space-y-3 xl:col-span-7">
        <Skeleton className="h-4 w-48" />
        <div className="space-y-2.5">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    </div>
  );
}

export interface InsightSectionEmptyProps {
  message?: string;
}

export function InsightSectionEmpty({
  message = "Nenhum registro encontrado para o filtro selecionado.",
}: InsightSectionEmptyProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-muted/30 px-6 py-10 text-center">
      <Inbox
        className="mb-2 h-6 w-6 text-muted-foreground"
        aria-hidden="true"
      />
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
  );
}

export interface InsightSectionErrorProps {
  error: Error;
  onRetry: () => void;
  title?: string;
}

export function InsightSectionError({
  error,
  onRetry,
  title = "Não foi possível carregar os indicadores",
}: InsightSectionErrorProps) {
  const safeMessage =
    error instanceof ApiError
      ? error.message
      : "Ocorreu uma falha ao consultar os dados analíticos. Tente novamente.";
  const requestId = error instanceof ApiError ? error.requestId : null;

  return (
    <Alert variant="destructive">
      <AlertCircle aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <p>{safeMessage}</p>
          {requestId ? (
            <p className="text-xs opacity-80">
              Código de rastreio:{" "}
              <span className="font-mono">{requestId}</span>
            </p>
          ) : null}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="w-fit shrink-0 border-destructive-border bg-card text-foreground hover:bg-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Tentar novamente
        </Button>
      </AlertDescription>
    </Alert>
  );
}
