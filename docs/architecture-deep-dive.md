# Arquitetura Detalhada — Engeconsult Demand Hub

Este documento aprofunda a arquitetura do Engeconsult Demand Hub em três recortes técnicos: infraestrutura e proxy reverso, backend FastAPI com pipeline de ingestão, e frontend React com TypeScript. Cada diagrama usa Mermaid nativo do GitHub e vem acompanhado de uma explicação direta sobre o motivo das escolhas.

---

## Recorte 1 — Infraestrutura, Docker Compose e Nginx Reverse Proxy

```mermaid
flowchart LR
    user["Navegador / Cliente HTTP"]

    subgraph compose["Docker Compose (Rede Interna)"]
        subgraph fe["Container frontend (Menor Privilegio - sem .env)"]
            build["Build Multi-stage: node:20-alpine -> nginx:1.27-alpine"]
            envsub["NGINX_ENVSUBST_FILTER: BACKEND_UPSTREAM e PORT (IPv4/IPv6)"]
            nginx["Nginx Reverse Proxy (porta dinamica PORT, padrao 80)"]
            spa["Arquivos Estaticos React/Vite (try_files -> /index.html)"]
            build --> envsub --> nginx
            nginx -- "Rotas SPA (/, /demands, /insights)" --> spa
        end

        subgraph be["Container backend (Python 3.12 + FastAPI)"]
            ep1["entrypoint.sh: 1. alembic upgrade head"]
            ep2["entrypoint.sh: 2. python -m app.db.seed"]
            ep3["entrypoint.sh: 3. exec uvicorn (porta PORT, padrao 8000)"]
            health_be["Healthcheck: GET /health -> SELECT 1"]
            ep1 --> ep2 --> ep3 --> health_be
        end

        subgraph db_box["Container db (PostgreSQL 16)"]
            pg["PostgreSQL 16 (porta 5432 + volume postgres_data)"]
            pg_pub["Schema public (tabelas 3FN e auditoria)"]
            pg_ana["Schema analytics (4 VIEWs BI-ready sem users)"]
            health_db["Healthcheck: pg_isready"]
            pg --- pg_pub
            pg --- pg_ana
            pg --> health_db
        end
    end

    env_file[".env local (DB, JWT, SEED, PORTAL)"] -. "Injetado apenas em db e backend" .-> be
    env_file -. "Credenciais do banco" .-> db_box

    user -- "HTTP :80 (mesma origem, sem CORS)" --> nginx
    nginx -- "Proxy reverso /api/* e /health -> BACKEND_UPSTREAM" --> ep3
    be -- "depends_on: db (service_healthy)" --> db_box
    fe -- "depends_on: backend (service_healthy)" --> be
```

### Por que esta organização?

O ambiente reproduz uma topologia enxuta de produção com apenas três containers coordenados por `depends_on: service_healthy`, eliminando condições de corrida no boot. O `backend/entrypoint.sh` garante que o banco esteja migrado (`alembic upgrade head`) e com os dados base idempotentes (`seed`) antes de entregar o processo principal ao Uvicorn via `exec uvicorn`, preservando o tratamento limpo de sinais do container. Na borda, o build multi-stage (`node:20-alpine` para compilar o SPA e `nginx:1.27-alpine` para servir em runtime) mantém a imagem final leve, aplica `try_files` para navegação client-side e encaminha `/api/*` e `/health` na mesma origem, o que remove a necessidade de CORS frouxo. O uso de `NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"` substitui apenas essas duas variáveis no template do Nginx (sem corromper variáveis internas como `$uri` ou `$host`), habilita escuta dinâmica em IPv4 e IPv6 para ambientes gerenciados e aplica menor privilégio ao container `frontend`, que não recebe o `.env` nem conhece segredos de banco, JWT ou portal externo.

---

## Recorte 2 — Backend FastAPI, Segurança e Pipeline de Ingestão

```mermaid
flowchart TB
    subgraph http_flow["Caminho 1 — API REST HTTP (/api/v1 e /health)"]
        req["Requisicao HTTP"]
        mw["RequestContextLoggingMiddleware (X-Request-ID + log JSON LGPD)"]
        routes["Rotas FastAPI (auth, demands, people, insights, health)"]
        deps["app/api/deps.py: JWT PyJWT + RBAC revalidando public.users"]
        svc["app/services/ (regras, auditoria server-side, trava IN_PROGRESS)"]
        err["Handlers Globais: contrato {code, message, details, request_id}"]

        req --> mw --> routes --> deps --> svc
        mw -. "Erro 4xx / 422 / 500 mascarado" .-> err
    end

    subgraph cli_flow["Caminho 2 — Pipeline CLI (python -m app.ingestion.cli)"]
        src_file["--source file (--path arquivo.xlsx)"]
        src_web["--source web (extrator autenticado + retry exponencial)"]
        san["sanitizer.py (funcoes puras: 7 regras + dedup + source_hash)"]
        prio["domain/priority.py (priority_score Decimal 25.00..100.00)"]
        loader["loader.py (ingestion_runs + ON CONFLICT + SAVEPOINT por linha)"]

        src_file --> san
        src_web --> san
        san --> prio --> loader
    end

    subgraph pg_layer["Persistencia PostgreSQL 16"]
        models["models/ -> Schema public (users, areas, people, demands, ingestion_runs)"]
        quarantine["public.ingestion_errors (quarentena JSONB + error_reason)"]
        views["Schema analytics.* (4 VIEWs BI-ready isoladas de public.users)"]
    end

    svc -- "CRUD e auditoria" --> models
    svc -- "Consultas analiticas" --> views
    deps -- "Verifica is_active e role atual" --> models
    loader -- "Upsert idempotente por external_item_code e source_hash" --> models
    loader -- "Rollback apenas do SAVEPOINT da linha invalida" --> quarantine
```

