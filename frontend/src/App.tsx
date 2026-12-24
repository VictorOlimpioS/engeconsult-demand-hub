import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function App() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="bg-header-dark text-header-dark-foreground border-b border-border/20">
        <div className="mx-auto flex h-14 max-w-5xl items-center px-6">
          <span className="text-sm font-semibold tracking-wide">
            Engeconsult Demand Hub
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">
        <Card>
          <CardHeader>
            <CardTitle>Engeconsult Demand Hub</CardTitle>
            <CardDescription>
              Fundacao do frontend inicializada.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Ambiente preparado para autenticacao e modulos de gestao de demandas.
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
