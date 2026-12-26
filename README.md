# Engeconsult Demand Hub

Aplicação full-stack para substituir controles manuais de demandas de TI em planilhas inconsistentes por um fluxo confiável de ingestão idempotente, operação diária com RBAC e camada analítica pronta para BI.

A stack reúne **FastAPI** (Python 3.12), **PostgreSQL 16**, **React + TypeScript** (Vite, Tailwind CSS e shadcn/ui), **Nginx** como reverse proxy, **Docker Compose** e **GitHub Actions** para CI.

## Demonstração e Guia Rápido de Uso

O vídeo abaixo (~57s) foi gravado por uma rotina automatizada em **Playwright** sobre o ambiente Docker local e funciona tanto como demonstração quanto como **guia prático de uso** da plataforma. O tour percorre login, a diferença entre `admin` e `viewer`, filtros combinados, a aba `Insights` com correção inline recalculando os indicadores sem F5, drill-down, modal de detalhes e responsividade em Tablet (`768px`) e Mobile (`390px`).

https://github.com/user-attachments/assets/2f8de81f-2028-4bf7-bfaa-d1e0e444a397

Para o roteiro passo a passo de validação manual e os prints em Desktop, Tablet e Mobile, consulte [docs/walkthrough.md](docs/walkthrough.md).

## Visão Geral da Arquitetura

### Fluxo Macro

```mermaid
flowchart LR
    browser["Navegador (React + TypeScript)"]
    cli["CLI de Ingestão (--source file / --source web)"]
    bi["Power BI / DBeaver"]

    subgraph compose["Docker Compose"]
        nginx["Nginx (frontend:80)"]
        api["FastAPI (backend:8000)"]
        subgraph pg["PostgreSQL 16 (db:5432)"]
            pub["Schema public (6 tabelas 3FN)"]
            anl["Schema analytics (4 VIEWs BI)"]
        end
    end

    browser -->|"HTTP :80 (SPA)"| nginx
    nginx -->|"/api/* e /health"| api
    api -->|"SQLAlchemy + Alembic"| pub
    api -->|"Leitura /api/v1/insights/*"| anl
    cli -->|"Saneamento + UPSERT / Quarentena"| pub
    pub -.->|"areas, people, demands (sem users)"| anl
    bi -->|"SQL direto :5432 (somente analytics)"| anl
```

### Modelo Relacional (3FN) e Fronteira Analítica

```mermaid
erDiagram
    users {
        uuid id PK
        varchar username UK
        varchar password_hash
        varchar role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    areas {
        serial id PK
        varchar code UK
        varchar name
        timestamptz created_at
    }

    people {
        serial id PK
        varchar full_name UK
        timestamptz created_at
    }

    demands {
        uuid id PK
        int external_item_code UK
        char64 source_hash
        varchar project_name
        varchar objective
        int area_id FK
        int requester_id FK
        int owner_id FK
        varchar status
        varchar impact
        varchar urgency
        varchar effort
        numeric priority_score
        boolean requires_exclusive_dedication
        int estimated_days
        date start_date
        date end_date
        numeric progress_pct
        text observation
        timestamptz created_at
        timestamptz updated_at
        uuid created_by FK
        uuid updated_by FK
    }

    ingestion_runs {
        uuid id PK
        varchar source_name
        char64 file_hash
        int rows_read
        int rows_inserted
        int rows_updated
        int rows_unchanged
        int rows_rejected
        varchar status
        timestamptz executed_at
        uuid executed_by FK
    }

    ingestion_errors {
        serial id PK
        uuid run_id FK
        int row_number
        jsonb raw_payload
        text error_reason
        timestamptz created_at
    }

    analytics_views {
        view vw_priority_and_portfolio_ranking
        view vw_workload_by_owner_and_area
        view vw_schedule_and_delivery_risk
        view vw_data_quality_and_anomalies
    }

    areas ||--o{ demands : "area_id"
    people ||--o{ demands : "requester_id"
    people ||--o{ demands : "owner_id"
    users |o--o{ demands : "created_by / updated_by"
    users |o--o{ ingestion_runs : "executed_by"
    ingestion_runs ||--o{ ingestion_errors : "run_id"

    areas ||..o{ analytics_views : "leitura BI"
    people ||..o{ analytics_views : "leitura BI"
    demands ||..o{ analytics_views : "leitura BI"
```