### Por que esta organização?

Separar o backend em dois caminhos que convergem na mesma camada de domínio e persistência evita duplicação de regras entre a API e a carga de planilhas. No caminho HTTP, toda requisição atravessa o `RequestContextLoggingMiddleware`, que propaga ou gera o `X-Request-ID`, emite exatamente um log JSON sem PII/credenciais e garante que falhas retornem no envelope padronizado `{code, message, details, request_id}`. Em `deps.py`, a validação do JWT não confia cegamente nos claims antigos: o usuário e seu papel (`admin` ou `viewer`) são revalidados em `public.users` no PostgreSQL, fazendo com que desativação ou rebaixamento de perfil tenha efeito imediato. Já o caminho CLI desacopla a obtenção do arquivo (`--source file` local ou `--source web` com retry exponencial e diretório temporário descartável) do saneamento puro em `sanitizer.py` e do cálculo determinístico em `domain/priority.py`, permitindo testar todas as regras sem banco de dados. Por fim, o `loader.py` combina `source_hash` com `ON CONFLICT` para garantir idempotência real (segunda execução sem alterações grava zero linhas) e usa `SAVEPOINT` por registro para mandar linhas inválidas para `ingestion_errors` sem descartar o restante do lote.

---

## Recorte 3 — Frontend React + TypeScript

```mermaid
flowchart TB
    entry["App React + TypeScript (strict)"]
    auth["AuthProvider (token em sessionStorage + GET /auth/me + logout em 401)"]
    guard["ProtectedRoute (redireciona nao autenticados para /login)"]
    login["Pagina /login (autenticacao JWT)"]
    shell["AppShell (navegacao fixa em desktop + drawer em tablet e mobile)"]

    entry --> auth
    auth -- "Sem sessao" --> login
    auth --> guard --> shell

    subgraph demands_mod["Modulo /demands (Operacao e CRUD)"]
        dq["TanStack Query (paginacao, filtros e ordenacao)"]
        form["Modal Criar/Editar (React Hook Form + Zod)"]
        combo["PersonCombobox (GET /api/v1/people + novos nomes sob demanda)"]
        rules["RBAC visual (oculta escrita para viewer) + trava IN_PROGRESS"]
        dq --- form
        form --- combo
        dq --- rules
    end

    subgraph insights_mod["Modulo /insights (Carregado sob demanda via React.lazy)"]
        lazy["Code Splitting (React.lazy + Suspense)"]
        charts["Recharts (4 KPIs + graficos sobre 4 endpoints sem dupla contagem)"]
        drill["Drill-down interativo -> /demands?owner=...&area=..."]
        fix["Secao de Anomalias + Modal Corrigir (somente admin)"]
        csv["Exportacao CSV sanitizada contra Formula Injection"]
        lazy --> charts
        charts --> drill
        charts --> fix
        charts --> csv
    end

    shell --> demands_mod
    shell --> insights_mod
    drill -. "Navega com filtros aplicados" .-> dq
    fix -. "PATCH demanda e invalida cache sem F5" .-> charts
```

### Por que esta organização?

Manter o token no `sessionStorage` dentro do `AuthProvider`, revalidando a identidade via `/api/v1/auth/me` no carregamento e limpando a sessão diante de qualquer `401`, reduz a exposição do token entre abas e impede que a interface fique presa em estado autenticado obsoleto. O `AppShell` concentra o layout responsivo (barra lateral fixa em desktop e drawer recolhível em tablet e mobile), garantindo que `/demands` e `/insights` compartilhem a mesma experiência sem duplicar estrutura. Em `/demands`, o TanStack Query gerencia cache, filtros e paginação vindos da API real, enquanto React Hook Form + Zod validam os formulários no cliente antes do envio, o `PersonCombobox` reaproveita pessoas cadastradas sem engessar novos nomes e o RBAC visual acompanha as mesmas regras aplicadas no servidor (incluindo a trava de exclusão para demandas em `IN_PROGRESS`). Em `/insights`, o carregamento via `React.lazy` tira o peso do Recharts do bundle inicial de login e listagem; as agregações respeitam o grão das VIEWs para evitar dupla contagem em colunas de janela, o drill-down conecta o diagnóstico diretamente à fila operacional em `/demands`, o modal `Corrigir` restrito a `admin` atualiza os gráficos sem recarregar a página e a exportação CSV neutraliza prefixos de fórmula (`=`, `+`, `-`, `@`) para abertura segura em planilhas.
