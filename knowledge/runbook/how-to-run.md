# Runbook Local — Engeconsult Demand Hub

## 1. Pré-requisitos

- Docker e Docker Compose v2
- Git e GitHub CLI (`gh`)
- Arquivo `.env` criado a partir de `.env.example` (nunca commitar `.env`)
- Node.js 20+ e npm (necessários apenas para o modo dev local Vite em `:5173` ou checagens locais `lint`/`typecheck`/`test`/`build` do frontend)

## 2. Configuração Inicial

```bash
cp .env.example .env
git check-ignore -v .env .env.example
```

## 3. Orquestração Full-Stack (3 Containers — Modo Docker)

A stack completa executa 3 containers coordenados por healthchecks: `db` (PostgreSQL 16) -> `backend` (FastAPI) -> `frontend` (Nginx reverse proxy + SPA React).

- Validar `docker-compose.yml`: `docker compose config -q`
- Subir toda a stack em segundo plano: `docker compose up --build -d`
- Verificar saúde dos 3 serviços: `docker compose ps` (aguardar `db`, `backend` e `frontend` em estado `healthy`).
- **Startup automático (`backend/entrypoint.sh`):** assim que `db` fica `healthy`, o `backend` executa `alembic upgrade head` e `python -m app.db.seed` de forma idempotente antes de iniciar o Uvicorn. O `frontend` só inicia após `backend` responder `200` no healthcheck `/health`.
- **Acesso principal (porta 80):** abra `http://localhost` no navegador.
  - O Nginx serve o SPA estático com fallback `try_files` (rotas `/`, `/demands`, `/insights`), cabeçalhos de segurança (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) e `server_tokens off`, escutando em IPv4 e IPv6 na porta da variável `PORT` (padrão `80`, filtrada via `NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"`).
  - `/api/*` e `/health` são encaminhados via proxy reverso para `BACKEND_UPSTREAM` (`http://backend:8000`, com `proxy_ssl_server_name on` para upstreams HTTPS), preservando o prefixo `/api` e eliminando CORS.
- **Sobrescrever portas do host** (no `.env` ou no shell, caso alguma porta padrão esteja ocupada):
  - `FRONTEND_PORT` (padrão `80`) — ex. no PowerShell: `$env:FRONTEND_PORT='8080'; docker compose up --build -d`
  - `BACKEND_PORT` (padrão `8000`) — acesso direto à API FastAPI
  - `POSTGRES_PORT` (padrão `5432`) — acesso direto ao PostgreSQL (Power BI / DBeaver)
- **Verificações rápidas via Nginx:**
  - `curl -i http://localhost/` -> HTTP `200` (HTML do SPA, headers de segurança e `Server: nginx` sem versão)
  - `curl http://localhost/health` (ou `http://localhost:8000/health`) -> HTTP `200 {"status":"ok","database":"connected"}` (com o banco indisponível -> `503 {"status":"degraded","database":"disconnected"}`)
  - `curl -i http://localhost/api/v1/demands` -> HTTP `401` com JSON padrão da API (comprova proxy `/api/*` sem cortar o prefixo)
- **Parar serviços:** `docker compose down`
- **Reset em volume zerado (destrutivo — apaga dados do Postgres):**
  - Execute `docker compose down -v` e depois `docker compose up --build -d`.
  - O `backend/entrypoint.sh` recria automaticamente o schema (migrations) e os dados base (5 áreas canônicas + `admin` e `viewer`).
  - Após os 3 serviços ficarem `healthy`, carregue as demandas executando a ingestão via `--source file` ou `--source web` (seção 5).
- Em ambientes com GNU Make (WSL/Linux/Git Bash com `make`), o `Makefile` oferece os atalhos `make help`, `make up`, `make down` e `make reset`. No Windows PowerShell, invoque `docker compose` diretamente.

## 4. Backend, Migrations, Seed e Qualidade

- Variáveis obrigatórias no `.env` para o seed (executado automaticamente no boot do `backend`): `SEED_ADMIN_USER`, `SEED_ADMIN_PASSWORD`, `SEED_VIEWER_USER`, `SEED_VIEWER_PASSWORD` (sem valores default no código).
- Comandos manuais de manutenção no container `backend`:
  - Aplicar migrations: `docker compose exec -T backend alembic upgrade head`
  - Conferir aderência models vs migrations: `docker compose exec -T backend alembic check`
  - Reverter tudo: `docker compose exec -T backend alembic downgrade base`
  - Executar seed idempotente (5 áreas canônicas, 1 admin, 1 viewer com Argon2id): `docker compose exec -T backend python -m app.db.seed`
