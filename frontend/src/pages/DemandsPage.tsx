import { ClipboardList } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/contexts/auth-context";

export function DemandsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Demandas de TI
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Gestao centralizada do portfolio de demandas, priorizacao e
            acompanhamento operacional.
          </p>
        </div>

        {user ? (
          <Badge variant={isAdmin ? "default" : "secondary"}>
            {isAdmin ? "Administrador" : "Somente leitura"}
          </Badge>
        ) : null}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
            <ClipboardList className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <CardTitle>Modulo de Gestao de Demandas</CardTitle>
            <CardDescription>
              Integracao operacional prevista para a proxima etapa (US-11).
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-muted-foreground">
          A listagem paginada de demandas reais da API, os filtros por area,
          status e busca textual, bem como os formularios de criacao, edicao e
          remocao com controle de acesso por perfil serao integrados na US-11.
        </CardContent>
      </Card>
    </section>
  );
}
