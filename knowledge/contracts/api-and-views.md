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

Premissas transversais de negócio e segurança:

- **Isolamento analítico (LGPD):** nenhuma VIEW no schema `analytics` referencia `public.users`; todas leem exclusivamente `public.demands`, `public.areas` e `public.people` com nomes explicitamente qualificados (`public.*`).
- **Backlog comprometido (demandas ativas):** considera-se ativa toda demanda com `status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')`. Demandas `PAUSED` permanecem no backlog comprometido por ainda reterem compromisso de entrega e capacidade alocada até retomada ou cancelamento formal; apenas `COMPLETED` e `CANCELLED` saem da carga ativa.
- **Colunas de janela não aditivas para BI:** colunas calculadas com `OVER (PARTITION BY ...)` repetem o valor agregado em cada linha da partição e **não devem ser somadas (`SUM`)** em ferramentas de BI (Power BI / Metabase): usar `MAX`/`AVG` por chave de partição ou deduplicar antes de totalizar. São elas: `project_demand_count`, `project_active_demand_count`, `project_avg_priority_score` (VIEW 1) e `owner_total_active_exclusive_demands` (VIEW 2).
- **Dias corridos (`calendar_duration_days`):** `end_date - start_date` representa duração em **dias corridos** (calendário, incluindo fins de semana e feriados), enquanto `estimated_days` representa o prazo estimado informado na planilha; logo `schedule_overrun_days = calendar_duration_days - estimated_days` mede a folga/extrapolação de calendário frente à estimativa (pode ser negativo quando a janela de calendário é menor que o estimado).

### 2.1 `analytics.vw_priority_and_portfolio_ranking`

- **Grão:** 1 linha por demanda (`public.demands`).
- **Faixas de prioridade (`priority_band`):** reaproveita `public.demands.priority_score` já persistido (sem recalcular fórmula no SQL):
  - `>= 85.00` -> `'P1 - Crítica'`
  - `>= 65.00` -> `'P2 - Alta'`
  - `>= 45.00` -> `'P3 - Média'`
  - `< 45.00` -> `'P4 - Baixa'`
- **Ranking ativo (`active_priority_rank`):** `DENSE_RANK() OVER (PARTITION BY (status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')) ORDER BY priority_score DESC, estimated_days ASC)` para demandas ativas e `NULL` para `COMPLETED`/`CANCELLED`, garantindo que demandas encerradas de nota alta nunca empurrem a 1ª demanda ativa para rank 2.
- **Colunas:** `demand_id`, `external_item_code`, `project_name`, `objective`, `area_code`, `area_name`, `requester_name`, `owner_name`, `status`, `is_active`, `impact`, `urgency`, `effort`, `priority_score`, `priority_band`, `active_priority_rank`, `requires_exclusive_dedication`, `estimated_days`, `progress_pct`, `project_demand_count` *(janela não aditiva)*, `project_active_demand_count` *(janela não aditiva)*, `project_avg_priority_score` *(janela não aditiva, `ROUND(..., 2)`)*.

### 2.2 `analytics.vw_workload_by_owner_and_area`

- **Grão:** 1 linha por par (`owner_id`, `area_id`).
- **Regras:** `active_estimated_days` soma `estimated_days` apenas das ativas (`0` quando sem ativas); `critical_active_demands` conta ativas com `impact = 'CRITICAL' OR urgency = 'CRITICAL'`; `has_exclusive_conflict` é `TRUE` quando `owner_total_active_exclusive_demands >= 2` somando todas as áreas do responsável.
- **Colunas:** `owner_id`, `owner_name`, `area_code`, `area_name`, `total_demands`, `active_demands`, `completed_demands`, `cancelled_demands`, `active_estimated_days`, `critical_active_demands`, `active_exclusive_demands`, `owner_total_active_exclusive_demands` *(janela não aditiva por `owner_id`)*, `has_exclusive_conflict`.

### 2.3 `analytics.vw_schedule_and_delivery_risk`

