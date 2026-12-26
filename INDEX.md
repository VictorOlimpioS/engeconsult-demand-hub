# Índice da Base de Conhecimento — Engeconsult Demand Hub

Leia este índice antes de explorar o código-fonte. Cada página abaixo consolida decisões aprovadas da arquitetura, dados e operação do projeto.

| Página | Conteúdo | Quando ler |
| --- | --- | --- |
| `knowledge/architecture/overview.md` | Topologia Docker Compose (3 containers), segurança/LGPD por design e ERD relacional 3FN. | Antes de mexer em infra, Docker, Nginx, migrations, models ou segurança. |
| `knowledge/contracts/api-and-views.md` | Regras de saneamento da planilha, idempotência/quarentena, contrato das 4 VIEWs em `analytics` e endpoints/erros da API. | Antes de implementar ingestão, VIEWs SQL, rotas FastAPI ou consumo no frontend. |
| `knowledge/runbook/how-to-run.md` | Pré-requisitos locais, variáveis de ambiente, comandos verificados, pipeline CI e roteiro de execução. | Para subir o ambiente, rodar verificações, validar o CI ou diagnosticar falhas locais. |
| `knowledge/glossary/terms.md` | 5 áreas canônicas, domínios fechados (enums), fórmula de `priority_score` e as 5 anomalias reais de negócio. | Antes de validar regras de domínio, labels de UI ou critérios de qualidade de dados. |
