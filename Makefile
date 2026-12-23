.PHONY: help up down reset
.DEFAULT_GOAL := help

# Alvos de conveniencia (Docker Compose).
# Comandos de lint e testes serao adicionados conforme backend/ e frontend/ forem criados.

help: ## Exibe os alvos disponiveis neste Makefile
	@echo "Alvos disponiveis:"
	@echo "  make help   - Exibe esta ajuda"
	@echo "  make up     - Sobe os servicos com Docker Compose (docker compose up --build)"
	@echo "  make down   - Para e remove os containers do Docker Compose (docker compose down)"
	@echo "  make reset  - Recria volumes e containers do zero (docker compose down -v && docker compose up --build)"

up: ## Sobe o ambiente via Docker Compose
	docker compose up --build

down: ## Encerra o ambiente via Docker Compose
	docker compose down

reset: ## Remove volumes e recria o ambiente via Docker Compose
	docker compose down -v && docker compose up --build
