# Runbook Local — Engeconsult Demand Hub

## 1. Pré-requisitos

- Docker e Docker Compose v2
- Node.js 20+ e npm (para desenvolvimento e build do frontend)
- Git e GitHub CLI (`gh`)
- Arquivo `.env` criado a partir de `.env.example` (nunca commitar `.env`)

## 2. Configuração Inicial

```bash
cp .env.example .env
git check-ignore -v .env .env.example
```

## 3. Comandos Disponíveis Atualmente

- No **Windows PowerShell** (sem `make` instalado), execute `docker compose` e `git` diretamente:
  - `git check-ignore -v .env .env.example`
  - `docker compose up --build` (a partir da US-03)
  - `docker compose down` / `docker compose down -v && docker compose up --build`
- Em ambientes com GNU Make (WSL/Linux/Git Bash com `make`), o `Makefile` oferece os atalhos `make help`, `make up`, `make down` e `make reset`.

## 4. Backend e Health Check (US-03)

- Subir db + backend: `docker compose up --build -d`.
- Se a porta 5432 do host estiver ocupada (outro Postgres local), defina `POSTGRES_PORT` (ex.: `5433`) no `.env` ou no shell; no PowerShell: `$env:POSTGRES_PORT='5433'; docker compose up --build -d`.
- Health check: `curl http://localhost:8000/health` -> `200 {"status":"ok","database":"connected"}`; com o banco indisponivel -> `503 {"status":"degraded","database":"disconnected"}`.
- Lint: `docker compose exec -T backend ruff check .`.
- Testes: `docker compose exec -T backend pytest -v`.
- Teste isolado: `docker compose exec -T backend pytest tests/unit/test_health.py::test_health_returns_503_when_database_is_down -v`.

## 5. Modelos, Migrations e Seed (US-04)

- Variáveis obrigatórias no `.env` para o seed: `SEED_ADMIN_USER`, `SEED_ADMIN_PASSWORD`, `SEED_VIEWER_USER`, `SEED_VIEWER_PASSWORD` (sem valores default no código).
- Aplicar migrations: `docker compose exec -T backend alembic upgrade head`.
- Reverter tudo: `docker compose exec -T backend alembic downgrade base`.
- Seed idempotente (5 áreas canônicas, 1 admin, 1 viewer com Argon2id): `docker compose exec -T backend python -m app.db.seed` (pode ser executado várias vezes).
- Os testes de integração (`tests/integration`) executam `alembic upgrade head` automaticamente antes de rodar.

## 6. Pipeline CLI de Ingestão (US-05 / US-06)

- Pré-requisitos: migrations aplicadas e seed executado (a ingestão exige as 5 áreas canônicas em `areas`).
- A planilha nunca é versionada (`*.xlsx` está no `.gitignore` e é bloqueada pelo pre-commit). Para ingestão local, copie-a para dentro do container: `docker compose cp <arquivo.xlsx> backend:/tmp/download.xlsx`.
- Ajuda: `docker compose exec -T backend python -m app.ingestion.cli --help`.
- Executar ingestão a partir de arquivo local: `docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx`.
- Executar extração web autenticada + ingestão (US-06): `docker compose exec -T backend python -m app.ingestion.cli --source web`.
  - Variáveis obrigatórias no `.env` apenas para `--source web`: `PORTAL_BASE_URL`, `PORTAL_USERNAME`, `PORTAL_PASSWORD`.
  - Variáveis opcionais de resiliência: `PORTAL_TIMEOUT_SECONDS` (padrão `15.0`), `PORTAL_MAX_RETRIES` (padrão `3`), `PORTAL_BACKOFF_BASE_SECONDS` (padrão `1.0`).
  - O arquivo `.xlsx` baixado é gravado em um diretório temporário isolado (`tempfile.TemporaryDirectory`) e removido automaticamente ao final da execução.
- Saída (stdout, JSON): `run_id`, `source_name`, `file_hash`, `status`, `rows_read`, `rows_inserted`, `rows_updated`, `rows_unchanged`, `rows_rejected`. Logs vão para stderr.
- Reexecutar o mesmo arquivo é seguro: a 2ª execução retorna `rows_inserted=0`, `rows_updated=0` e todas as linhas como `rows_unchanged`.
- Linhas rejeitadas ficam em `public.ingestion_errors` (`run_id`, `row_number`, `raw_payload` JSONB, `error_reason`).
- Códigos de saída: `0` = `SUCCESS`/`PARTIAL`; `1` = `FAILED` ou erro fatal (falha de extração web, aba/coluna ausente, `areas` vazia, falha de banco); `2` = uso inválido, arquivo inexistente ou variáveis `PORTAL_*` ausentes.

