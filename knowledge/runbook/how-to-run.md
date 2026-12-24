# Runbook Local — Engeconsult Demand Hub

## 1. Pré-requisitos

- Docker e Docker Compose v2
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