As 4 `VIEW`s do schema `analytics` leem exclusivamente `public.areas`, `public.people` e `public.demands` — nunca há referência a `public.users`.

Para os recortes detalhados de Infraestrutura, Backend e Frontend em Mermaid, veja [docs/architecture-deep-dive.md](docs/architecture-deep-dive.md).

## Como Rodar Localmente

### Pré-requisitos

- Docker com Docker Compose v2 (`docker compose`).
- Opcional: Node.js 20+ e npm apenas se quiser executar os checks de frontend fora do container.

### Subindo a stack

1. Copie o arquivo de exemplo para criar o `.env` local (no Windows PowerShell, use `Copy-Item .env.example .env`):

```bash
cp .env.example .env
```

2. Suba os três serviços (`db`, `backend` e `frontend`):

```bash
docker compose up --build -d
```

Ao iniciar, o container `backend` aguarda o PostgreSQL ficar saudável, executa automaticamente as migrations (`alembic upgrade head`) e aplica o seed idempotente (`python -m app.db.seed`, criando as 5 áreas canônicas e os usuários `admin` e `viewer`) antes de subir a API.

3. Confirme que os containers estão saudáveis:

```bash
docker compose ps
curl http://localhost/health
```

### Endereços locais

| Serviço | Endereço | Observação |
| --- | --- | --- |
| Aplicação Web (Nginx + `/api/*`) | `http://localhost` | Porta padrão `80` (`FRONTEND_PORT`) |
| Healthcheck | `http://localhost/health` | Proxy via Nginx (ou `http://localhost:8000/health` direto no backend) |
| PostgreSQL 16 (BI / SQL) | `localhost:5432` | Banco `engeconsult_demands`, usuário `engeconsult_user` (conforme `.env`) |

### Credenciais locais de teste (seed)

Valores padrão definidos em [.env.example](.env.example) e aplicados no seed inicial do ambiente local:

| Perfil | Usuário | Senha padrão local | Permissões |
| --- | --- | --- | --- |
| `admin` | `admin` | `troque-esta-senha-admin-local` | Leitura, criação, edição, exclusão e correção inline de anomalias |
| `viewer` | `viewer` | `troque-esta-senha-viewer-local` | Somente leitura, filtros, drill-down e exportação CSV |

Caso altere `SEED_ADMIN_PASSWORD` ou `SEED_VIEWER_PASSWORD` no `.env` antes da primeira subida, o seed utilizará os valores informados.

### Carga da planilha via CLI e prova de idempotência

Para ingerir a planilha local sem nunca versionar arquivos `.xlsx` no repositório, copie o arquivo para dentro do container `backend` e execute a CLI:

```bash
docker compose cp <caminho-do-arquivo.xlsx> backend:/tmp/download.xlsx
docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx
```

Para executar o modo bônus de extração autenticada direto do portal web, preencha `PORTAL_BASE_URL`, `PORTAL_USERNAME` e `PORTAL_PASSWORD` no seu `.env` local (sem versionar credenciais reais) e rode:

```bash
docker compose exec -T backend python -m app.ingestion.cli --source web
```

Rodar o mesmo comando de ingestão duas vezes seguidas comprova a idempotência na prática: em um banco recém-inicializado, a 1ª execução registra `30 inserted` (`rows_inserted: 30`, `rows_unchanged: 0`) e a 2ª retorna `30 unchanged` (`rows_inserted: 0`, `rows_unchanged: 30`), sem duplicar demandas nem tocar no `updated_at`.

## Camada Analítica (BI / Power BI)

