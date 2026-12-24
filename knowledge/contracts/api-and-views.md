# Contratos de Ingestão, VIEWs SQL e API REST

## 1. Pipeline de Ingestão e Saneamento (`download.xlsx`)

Planilha real auditada: 1 aba (`Projetos`), 30 registros, 17 colunas, zero fórmulas, `ITEM` de 4 a 34 (faltando `[1, 2, 3, 5]`), datas em 2025.

### As 7 Regras de Saneamento (Funções Puras em `sanitizer.py`)

1. **Impacto / Urgência / Esforço:** normalizar (strip, sem acento, uppercase, corrigindo erro de gênero como `MÉDIO` em Urgência) para enums fechados.
2. **Exige dedicação exclusiva?:** 9 grafias (`sim`, `Sim`, `SIm`, `SIM`, `Não`, `não`, `nao`, `Nao`, `NÃO`) -> `BOOLEAN` estrito.
3. **Área:** 13 grafias -> 5 áreas canônicas, unificando `TI`, `ti`, `T.I` e `t.i.c` em `TI`.
4. **Prazo estimado:** extrair inteiro positivo de strings como `"10 dias"` -> `estimated_days` (`INTEGER > 0`).
5. **PROGRESSO %:** remover `%`, trocar `,` por `.` (trata ITEM 4 = `"66,7"` sem `%`) -> `NUMERIC(5,2)` entre `0` e `100`.
6. **DATA: INÍCIO / DATA: FIM:** converter `dd/mm/yyyy` para `DATE` ISO; converter `"SEM DATA FINAL CADASTRADA"` (12/30 linhas = 40%) ou vazio para `NULL` em `end_date`.
7. **Prioridade:** 100% zerada (`0` em 30/30) -> substituir por `priority_score` determinístico baseado em Impacto, Urgência e Esforço.

Normalizações complementares aplicadas pelo sanitizer:

- **Cabeçalhos:** mapeados de forma resiliente (strip, sem acento, uppercase, pontuação e espaços colapsados; ex.: `DATA: INÍCIO` -> `DATA INICIO`). O cabeçalho é procurado nas 10 primeiras linhas da aba `Projetos`. Colunas obrigatórias: `ITEM`, `PROJETO`, `OBJETIVO`, `ÁREA`, `SOLICITANTE`, `RESPONSÁVEL`, `STATUS`, `IMPACTO`, `URGÊNCIA`, `ESFORÇO`, `EXIGE DEDICAÇÃO EXCLUSIVA?`, `PRAZO ESTIMADO`, `DATA: INÍCIO`, `DATA: FIM`, `PROGRESSO %`; `PRIORIDADE` e `OBSERVAÇÃO` são opcionais. Aba ou coluna obrigatória ausente aborta a execução (`FAILED`).
- **Status:** `Planejamento` -> `PLANNING`, `Em andamento` -> `IN_PROGRESS`, `Pausado` -> `PAUSED`, `Concluído` -> `COMPLETED`, `Cancelado` -> `CANCELLED` (variações de caixa, acento e gênero aceitas).
- **Textos:** `project_name`, `objective`, `requester_name`, `owner_name` com strip e espaços colapsados (vazio rejeita a linha); `observation` vazia -> `NULL`.
- **Datas:** `date`/`datetime` do Excel, `dd/mm/yyyy` ou ISO; `start_date` ausente ou inválida rejeita a linha.
- **Progresso:** células numéricas com formato percentual do Excel (ex.: `0.667` exibido como `66,7%`) são multiplicadas por 100 antes da validação.
- **`source_hash`:** SHA-256 (64 hex) do JSON canônico (`sort_keys=True`) dos campos saneados (inclui `priority_score`, exclui o número da linha); variações cosméticas que saneiam para o mesmo valor geram o mesmo hash.

### Fórmula Oficial de `priority_score` (`app/domain/priority.py`)

| Peso | `LOW` | `MEDIUM` | `HIGH` | `CRITICAL` / `VERY_HIGH` |
| ---- | ----- | -------- | ------ | ------------------------ |
| `impact_w` | 1 | 2 | 3 | 4 (`CRITICAL`) |
| `urgency_w` | 1 | 2 | 3 | 4 (`CRITICAL`) |
| `effort_w` | 1 | 2 | 3 | 4 (`VERY_HIGH`) |

```text
priority_score = ((impact_w * 0.45) + (urgency_w * 0.40) + ((5 - effort_w) * 0.15)) / 4 * 100
```

