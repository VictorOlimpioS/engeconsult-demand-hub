# ADR-002: Camada analítica isolada em VIEWs SQL no schema `analytics`

- **Status:** Aceito
- **Data:** 2026-12-26

## Contexto

O portfólio precisa alimentar simultaneamente os painéis web da aplicação (`/api/v1/insights/*`) e consultas diretas de ferramentas de BI como o Power BI. Além de priorização, carga por responsável e risco de prazo, a auditoria da planilha revelou contradições reais de negócio — como demandas marcadas como concluídas abaixo de 100%, itens em planejamento com progresso registrado, conflitos de dedicação exclusiva e bloqueios descritos em texto livre. Era necessário publicar esses indicadores com uma única definição de regra e sem expor dados de autenticação ou usuários.

## Decisão

Foi criado um schema dedicado `analytics`, versionado via Alembic (`002_analytics_views.py`), com quatro VIEWs BI-ready construídas apenas sobre `public.demands`, `public.areas` e `public.people` — sem nenhuma referência a `public.users`:

- **`analytics.vw_priority_and_portfolio_ranking`:** classifica o portfólio em faixas a partir do `priority_score` persistido e calcula `active_priority_rank` com `DENSE_RANK()` particionado pelo status ativo (`PLANNING`, `IN_PROGRESS`, `PAUSED`). Demandas `COMPLETED` e `CANCELLED` recebem `NULL` no ranking, evitando que itens encerrados de pontuação alta empurrem a primeira demanda ativa para a segunda posição.
- **`analytics.vw_workload_by_owner_and_area`:** consolida carga por par `(owner_id, area_id)` e usa `SUM(...) OVER (PARTITION BY owner_id)` para somar demandas ativas de dedicação exclusiva do responsável em todo o portfólio. Assim, `has_exclusive_conflict` detecta sobreposição real mesmo quando as demandas pertencem a áreas distintas.
- **`analytics.vw_schedule_and_delivery_risk`:** padroniza a classificação de risco de entrega, dias em atraso, duração de calendário e desvio frente ao prazo estimado.
- **`analytics.vw_data_quality_and_anomalies`:** preserva todas as demandas (incluindo linhas limpas para KPI de conformidade) e sinaliza cinco flags de governança sem alterar os dados operacionais. Para bloqueios em `observation`, aplica regex POSIX case-insensitive com trava explícita de negação (`sem`/`nenhum(a)` + termo), entregando detecção determinística diretamente em SQL.

Essa estrutura estabelece uma fronteira clara: o ETL corrige apenas problemas de formato e padronização estrutural; contradições de negócio permanecem intactas na base operacional e são expostas de forma transparente pela VIEW de qualidade.

## Alternativas descartadas

- **Calcular indicadores no frontend ou em endpoints Python ad-hoc:** criaria divergência de regra entre o dashboard web e o Power BI, além de multiplicar lógica de agregação.
- **Misturar as VIEWs no schema `public`:** poluiria o catálogo operacional e dificultaria conceder leitura de BI isolada da tabela `public.users`.
- **Corrigir contradições de negócio automaticamente no ETL:** forçar `100%` em demandas concluídas ou zerar progresso em planejamento mascararia falhas reais de controle da operação em vez de torná-las auditáveis.
- **Usar LLM na detecção de bloqueios já nesta fase:** traria custo externo, latência e não determinismo para uma regra que hoje cabe de forma simples em SQL; fica como evolução opcional caso o volume e a variedade textual justifiquem classificação semântica.

## Consequências e trade-offs

- **Fonte única de verdade e LGPD:** API e Power BI consomem exatamente as mesmas consultas, versionadas junto com o esquema do banco e isoladas de credenciais e contas de acesso.
- **Colunas de janela não aditivas em BI:** métricas produzidas com `OVER (PARTITION BY ...)` repetem o valor agregado nas linhas da partição; relatórios de BI devem usar `MAX`/`AVG` ou deduplicar pela chave antes de totalizar.
- **Limite da heurística textual:** a regex POSIX com trava de negação evita falsos positivos óbvios sem dependências externas, mas não interpreta contexto semântico complexo ou ironia, podendo exigir refinamento de padrões ou apoio de NLP/LLM no futuro.
- **Execução sob demanda:** VIEWs padrão simplificam a consistência em tempo real para o volume atual, mas exigirão migração para `MATERIALIZED VIEW` com refresh assíncrono em cenários de grande escala (detalhado no ADR-004).