- Checagens automatizadas do backend:
  - Lint: `docker compose exec -T backend ruff check .`
  - Testes completos: `docker compose exec -T backend pytest -v` (240 testes; testes de integração executam `alembic upgrade head` automaticamente)
  - Teste isolado de health degradado: `docker compose exec -T backend pytest tests/unit/test_health.py::test_health_returns_503_when_database_is_down -v`

## 5. Pipeline CLI de Ingestão

- Pré-requisitos: `db` e `backend` ativos e `healthy` (migrations e seed já aplicados pelo entrypoint).
- A planilha nunca é versionada (`*.xlsx` está no `.gitignore` e é bloqueada pelo pre-commit). Para ingestão local, copie-a para dentro do container: `docker compose cp <arquivo.xlsx> backend:/tmp/download.xlsx`.
- Ajuda: `docker compose exec -T backend python -m app.ingestion.cli --help`.
- Executar ingestão a partir de arquivo local: `docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx`.
- Executar extração web autenticada + ingestão: `docker compose exec -T backend python -m app.ingestion.cli --source web`.
  - Variáveis obrigatórias no `.env` apenas para `--source web`: `PORTAL_BASE_URL`, `PORTAL_USERNAME`, `PORTAL_PASSWORD`.
  - Variáveis opcionais de resiliência: `PORTAL_TIMEOUT_SECONDS` (padrão `15.0`), `PORTAL_MAX_RETRIES` (padrão `3`), `PORTAL_BACKOFF_BASE_SECONDS` (padrão `1.0`).
  - O arquivo `.xlsx` baixado é gravado em um diretório temporário isolado (`tempfile.TemporaryDirectory`) e removido automaticamente ao final da execução.
- Saída (stdout, JSON): `run_id`, `source_name`, `file_hash`, `status`, `rows_read`, `rows_inserted`, `rows_updated`, `rows_unchanged`, `rows_rejected`. Logs vão para stderr.
- Reexecutar o mesmo arquivo é seguro: a 2ª execução retorna `rows_inserted=0`, `rows_updated=0` e todas as linhas como `rows_unchanged`.
- Linhas rejeitadas ficam em `public.ingestion_errors` (`run_id`, `row_number`, `raw_payload` JSONB, `error_reason`).
- Códigos de saída: `0` = `SUCCESS`/`PARTIAL`; `1` = `FAILED` ou erro fatal (falha de extração web, aba/coluna ausente, `areas` vazia, falha de banco); `2` = uso inválido, arquivo inexistente ou variáveis `PORTAL_*` ausentes.

## 6. Autenticação JWT, CRUD de Demandas, Insights e Logs JSON

### Variáveis de Ambiente `JWT_*`

Defina no `.env` local (nunca commitar valores reais):

- `JWT_SECRET_KEY`: segredo HMAC obrigatório para assinatura e validação de tokens JWT (mínimo recomendado de 32 bytes aleatórios; sem valor default no código).
- `JWT_ALGORITHM`: algoritmo de assinatura JWT (padrão `HS256`).
- `JWT_EXPIRE_MINUTES`: tempo de expiração do token de acesso em minutos (padrão `60`).

### Verificação Manual de Auth/RBAC, Demandas e Insights

Com a stack ativa (`docker compose up --build -d`), as rotas abaixo funcionam tanto via Nginx (`http://localhost/api/v1/...`) quanto diretamente no backend (`http://localhost:8000/api/v1/...`):

```bash
# 1. Login (substitua pelos valores configurados no seu .env; nunca registre senhas ou tokens em logs/commits)
curl -s -X POST http://localhost/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "X-Request-ID: smoke-login-01" \
  -d '{"username":"<SEED_ADMIN_USER>","password":"<SEED_ADMIN_PASSWORD>"}'

# 2. Verificar identidade autenticada (espera 200 sem password_hash) e proteção 401 sem token
curl -s -i http://localhost/api/v1/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s -i http://localhost/api/v1/demands

# 3. Listar demandas com paginação/filtros e consultar os 4 endpoints analíticos (admin e viewer)
curl -s "http://localhost/api/v1/demands?page=1&page_size=20&sort_by=priority_score&sort_order=desc" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost/api/v1/insights/priority?only_active=true" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost/api/v1/insights/workload?only_conflicts=true" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost/api/v1/insights/schedule-risk" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost/api/v1/insights/anomalies?only_anomalies=true" -H "Authorization: Bearer <ACCESS_TOKEN>"

# 4. Criar demanda como admin (201 Created); com token de viewer deve retornar 403 FORBIDDEN
curl -s -i -X POST http://localhost/api/v1/demands \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"project_name":"Projeto Smoke","objective":"Validacao operacional","area_code":"TI","requester_name":"Solicitante Teste","owner_name":"Responsavel Teste","status":"PLANNING","impact":"HIGH","urgency":"HIGH","effort":"LOW","requires_exclusive_dedication":false,"estimated_days":10,"start_date":"2026-01-10","progress_pct":"0.00"}'
```

