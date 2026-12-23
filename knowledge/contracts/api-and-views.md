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

### Idempotência e Quarentena (`loader.py`)

- Upsert transacional via `INSERT ... ON CONFLICT (external_item_code) DO UPDATE` quando `source_hash` (SHA-256) difere; skip como `unchanged` quando `source_hash` é idêntico.
- Deduplicação intralote no sanitizer (mantém última ocorrência válida do mesmo `ITEM` e registra alerta).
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