## 7. Autenticação JWT, CRUD de Demandas, Insights e Logs JSON (US-08 / US-09)

### Variáveis de Ambiente `JWT_*`

Defina no `.env` local (nunca commitar valores reais):

- `JWT_SECRET_KEY`: segredo HMAC obrigatório para assinatura e validação de tokens JWT (mínimo recomendado de 32 bytes aleatórios; sem valor default no código).
- `JWT_ALGORITHM`: algoritmo de assinatura JWT (padrão `HS256`).
- `JWT_EXPIRE_MINUTES`: tempo de expiração do token de acesso em minutos (padrão `60`).

### Verificação Manual de Auth/RBAC, Demandas e Insights

Com os serviços ativos (`docker compose up --build -d`), migrations aplicadas e seed executado:

```bash
# 1. Login (substitua pelos valores configurados no seu .env; nunca registre senhas ou tokens em logs/commits)
curl -s -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -H "X-Request-ID: smoke-login-01" \
  -d '{"username":"<SEED_ADMIN_USER>","password":"<SEED_ADMIN_PASSWORD>"}'

# 2. Verificar identidade autenticada (espera 200 sem password_hash) e proteção 401 sem token
curl -s -i http://localhost:8000/api/v1/auth/me -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s -i http://localhost:8000/api/v1/demands

# 3. Listar demandas com paginação/filtros e consultar os 4 endpoints analíticos (admin e viewer)
curl -s "http://localhost:8000/api/v1/demands?page=1&page_size=20&sort_by=priority_score&sort_order=desc" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost:8000/api/v1/insights/priority?only_active=true" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost:8000/api/v1/insights/workload?only_conflicts=true" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost:8000/api/v1/insights/schedule-risk" -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s "http://localhost:8000/api/v1/insights/anomalies?only_anomalies=true" -H "Authorization: Bearer <ACCESS_TOKEN>"

# 4. Criar demanda como admin (201 Created); com token de viewer deve retornar 403 FORBIDDEN
curl -s -i -X POST http://localhost:8000/api/v1/demands \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"project_name":"Projeto Smoke","objective":"Validacao operacional","area_code":"TI","requester_name":"Solicitante Teste","owner_name":"Responsavel Teste","status":"PLANNING","impact":"HIGH","urgency":"HIGH","effort":"LOW","requires_exclusive_dedication":false,"estimated_days":10,"start_date":"2026-01-10","progress_pct":"0.00"}'
```

### Verificação de Logs JSON Estruturados e Checagens Automatizadas

- Inspecionar logs HTTP em JSON (`stderr` do container `backend`): `docker compose logs --tail=20 backend` — confirmar 1 linha JSON válida por requisição (`event: "http_request"`, `request_id`, `method`, `path`, `status_code`, `duration_ms`, `user_id`, `user_role`) e ausência de senhas, tokens JWT, headers `Authorization`/`Cookie` ou query strings.
- Suite completa de verificação no container `backend`:
  - `docker compose exec -T backend ruff check .`
  - `docker compose exec -T backend pytest -v`
  - `docker compose exec -T backend alembic check`

## 8. Frontend (US-10 a US-12)

- Pré-requisito: Node.js 20+ e npm instalados localmente, com o backend ativo em `http://localhost:8000` (`docker compose up --build -d`).
- Instalar dependências: `npm --prefix frontend install` (ou `npm install` dentro de `frontend/`).
- Servidor de desenvolvimento: `npm --prefix frontend run dev` — sobe em `http://localhost:5173` com proxy automático do Vite encaminhando `/api` para `http://localhost:8000` (sem necessidade de CORS; alvo sobrescrevível via `VITE_API_PROXY_TARGET`).
- Painel analítico `/insights` (US-12): carregado sob demanda via `React.lazy` (code splitting), com filtro global por área e consumo paralelo dos 4 endpoints `/api/v1/insights/priority`, `/api/v1/insights/workload`, `/api/v1/insights/schedule-risk` e `/api/v1/insights/anomalies`.
  - Ações rápidas e RBAC: `admin` e `viewer` podem inspecionar detalhes das demandas, navegar via drill-down para `/demands?owner=...&area=...`, filtrar anomalias por regra e baixar os relatórios CSV sanitizados contra injeção de fórmulas (`Relatório Executivo` e `Auditoria de Anomalias`); apenas `admin` visualiza e executa a edição inline (`Corrigir`), que recalcula os indicadores automaticamente ao salvar.
- Checagens de qualidade e build:
  - Lint: `npm --prefix frontend run lint`
  - Typecheck: `npm --prefix frontend run typecheck`
  - Build de produção: `npm --prefix frontend run build`
