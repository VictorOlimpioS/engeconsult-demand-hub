# Engeconsult Demand Hub

Full-stack platform for automated data collection, idempotent sanitization, RBAC demand management, and BI-ready SQL analytics for IT portfolio demands.

**Stack:** Python 3.12 · FastAPI · SQLAlchemy 2.0 · Alembic · Pydantic v2 · PostgreSQL 16 · React · TypeScript (strict) · Vite · Tailwind CSS · shadcn/ui · Nginx · Docker Compose · Pytest · Vitest · Ruff · GitHub Actions
Artifact language: Brazilian Portuguese

## Start here

Read `INDEX.md` before exploring the code. It maps the knowledge base in `knowledge/`: architecture, API/SQL contracts, runbook, and domain glossary. Open source files only when the knowledge base does not answer the question, and notify the user when a page looks out of date.

## Commands

Only verified commands currently available in this environment (Windows PowerShell / Git Bash) are listed below:

```bash
git check-ignore -v .env .env.example   # verify secret ignore rules
git status                              # verify clean working tree
docker compose config -q                # validate docker-compose.yml syntax
docker compose up --build -d            # start db + backend (auto migrations + seed) + frontend on :80
docker compose ps                       # verify db, backend, and frontend are healthy
curl http://localhost/health            # health check via Nginx proxy on :80 (or :8000 directly)
docker compose exec -T backend alembic upgrade head      # apply migrations
docker compose exec -T backend alembic check             # verify models match migrations
docker compose exec -T backend alembic downgrade base    # revert all migrations
docker compose exec -T backend python -m app.db.seed     # idempotent seed (5 areas, admin, viewer)
docker compose exec -T backend ruff check .
docker compose exec -T backend pytest -v
docker compose exec -T backend pytest tests/unit/test_health.py::test_health_returns_503_when_database_is_down -v
docker compose exec -T backend python -m app.ingestion.cli --help        # ingestion CLI usage
docker compose cp <arquivo.xlsx> backend:/tmp/download.xlsx             # copy the spreadsheet into the container (never commit .xlsx)
docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx   # idempotent ingestion + quarantine
docker compose exec -T backend python -m app.ingestion.cli --source web  # authenticated web extraction + idempotent ingestion
docker compose down                     # stop services
npm --prefix frontend run dev           # start Vite dev server on :5173 with /api proxy
npm --prefix frontend run lint          # run ESLint on frontend/
npm --prefix frontend run typecheck     # run TypeScript strict checks (app + node)
npm --prefix frontend run test          # run Vitest + React Testing Library suite
npm --prefix frontend run build         # typecheck and build frontend bundle
```

Note: `Makefile` targets (`make up`, `make down`, `make reset`) are optional shortcuts for environments with GNU Make installed; on Windows PowerShell, invoke `docker compose` directly. Never invent or assume unconfigured commands.

## Project map

| Path                     | What it holds                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| `backend/`               | FastAPI REST API, SQLAlchemy models, Alembic migrations, CLI ingestion pipeline, and backend tests.     |
| `frontend/`              | React + TypeScript SPA, Tailwind/shadcn UI, TanStack Query, Recharts, Dockerfile, and Nginx config.     |
| `docs/adrs/`             | Architecture Decision Records (ADRs) documenting key trade-offs.                                        |
| `docs/ai-review-log.md`  | Real log of AI mistakes detected and fixed by the developer (feeds README question #4).                 |
| `.github/`               | Pull Request template and GitHub Actions CI workflow.                                                   |
| `INDEX.md`, `knowledge/` | Project knowledge base in PT-BR. Read `INDEX.md` first.                                                 |

## Code conventions

- Keep business rules, priority scoring, and spreadsheet sanitization in pure domain/service modules—never inside FastAPI route handlers.
- Hash passwords exclusively with `pwdlib[argon2]` (Argon2id) and issue JWTs with `PyJWT`. Never use `passlib`.
- Always resolve audit fields (`created_at`, `updated_at`, `created_by`, `updated_by`) on the server from the authenticated user, ignoring client payloads.
- Keep the `analytics` schema (4 BI VIEWs) strictly isolated from the `users` table.
- Return API errors in the standard contract `{code, message, details, request_id}` without leaking stack traces, raw SQL, secrets, or PII.
- Use TypeScript `strict: true` in the frontend with zero `any` and zero mocked data; keep code and documentation free of emojis.

```python
# Do: resolve audit actor from the authenticated JWT dependency
demand = create_demand(db, payload, actor_id=current_user.id)

# Don't: trust client-supplied audit fields or put business rules in route handlers
demand = Demand(**payload.model_dump())  # allows spoofing created_by / priority_score
```

## Tests

- Backend tests live under `backend/tests/` (`unit/` for pure logic without DB/network; `integration/` for PostgreSQL, Alembic, RBAC, and API routes).
- Frontend tests live under `frontend/src/**/__tests__/` using Vitest and React Testing Library.
- Verified baseline on `main`: 282 automated tests (240 backend + 42 frontend) passing in GitHub Actions CI (`.github/workflows/ci.yml`).
- Every critical flow requires automated tests: 7 sanitization rules, 2-run idempotency, quarantine errors, RBAC (401/403), CRUD, and the 4 `analytics` VIEWs.
- Never delete, comment out, skip, or weaken an existing test to make a check pass.

## Git and pull requests

- Branches: `<type>/<issue-num>-<short-description>` (one story per short-lived branch). Never commit or push directly to `main`.
- Commits: Conventional Commits in English referencing the Issue (`feat(ingestion): add idempotent upsert (#5)`).
- Pull Requests: written in Brazilian Portuguese using `.github/pull_request_template.md`, including `Closes #<N>`, exact test steps, and real command/UI evidence.

## Boundaries

**Always**

- Read `INDEX.md` and the relevant `knowledge/` file before editing code.
- Run applicable lint, typecheck, build, and test commands before declaring a task done, and show real output.
- Follow existing repository patterns before introducing new abstractions.
- Update `knowledge/` when changing schemas, contracts, or commands.

**Ask first**

- Adding or upgrading dependencies.
- Changing the approved 3FN ERD, Alembic migrations, or public API / `analytics` VIEW contracts.
- Modifying authentication, RBAC, Nginx reverse proxy, or Docker Compose topology.

**Never**

- Read, log, print, or commit `.env`, passwords, session cookies, JWT tokens, or personal data.
- Edit already-applied Alembic migrations.
- Use `passlib`, expose `users` in `analytics` VIEWs, or hardcode portal credentials.
- Push to `main`, force-push, merge a PR, or run destructive shell commands (`rm -rf`).

## Definition of done

- All applicable checks (lint, typecheck, build, tests) pass with output attached to the PR.
- Every acceptance criterion on the active GitHub Issue is verified.
- Affected pages in `knowledge/` are updated and consistent with the code.
- `git diff` contains zero secrets, PII, temporary spreadsheets (`*.xlsx`), or unrelated changes.

## More

- Knowledge base index: `INDEX.md`
- Architecture & 3FN ERD: `knowledge/architecture/overview.md`
- API, Ingestion & SQL VIEWs contracts: `knowledge/contracts/api-and-views.md`
- Local runbook & troubleshooting: `knowledge/runbook/how-to-run.md`
- Domain glossary & canonical rules: `knowledge/glossary/terms.md`