- **Grão:** 1 linha por demanda (`public.demands`).
- **Classificação (`schedule_risk_status`, ordem estrita):** `COMPLETED` -> `'CONCLUIDA'`, `CANCELLED` -> `'CANCELADA'`, `end_date IS NULL` -> `'SEM_DATA_FINAL'`, `end_date < CURRENT_DATE` -> `'ATRASADA'`, `end_date <= CURRENT_DATE + 7` -> `'VENCE_EM_7_DIAS'`, senão `'NO_PRAZO'`.
- **Métricas de prazo:** `days_overdue` (`(CURRENT_DATE - end_date)::INTEGER` apenas para ativa vencida, senão `0`), `calendar_duration_days` (`(end_date - start_date)::INTEGER` ou `NULL`), `schedule_overrun_days` (`((end_date - start_date) - estimated_days)::INTEGER` ou `NULL`).
- **Colunas:** `demand_id`, `external_item_code`, `project_name`, `area_code`, `area_name`, `owner_name`, `status`, `start_date`, `end_date`, `estimated_days`, `progress_pct`, `schedule_risk_status`, `days_overdue`, `calendar_duration_days`, `schedule_overrun_days`.

### 2.4 `analytics.vw_data_quality_and_anomalies`

- **Grão:** 1 linha por demanda (`public.demands`), preservando linhas limpas (`anomaly_count = 0`, `has_anomaly = FALSE`, `anomaly_summary IS NULL`) para cálculo de KPI de conformidade.
- **As 5 flags de governança:**
  1. `completed_below_100_pct`: `status = 'COMPLETED' AND progress_pct < 100`
  2. `completed_without_end_date`: `status = 'COMPLETED' AND end_date IS NULL`
  3. `planning_with_progress`: `status = 'PLANNING' AND progress_pct > 0`
  4. `active_without_end_date`: `status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED') AND end_date IS NULL`
  5. `observation_blocker_detected`: detecção regex case-insensitive de bloqueio/pendência/atraso/falha em `observation` com filtro explícito de negação (`sem`/`nenhum(a)` + termo).
- **Colunas:** `demand_id`, `external_item_code`, `project_name`, `area_code`, `area_name`, `owner_name`, `status`, `end_date`, `progress_pct`, `observation`, `completed_below_100_pct`, `completed_without_end_date`, `planning_with_progress`, `active_without_end_date`, `observation_blocker_detected`, `anomaly_count` (`0..5`), `has_anomaly`, `anomaly_summary` (`NULLIF(CONCAT_WS('; ', ...), '')` em PT-BR).

## 3. Contratos da API REST (`/api/v1`)

### 3.1 Saúde

- `GET /health` -> executa `SELECT 1` (`200 OK` com `{"status": "ok", "database": "connected"}` ou `503 Service Unavailable` com `{"status": "degraded", "database": "disconnected"}`).

### 3.2 Autenticação e RBAC (US-08)

- **`POST /api/v1/auth/login`**:
  - Request JSON (`LoginRequest`): `{"username": str (1..100), "password": str (1..256)}` (preserva espaços da senha).
  - Resposta `200 OK` (`TokenResponse`): `{"access_token": "<jwt>", "token_type": "bearer", "expires_in": <segundos>}`.
  - Erro `401 Unauthorized`: header `WWW-Authenticate: Bearer` e corpo padrão com `code: "INVALID_CREDENTIALS"` e `message: "Credenciais invalidas."` — resposta idêntica para usuário inexistente, senha incorreta ou conta inativa (equalização de tempo via Argon2id).
  - Erro `422 Unprocessable Entity`: `code: "VALIDATION_ERROR"` sem ecoar `input` ou `ctx` (nunca expõe a senha enviada).
- **`GET /api/v1/auth/me`**:
  - Protegido por `Authorization: Bearer <jwt>` (`get_current_user`).
  - Resposta `200 OK` (`UserResponse`): `id`, `username`, `role`, `is_active`, `created_at` — nunca serializa `password_hash`.
  - Erro `401 Unauthorized`: header `WWW-Authenticate: Bearer` e corpo padrão com `code: "UNAUTHORIZED"` quando o header está ausente/malformado ou o token é inválido, expirado ou associado a conta inativa/removida.