O PostgreSQL 16 fica exposto em `localhost:5432` para conexão direta de ferramentas como Power BI ou DBeaver, usando o banco `engeconsult_demands` e as credenciais definidas no `.env` local. Ao conectar, selecione apenas o schema `analytics`:

- `analytics.vw_priority_and_portfolio_ranking`: organiza o portfólio em faixas de prioridade (P1 a P4) e ranqueia apenas as demandas ativas.
- `analytics.vw_workload_by_owner_and_area`: mostra a carga por responsável e área, sinalizando conflitos de dedicação exclusiva mesmo entre áreas diferentes.
- `analytics.vw_schedule_and_delivery_risk`: classifica situação de prazo, dias de atraso e desvio entre duração real e prazo estimado.
- `analytics.vw_data_quality_and_anomalies`: expõe 5 tipos de inconsistências de processo e gera um resumo legível dos alertas para auditoria.

Por contrato, o schema `analytics` é totalmente isolado de `public.users`: nenhuma `VIEW` consulta contas, perfis ou hashes de senha.

## Testes Automatizados e CI

A suíte conta com **282 testes automatizados** (240 no backend + 42 no frontend), cobrindo no backend as 7 regras de saneamento, idempotência em duas rodadas, quarentena de linhas inválidas, autenticação/RBAC (`401`/`403`), CRUD completo e as 4 `VIEW`s em PostgreSQL 16, e no frontend as agregações dos gráficos sem dupla contagem, exportação CSV sanitizada, visibilidade por perfil e formulários.

Backend (com os containers `db` e `backend` em execução):

```bash
docker compose exec -T backend ruff check .
docker compose exec -T backend alembic check
docker compose exec -T backend pytest -v
```

Frontend:

```bash
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run test
npm --prefix frontend run build
```

Todos esses checks rodam automaticamente a cada push e Pull Request no workflow de CI em [.github/workflows/ci.yml](.github/workflows/ci.yml).

## Processo de Desenvolvimento e Engenharia com IA

- **Planejamento e GitHub Projects antes do código:** antes de escrever a primeira linha, fiz a auditoria real da planilha para mapear inconsistências, fechei o desenho da arquitetura (modelagem em 3FN, schema `analytics` isolado e regras de segurança/LGPD) e quebrei o escopo em histórias de usuário no GitHub Projects — com prioridades, camadas, estimativas e critérios de aceite objetivos. Ter esses critérios bem fechados sustentou um fluxo linear de execução (branch curta por história, commits pequenos e PR com evidências reais) e alimentou diretamente os prompts sem deixar o agente improvisar escopo.
- **Project Harness no repositório:** montei a governança dentro do próprio código com [AGENTS.md](AGENTS.md) (mapa enxuto de comandos verificados, convenções e limites `Always / Ask first / Never`), base de conhecimento sob demanda em [INDEX.md](INDEX.md) e na pasta `knowledge/` (arquitetura, contratos, runbook e glossário) e trava determinística em [.githooks/pre-commit](.githooks/pre-commit) bloqueando commit direto na `main`, `.env`, planilhas `.xlsx` e bibliotecas proibidas como `passlib`.
- **Entrega incremental em fatias com workflows:** cada história foi executada em fatias pequenas e verificáveis com apoio dos workflows em `.agent/workflows/` (`/build-story`, `/verify-story` e `/review-security-lgpd`), mantendo leitura enxuta de contexto, escopo fechado por PR e validação ao vivo antes de avançar para a próxima história.

## Documentação Técnica e Evidências

Os arquivos abaixo concentram o detalhamento técnico, as decisões de arquitetura e as evidências práticas produzidas ao longo do projeto:

| Documento | O que você encontra lá |
| --- | --- |
| [docs/walkthrough.md](docs/walkthrough.md) | Vídeo guia de uso gravado via Playwright, roteiro de validação manual e prints em Desktop, Tablet e Mobile. |
| [docs/architecture-deep-dive.md](docs/architecture-deep-dive.md) | Recortes detalhados da arquitetura em Mermaid: Infra/Docker/Nginx, Backend/Pipeline e Frontend/React. |
| [docs/adrs/001-3fn-modeling-and-idempotent-ingestion.md](docs/adrs/001-3fn-modeling-and-idempotent-ingestion.md) | ADR-001: Modelagem relacional em 3FN (`people` única, `VARCHAR` + `CHECK`) e ingestão idempotente com quarentena. |
| [docs/adrs/002-isolated-analytics-views-layer.md](docs/adrs/002-isolated-analytics-views-layer.md) | ADR-002: Camada analítica isolada em 4 `VIEW`s SQL no schema `analytics` sem acesso a `public.users`. |
| [docs/adrs/003-security-jwt-argon2id-rbac-lgpd.md](docs/adrs/003-security-jwt-argon2id-rbac-lgpd.md) | ADR-003: Segurança com Argon2id (`pwdlib[argon2]`), JWT (`PyJWT`), RBAC server-side e proteção LGPD. |
| [docs/adrs/004-docker-nginx-topology-and-production-scale.md](docs/adrs/004-docker-nginx-topology-and-production-scale.md) | ADR-004: Topologia Docker Compose + Nginx na mesma origem e evolução para alta escala e multi-tenant. |
| [docs/ai-review-log.md](docs/ai-review-log.md) | Registro real de sugestões de IA barradas na revisão cruzada e corrigidas com evidências. |
| [AGENTS.md](AGENTS.md) e [INDEX.md](INDEX.md) | Estrutura do Project Harness e índice da base de conhecimento sob demanda em `knowledge/` ([arquitetura](knowledge/architecture/overview.md), [contratos](knowledge/contracts/api-and-views.md), [runbook](knowledge/runbook/how-to-run.md) e [glossário](knowledge/glossary/terms.md)). |

## Documentação de Raciocínio

### 1. Saneamento, Modelagem e Idempotência
A planilha original tinha os problemas típicos de controle manual: a mesma área escrita de vários jeitos (`TI`, `ti`, `T.I`, `t.i.c`), grafias diferentes de "Sim/Não", prazos misturados com texto ("10 dias"), percentuais fora de padrão, datas finais preenchidas com "SEM DATA FINAL CADASTRADA" e a coluna de prioridade inteira zerada. Em vez de jogar essa sujeira para o banco, isolei toda a limpeza numa etapa pura antes da gravação, unificando as áreas em 5 padrões, convertendo textos soltos para tipos reais (trocando a frase sentinela por campo vazio) e calculando uma nota determinística de prioridade a partir de Impacto, Urgência e Esforço. No banco, modelei em 3FN separando contas de acesso, áreas, uma tabela única de pessoas — porque a mesma pessoa aparece como solicitante e como responsável — e as demandas com regras de integridade e histórico de autoria, além de tabelas de controle para registrar cada carga e mandar linhas quebradas para quarentena sem derrubar o resto do lote. Para evitar duplicações em reimportações, cada linha limpa gera uma impressão digital (hash SHA-256) e entra por atualização condicional usando o código do item: se o registro mudou, atualiza; se veio igual, é ignorado sem mexer na data da última atualização.

### 2. Insights (`VIEW`s SQL)
Criei 4 `VIEW`s em um schema `analytics` separado, sem nenhum vínculo com a tabela de usuários, para que tanto ferramentas de BI conectadas ao banco quanto a aba de Insights da aplicação consumam exatamente a mesma fonte de verdade:

- **`vw_priority_and_portfolio_ranking`:** resolve a prioridade zerada da planilha aproveitando a nota calculada no sistema para classificar o portfólio em 4 faixas (P1 a P4). Além de trazer o contexto médio de cada projeto, ela ranqueia apenas as demandas ativas em um grupo separado, evitando que itens já concluídos com nota alta ocupem o topo da fila aberta.
- **`vw_workload_by_owner_and_area`:** mede o volume de demandas (ativas, concluídas, canceladas e críticas) e os dias estimados por responsável e área. O diferencial está na detecção de conflito de dedicação exclusiva: o cálculo olha o total de demandas exclusivas ativas da pessoa como um todo, flagrando sobrecarga física mesmo quando essas demandas estão espalhadas em áreas diferentes.
- **`vw_schedule_and_delivery_risk`:** classifica cada demanda em 6 faixas claras de situação (concluída, cancelada, sem data final, atrasada, vence em 7 dias ou no prazo), calcula os dias de atraso e compara o tempo real de calendário com o prazo estimado, deixando visível o descolamento crônico das estimativas.
- **`vw_data_quality_and_anomalies`:** audita contradições de processo sem tentar "corrigir no chute" durante a importação. Ela mantém 100% das demandas (inclusive as limpas, para calcular a taxa real de conformidade) e avalia 5 regras objetivas: concluída abaixo de 100%, concluída sem data final, planejamento já com progresso, ativa sem data final e menções a bloqueios nas observações (com trava para ignorar negações como "sem bloqueios"). A partir dessas 5 checagens, a própria visão soma quantos alertas cada linha tem e monta automaticamente um resumo legível em português listando apenas os problemas encontrados, que alimenta tanto o BI quanto o fluxo de correção na interface.

### 3. Segurança e Visão de Produção
No backend, as senhas usam hash Argon2id e a autenticação funciona com tokens JWT revalidados no PostgreSQL a cada requisição — assim, se uma conta for desativada ou tiver o perfil alterado, a mudança vale na hora. O controle de permissões (`admin` e `viewer`) é garantido no servidor, barrando acessos sem autenticação (401) e tentativas de escrita por perfil de leitura (403), enquanto o frontend apenas acompanha escondendo os controles de edição. Seguindo princípios da LGPD, a nota de prioridade e o registro de quem criou ou alterou cada demanda são definidos sempre no servidor, a camada analítica não acessa dados de usuários e os logs saem estruturados sem senhas, tokens ou dados pessoais. Na camada web, o Nginx atua como uma porta de entrada única: ele entrega a interface e encaminha internamente as chamadas de `/api` para o backend no mesmo endereço, o que dispensa abrir CORS no navegador, aplica cabeçalhos de segurança nas respostas e mantém o frontend isolado das credenciais do servidor. Pensando em escalar para 1 milhão de linhas, o caminho seria tirar a importação do fluxo síncrono para um processamento em fila assíncrona com leitura em fluxo e gravação em lote, particionar a tabela de demandas por período com índices adequados e pré-calcular as visões analíticas mais pesadas com atualização periódica. Já para atender várias empresas isoladas (*multi-tenant*), eu incluiria um identificador de empresa nas tabelas, aplicaria isolamento por empresa direto no banco de dados — protegendo inclusive o acesso de BI — e evoluiria login e permissões para um provedor de identidade dedicado.

### 4. Uso de IA no Desenvolvimento
Usei o Antigravity alternando modelos das famílias Claude e Gemini em cima da estrutura de contexto e travas do próprio repositório, sempre em sessões curtas e focadas por fatia. Em vez de deixar o mesmo modelo escrever e aprovar tudo sozinho, separei o trabalho em papéis: um fluxo construtor, orientado a ler só o necessário e entregar a menor solução completa sem cortar testes ou segurança, e dois fluxos auditores somente leitura — um para escopo e testes e outro para segurança e LGPD — sempre rodando em um modelo diferente do que escreveu o código. Essa revisão cruzada barrou erros reais antes de chegarem na `main`, todos documentados em `docs/ai-review-log.md`: nos primeiros testes do `/health`, a IA havia mockado a própria checagem do banco, criando uma falsa sensação de cobertura; já na modelagem inicial, gerou validações duplicadas no banco e tratou senhas de seed como texto comum. Os dois casos foram pegos na auditoria e corrigidos com validação real contra o PostgreSQL.
