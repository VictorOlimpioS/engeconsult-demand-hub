import { BarChart3 } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function InsightsPage() {
  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Insights e Governança
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Visão executiva de priorização, carga de responsáveis, risco de
          cronograma e anomalias de dados.
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <CardTitle>Painel Analítico do Portfólio</CardTitle>
            <CardDescription>
              Integração das visões analíticas prevista para a próxima etapa
              (US-12).
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-muted-foreground">
          Os indicadores e gráficos conectados às 4 VIEWs analíticas de
          governança (prioridade, carga de trabalho, risco de cronograma e
          anomalias do portfólio) serão integrados na US-12 diretamente a partir
          dos endpoints reais da API.
        </CardContent>
      </Card>
    </section>
  );
}

export default InsightsPage;