- **Dependências de autorização (`app/api/deps.py`)**:
  - `get_current_user`: valida o Bearer JWT (algoritmo `HS256`, assinatura, expiração e claim `sub` como UUID) e recarrega o usuário ativo (`is_active = TRUE`) no PostgreSQL.
  - `require_roles(*allowed_roles)`: exige `get_current_user` e valida `user.role` persistido no PostgreSQL (rebaixamento pós-emissão tem efeito imediato, retornando `403 Forbidden` com `code: "FORBIDDEN"`).

### 3.3 Demandas e Insights (US-09)

- **Demandas (`/api/v1/demands`)** — todas as rotas exigem `Authorization: Bearer <jwt>`; mutações exigem `role = "admin"` (`viewer` recebe `403 FORBIDDEN`):
  - `GET /api/v1/demands` (`admin` e `viewer`): paginação (`page >= 1`, padrão `1`; `page_size` `1..100`, padrão `20`), filtros (`area_code`, `status`, `owner`, `search`) e ordenação (`sort_by` em `priority_score`, `created_at`, `start_date`, `project_name`, `progress_pct`, `estimated_days`, padrão `priority_score`; `sort_order` em `asc` | `desc`, padrão `desc`). Resposta `200 OK` (`DemandListResponse`): `{"items": [...], "total": int, "page": int, "page_size": int, "total_pages": int}`.
  - `GET /api/v1/demands/{demand_id}` (`admin` e `viewer`): retorna `DemandResponse` (`200 OK`) ou `404 DEMAND_NOT_FOUND`.
  - `POST /api/v1/demands` (`admin`): cria demanda (`201 Created`), calcula `priority_score` no servidor, grava `created_by` e `updated_by` a partir do JWT autenticado (ignorando campos de auditoria/score enviados pelo cliente), valida `end_date >= start_date` e resolve/cria registros em `public.people` para `requester_name` e `owner_name`. Retorna `409 DEMAND_CONFLICT` em duplicidade de `external_item_code`.
  - `PUT /api/v1/demands/{demand_id}` (`admin`): substituição completa (`200 OK`), recalcula `priority_score`, preserva `created_at`/`created_by` e atualiza `updated_by`/`updated_at`; retorna `404 DEMAND_NOT_FOUND` ou `409 DEMAND_CONFLICT`.
  - `PATCH /api/v1/demands/{demand_id}` (`admin`): atualização parcial (`200 OK`), rejeita `null` em campos obrigatórios (`422 VALIDATION_ERROR`), valida `end_date >= start_date` sobre o estado resultante, recalcula `priority_score`, preserva `created_at`/`created_by` e atualiza `updated_by`/`updated_at`.
  - `DELETE /api/v1/demands/{demand_id}` (`admin`): remove demanda (`204 No Content`), retorna `404 DEMAND_NOT_FOUND` se inexistente ou `409 DEMAND_CONFLICT` quando `status == "IN_PROGRESS"` (exigindo pausar ou cancelar a demanda antes da exclusão).
