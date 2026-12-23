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