- Resultado normalizado em `25.00..100.00`, calculado com `Decimal` e quantizado em 2 casas (`ROUND_HALF_UP`), compatível com `NUMERIC(5,2)`.
- Esforço entra invertido (`5 - effort_w`): menor esforço eleva a prioridade.
- Exemplos: `CRITICAL/CRITICAL/LOW` = `100.00`; `HIGH/MEDIUM/MEDIUM` = `65.00`; `LOW/LOW/VERY_HIGH` = `25.00`.

### Idempotência e Quarentena (`loader.py`)

- Cada execução cria um registro em `ingestion_runs` (`status=RUNNING`, `executed_by=NULL` via CLI, `file_hash` = SHA-256 dos bytes do arquivo) antes do processamento.
- Upsert transacional via `INSERT ... ON CONFLICT (external_item_code) DO UPDATE ... WHERE demands.source_hash IS DISTINCT FROM EXCLUDED.source_hash RETURNING (xmax = 0) AS inserted`: linha retornada com `inserted=true` -> `rows_inserted`; `inserted=false` -> `rows_updated` (atualiza `updated_at`); nenhuma linha retornada -> `rows_unchanged` (sem alterar `updated_at`). `created_at`/`created_by` nunca são sobrescritos.
- `areas.id` é resolvido pelos 5 códigos canônicos do seed (erro claro e `FAILED` se a tabela `areas` não estiver populada); `people` é garantida por `INSERT ... ON CONFLICT (full_name) DO NOTHING`.
- Deduplicação intralote no sanitizer (mantém última ocorrência válida do mesmo `ITEM` e registra alerta no log com apenas `ITEM` e números de linha, sem PII). Ocorrências descartadas não entram em `ingestion_errors` nem nos contadores de gravação.
- Cada linha é gravada sob `SAVEPOINT`; violação de restrição no banco isola apenas aquela linha em `ingestion_errors`.
- Status final da execução: `SUCCESS` (`rows_rejected = 0`), `PARTIAL` (válidas e rejeitadas), `FAILED` (0 válidas ou erro fatal; em erro fatal nenhuma alteração em `demands` é confirmada).
- Reexecutar a mesma planilha 2x resulta em `rows_inserted=0`, `rows_updated=0`, `rows_unchanged=30`.
- Linhas inválidas são isoladas em `ingestion_errors` (`raw_payload` JSONB + `error_reason`) sem abortar linhas válidas do lote.

## 2. As 4 VIEWs Analíticas (Schema `analytics` — Migration `002_analytics_views`)

Nenhuma VIEW referencia `public.users`:

1. **`analytics.vw_priority_and_portfolio_ranking`**: ranking determinístico (`DENSE_RANK()`) das demandas ativas, faixas `P1 - Crítica` a `P4 - Baixa` e visão de priorização do portfólio.
2. **`analytics.vw_workload_by_owner_and_area`**: carga ativa, concluída e cancelada, soma de `estimated_days` ativo, contagem de críticas e flag `has_exclusive_conflict` (`>= 2` demandas ativas com dedicação exclusiva por responsável).
3. **`analytics.vw_schedule_and_delivery_risk`**: classificação de risco (`CONCLUIDA`, `CANCELADA`, `SEM_DATA_FINAL`, `ATRASADA`, `VENCE_EM_7_DIAS`, `NO_PRAZO`), `days_overdue`, `calendar_duration_days` e `schedule_overrun_days` (`calendar_duration_days - estimated_days`).
4. **`analytics.vw_data_quality_and_anomalies`**: flags de governança (`completed_below_100_pct`, `completed_without_end_date`, `planning_with_progress`, `active_without_end_date`, `observation_blocker_detected`), `anomaly_count` e `anomaly_summary`.

## 3. Contratos da API REST (`/api/v1`)

- **Saúde:** `GET /health` -> executa `SELECT 1` (`200 OK` ou `503 Service Unavailable`).
- **Auth:** `POST /api/v1/auth/login` (retorna JWT), `GET /api/v1/auth/me` (nunca serializa `password_hash`).
- **Demandas:** `GET /api/v1/demands` (paginação + filtros por área, status, responsável e busca), `GET /api/v1/demands/{id}`, `POST`, `PUT`/`PATCH`, `DELETE` (mutações restritas a `admin`; `viewer` recebe `403`).
- **Insights:** `GET /api/v1/insights/priority`, `/workload`, `/schedule-risk`, `/anomalies` (leitura das 4 VIEWs para `admin` e `viewer`).
- **Contrato padrão de erro:** `{ "code": "...", "message": "...", "details": ..., "request_id": "..." }` — sem stack traces ou SQL bruto.
