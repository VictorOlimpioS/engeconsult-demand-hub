# Arquitetura e Modelagem Relacional (3FN)

## 1. Topologia Docker Compose (3 containers)

- **db (PostgreSQL 16):** porta `5432` exposta no host (`${POSTGRES_PORT:-5432}:5432`, acesso direto para Power BI e DBeaver), volume persistente (`postgres_data`) e healthcheck (`pg_isready`). Contém dois schemas:
  - `public`: tabelas operacionais e de auditoria de carga.
  - `analytics`: exclusivamente as 4 VIEWs BI-ready (isolamento total da tabela `users`).
- **backend (Python 3.12 + FastAPI):** sobe após `db` ficar `healthy`, executa o `entrypoint.sh` idempotente (`alembic upgrade head` + `python -m app.db.seed`) e inicia o Uvicorn em `0.0.0.0` na porta `${PORT:-8000}` (`${BACKEND_PORT:-8000}:8000`), com healthcheck em `http://127.0.0.1:8000/health`. Concentra API REST, SQLAlchemy 2.0, Alembic, Pydantic v2, autenticação/RBAC, logs JSON LGPD, pipeline CLI de ingestão, Pytest e Ruff.
- **frontend (React + TypeScript + Vite + Nginx):** build multi-stage (`node:20-alpine` -> `nginx:1.27-alpine`) exposto na porta `80` (`${FRONTEND_PORT:-80}:80`; o Nginx aplica `NGINX_ENVSUBST_FILTER="^(BACKEND_UPSTREAM|PORT)$"` e escuta em IPv4 e IPv6 na porta da variável `PORT`, padrão `80`, que plataformas como a Railway injetam em runtime), sobe após `backend` ficar `healthy`, com healthcheck em `http://127.0.0.1/index.html`. Atua como reverse proxy (`/api/*` e `/health` -> `${BACKEND_UPSTREAM}`, padrão `http://backend:8000`, com `proxy_ssl_server_name on` para upstreams HTTPS) com fallback SPA (`try_files`) e cabeçalhos de segurança, eliminando problemas de CORS e simulando topologia de produção.

## 2. Segurança e LGPD por Design

- **Senhas:** Argon2id exclusivamente via `pwdlib[argon2]` (nunca `passlib`).
- **Autenticação:** JWT via `PyJWT` com claims `sub`, `role` e `exp`.
- **Autorização (RBAC):** validada no servidor via dependências FastAPI (`get_current_user`, `require_roles("admin")`). Sem token válido -> `401`; perfil `viewer` em mutações (`POST`/`PUT`/`PATCH`/`DELETE`) -> `403`.
- **Auditoria server-side:** `created_at`, `updated_at`, `created_by` e `updated_by` são sempre preenchidos no servidor a partir do usuário autenticado, ignorando qualquer valor do payload.
- **Logs estruturados:** JSON com `X-Request-ID`, omitindo/mascarando `Authorization`, senhas, tokens, cookies e PII.
- **Isolamento analítico:** nenhuma VIEW no schema `analytics` referencia `public.users`.

## 3. ERD Relacional (3FN — Schema `public`)

- **`users`**: `id` (UUID PK), `username` (UNIQUE), `password_hash`, `role` (`CHECK: admin | viewer`), `is_active`, `created_at`, `updated_at`.
- **`areas`**: `id` (SERIAL PK), `code` (UNIQUE), `name`, `created_at` (5 áreas canônicas).
- **`people`**: `id` (SERIAL PK), `full_name` (UNIQUE), `created_at` (tabela única referenciada por `requester_id` e `owner_id`).
- **`demands`**:
  - `id` (UUID PK)
  - `external_item_code` (INTEGER UNIQUE, nullable para criação manual via CRUD)
  - `source_hash` (CHAR(64), nullable para criação manual via CRUD — SHA-256 dos campos saneados para idempotência)
  - `project_name`, `objective` (VARCHAR NOT NULL)
  - `area_id` (FK -> `areas.id`), `requester_id` (FK -> `people.id`), `owner_id` (FK -> `people.id`)
  - `status` (`PLANNING | IN_PROGRESS | PAUSED | COMPLETED | CANCELLED`)
  - `impact` (`LOW | MEDIUM | HIGH | CRITICAL`)
  - `urgency` (`LOW | MEDIUM | HIGH | CRITICAL`)
  - `effort` (`LOW | MEDIUM | HIGH | VERY_HIGH`)
  - `priority_score` (NUMERIC(5,2) — calculado deterministicamente no servidor)
  - `requires_exclusive_dedication` (BOOLEAN NOT NULL)
  - `estimated_days` (INTEGER `CHECK > 0`)
  - `start_date` (DATE NOT NULL), `end_date` (DATE NULLABLE)
  - `progress_pct` (NUMERIC(5,2) `CHECK 0..100`)
  - `observation` (TEXT NULLABLE)
  - Auditoria: `created_at`, `updated_at` (TIMESTAMPTZ), `created_by`, `updated_by` (FK -> `users.id`)
- **`ingestion_runs`**: `id` (UUID PK), `source_name`, `file_hash`, `rows_read`, `rows_inserted`, `rows_updated`, `rows_unchanged`, `rows_rejected`, `status`, `executed_at`, `executed_by` (FK -> `users.id`, nullable para CLI).
- **`ingestion_errors`**: `id` (SERIAL PK), `run_id` (FK -> `ingestion_runs.id`), `row_number`, `raw_payload` (JSONB), `error_reason` (TEXT), `created_at`.
