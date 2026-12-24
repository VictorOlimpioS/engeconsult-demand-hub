# Glossário de Domínio e Anomalias Auditadas

## 1. Áreas Canônicas (5)

| Código            | Nome            | Grafias unificadas na planilha (total = 30)                         |
| ----------------- | --------------- | ------------------------------------------------------------------- |
| `TI`              | TI              | `TI` (3), `ti` (3), `T.I` (1), `t.i.c` (3) -> 10 registros          |
| `SEGURANCA`       | Segurança       | `Segurança`, `SEGURANÇA`, `segurança` -> 9 registros                |
| `BANCO_DE_DADOS`  | Banco de Dados  | `Banco de Dados`, `BANCO DE DADOS`, `banco de dados` -> 5 registros |
| `DESENVOLVIMENTO` | Desenvolvimento | `Desenvolvimento`, `desenvolvimento` -> 4 registros                 |
| `INFRAESTRUTURA`  | Infraestrutura  | `Infraestrutura` -> 2 registros                                     |

## 2. Domínios Fechados (CHECK Constraints)

- **`status`**: `PLANNING`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `CANCELLED`
  - Demandas consideradas **ativas** nas VIEWs: `PLANNING`, `IN_PROGRESS`, `PAUSED`.
- **`impact`**: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
- **`urgency`**: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`
- **`effort`**: `LOW`, `MEDIUM`, `HIGH`, `VERY_HIGH`
- **`role`**: `admin` (leitura e escrita), `viewer` (somente leitura)
- **`ingestion_runs.status`**: `RUNNING`, `SUCCESS`, `PARTIAL`, `FAILED`

## 3. Entidades e Regras-Chave

- **`people`:** tabela única para solicitantes (`requester_id`) e responsáveis (`owner_id`), evitando duplicação cadastral quando a mesma pessoa atua nos dois papéis.
- **`priority_score`:** pontuação numérica determinística calculada no servidor a partir dos pesos de `impact`, `urgency` e `effort`, substituindo o valor `0` da planilha original. Fórmula oficial e pesos em `knowledge/contracts/api-and-views.md` (seção "Fórmula Oficial de `priority_score`").
- **Quarentena (`ingestion_errors`):** tabela que guarda o JSON bruto e o motivo de rejeição de linhas inválidas sem interromper o restante da carga.

## 4. As 5 Anomalias Reais de Negócio Encontradas em `download.xlsx`

1. **Concluído inconsistente (6/6 = 100%):** todos têm `progress_pct < 100%` (ITEMs 6=7%, 23=20%, 11=29%, 27=33%, 31=96%, 34=96%); ITEM 27 está Concluído sem `DATA: FIM` e com observação de andamento; ITEM 6 está Concluído, 7% e bloqueado por SSL.
2. **Planejamento com progresso > 0% (6/6 = 100%):** varia de 15% a 78% (ITEM 14), indicando controle manual defasado.
3. **Conflito físico de dedicação exclusiva:** responsáveis com múltiplas demandas ativas marcadas como `exclusiva = true` — Bill Gates (3), Bjarne Stroustrup (2 dentro de 6 ativas, 3 críticas) e Linus Torvalds (2).
4. **Risco severo de prazo e estouro de estimativa:** das 17 demandas não finalizadas, 10 estão vencidas (datas em 2025) e 7 não têm `end_date`; nas 18 com `end_date`, a duração de calendário vai de 43 a 188 dias contra estimativas de 5 a 30 dias (estouro em 100% dos casos).
5. **Bloqueios ocultos e ruído cadastral:** 19/30 observações citam bloqueios/pendências; 9 casos de autossolicitação (`SOLICITANTE == RESPONSÁVEL`); `OBJETIVO` frequentemente repete nomes de outros projetos.
