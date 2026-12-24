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