### Verificação de Logs JSON Estruturados

- Inspecionar logs HTTP em JSON (`stderr` do container `backend`): `docker compose logs --tail=20 backend` — confirmar 1 linha JSON válida por requisição (`event: "http_request"`, `request_id`, `method`, `path`, `status_code`, `duration_ms`, `user_id`, `user_role`) e ausência de senhas, tokens JWT, headers `Authorization`/`Cookie` ou query strings.

## 7. Frontend: Modo Docker (`:80`) vs Modo Dev Local Vite (`:5173`)

| Modo | Como subir | URL padrão | Quando usar |
| --- | --- | --- | --- |
| **Docker (Nginx)** | `docker compose up --build -d` | `http://localhost` (`${FRONTEND_PORT:-80}`) | Execução full-stack sem Node.js local; bundle de produção servido pelo Nginx com proxy reverso `/api/*` e `/health` -> `backend:8000`. |
| **Dev Local (Vite)** | `npm --prefix frontend run dev` | `http://localhost:5173` | Desenvolvimento iterativo com HMR (requer Node.js 20+ no host e `db` + `backend` ativos); proxy do Vite encaminha `/api` para `http://localhost:8000` (sobrescrevível via `VITE_API_PROXY_TARGET`). |

- Instalar dependências (para modo dev local ou checks): `npm --prefix frontend install` (ou `npm install` dentro de `frontend/`).
- Painel analítico `/insights`: carregado sob demanda via `React.lazy` (code splitting), com filtro global por área e consumo paralelo dos 4 endpoints `/api/v1/insights/priority`, `/api/v1/insights/workload`, `/api/v1/insights/schedule-risk` e `/api/v1/insights/anomalies`.
  - Ações rápidas e RBAC: `admin` e `viewer` podem inspecionar detalhes das demandas, navegar via drill-down para `/demands?owner=...&area=...`, filtrar anomalias por regra e baixar os relatórios CSV sanitizados contra injeção de fórmulas (`Relatório Executivo` e `Auditoria de Anomalias`); apenas `admin` visualiza e executa a edição inline (`Corrigir`), que recalcula os indicadores automaticamente ao salvar.
- Checagens de qualidade e build local do frontend:
  - Lint: `npm --prefix frontend run lint`
  - Typecheck: `npm --prefix frontend run typecheck`
  - Testes (`Vitest` + `React Testing Library`): `npm --prefix frontend run test` (42 testes)
  - Build de produção: `npm --prefix frontend run build`

## 8. Pipeline de CI (GitHub Actions)

O workflow `.github/workflows/ci.yml` executa automaticamente em `push` na branch `main` e em `pull_request` direcionado a `main`, com permissão mínima (`contents: read`), `concurrency` com cancelamento automático de execuções obsoletas e dois jobs paralelos (`timeout-minutes: 10`), mantendo o CI verde na `main` com 282 testes automatizados (240 backend + 42 frontend):

- **Job `backend` (Python 3.12 + PostgreSQL 16):** sobe um service container `postgres:16` com healthcheck (`pg_isready`) e variáveis efêmeras exclusivas de CI (`DATABASE_URL`, `JWT_*` e `SEED_*`, sem `.env` nem `PORTAL_*`), instala `.[dev]` e executa em ordem: `ruff check .`, `alembic upgrade head`, `alembic check`, `python -m app.db.seed` e `pytest -v`.
- **Job `frontend` (Node.js 20):** instala dependências com `npm ci` e executa em ordem: `npm run lint`, `npm run typecheck`, `npm run test` e `npm run build`.

### Reprodução Local Equivalente Antes do Push

```bash
# Backend (com containers db e backend ativos)
docker compose exec -T backend ruff check .
docker compose exec -T backend alembic upgrade head
docker compose exec -T backend alembic check
docker compose exec -T backend python -m app.db.seed
docker compose exec -T backend pytest -v

# Frontend (no host com Node.js 20+)
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend run test
npm --prefix frontend run build
```