- **Pessoas (`/api/v1/people`)** — leitura para `admin` e `viewer` (`Authorization: Bearer <jwt>` via `get_current_user`; `401 UNAUTHORIZED` sem token):
  - `GET /api/v1/people`: consulta exclusivamente `public.people` (nunca `public.users`), aceita query opcional `search` (`max_length=200`, filtro case-insensitive com escape literal de `%`, `_` e `\`), ordena alfabeticamente por `full_name ASC` e retorna `200 OK` no envelope `{"items": [{"id": int, "full_name": str}], "total": int}`. Novos nomes enviados em `POST`/`PUT`/`PATCH /api/v1/demands` passam a constar automaticamente na listagem via `get_or_create`.
- **Insights (`/api/v1/insights/*`)** — leitura para `admin` e `viewer` sobre as 4 VIEWs do schema `analytics` (nunca expõem colunas de `public.users`), respondendo `200 OK` no envelope `{"items": [...], "total": int}`:
  - `GET /api/v1/insights/priority`: filtros `only_active` (`bool`), `area_code`, `priority_band`.
  - `GET /api/v1/insights/workload`: filtros `only_conflicts` (`bool`), `area_code`.
  - `GET /api/v1/insights/schedule-risk`: filtros `risk_status` (`CONCLUIDA`, `CANCELADA`, `SEM_DATA_FINAL`, `ATRASADA`, `VENCE_EM_7_DIAS`, `NO_PRAZO`), `area_code`.
  - `GET /api/v1/insights/anomalies`: filtros `only_anomalies` (`bool`), `area_code`.

### 3.4 Contrato Padrão de Erro

Todas as respostas de erro HTTP (`HTTPException` / `StarletteHTTPException`), validação (`RequestValidationError`) e falhas internas não tratadas (`Exception` -> `500 Internal Server Error`) retornam JSON no formato:

```json
{
  "code": "STRING_CODE",
  "message": "Mensagem segura em PT-BR",
  "details": null,
  "request_id": "uuid-ou-header-propagado"
}
```

- **Header `X-Request-ID`:** resolvido pelo middleware global no início da requisição (`^[A-Za-z0-9._:-]{1,128}$`; entradas vazias, fora do padrão ou com mais de 128 caracteres recebem fallback UUID v4), reutilizado em `request.state.request_id` pelos handlers e garantido no header `X-Request-ID` de todas as respostas (`2xx`, `4xx`, `5xx`).
- **Preservação de headers:** headers específicos da exceção (como `WWW-Authenticate: Bearer` em `401`) são preservados na resposta.
- **Mapeamento padrão de `code`:** `401 -> UNAUTHORIZED` (ou `INVALID_CREDENTIALS` no login), `403 -> FORBIDDEN`, `404 -> NOT_FOUND` (ou `DEMAND_NOT_FOUND` em demandas), `409 -> DEMAND_CONFLICT`, `422 -> VALIDATION_ERROR`, `500 -> INTERNAL_SERVER_ERROR`, fallback `HTTP_ERROR`.
- **Handler global `500`:** retorna status `500`, `code: "INTERNAL_SERVER_ERROR"`, `message: "Erro interno no servidor."`, `details: null`, `request_id` e header `X-Request-ID`, sem vazar stack trace, mensagem crua da exceção ou SQL.
- **Segurança:** respostas `422` incluem em `details` apenas `loc`, `msg` e `type` (removendo `input` e `ctx`); nenhuma resposta expõe stack traces, SQL bruto, segredos ou senhas.

### 3.5 Observabilidade e Logs JSON Estruturados (LGPD)

- **Middleware global (`app/main.py`) + logging (`app/core/logging.py`):**
  - `configure_logging()` (idempotente) configura o logger `app.http` e o logger raiz com `JsonLogFormatter` em `stderr`, emitindo exatamente 1 linha JSON válida por evento, sem emojis.
  - Cada requisição HTTP emite exatamente 1 evento `event="http_request"` contendo: `timestamp` (UTC ISO-8601), `level`, `logger`, `event`, `request_id`, `method`, `path`, `status_code`, `duration_ms`, `user_id` (`str | None`) e `user_role` (`str | None`).
  - `get_current_user` grava `request.state.user_id` e `request.state.user_role` somente após autenticação válida (nunca grava `username`, e-mail, token ou senha).
  - Em falhas `500`, o handler global registra um evento estruturado `event="unhandled_exception"` (`level="ERROR"`, `request_id`, `method`, `path`, `exception_type`, `user_id`, `user_role`) sem expor payload, segredos, stack trace ou mensagem crua.
- **Política LGPD e redação:**
  - `redact_sensitive_data()` mascara recursivamente (case-insensitive) as chaves `authorization`, `password`, `password_hash`, `token`, `access_token`, `secret`, `jwt_secret_key`, `cookie`, `set-cookie` e `x-api-key` com `"[REDACTED]"`.
  - O middleware nunca registra headers (`Authorization`, `Cookie`), query strings, corpo da requisição, senhas, tokens JWT ou PII.
