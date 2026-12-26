# ADR-001: Modelagem relacional em 3FN e ingestão idempotente com quarentena

- **Status:** Aceito
- **Data:** 2026-12-26

## Contexto

A planilha de origem do portfólio (`download.xlsx`) concentra erros típicos de manutenção manual: grafias divergentes para áreas e campos booleanos, percentuais fora de padrão, prazos em texto livre, datas finais ausentes e a coluna de prioridade totalmente zerada. O sistema precisa consolidar esses dados em banco relacional de forma repetível, convivendo com demandas criadas manualmente via API, sem duplicar registros e sem abortar um lote inteiro por causa de uma linha corrompida.

## Decisão

O schema `public` foi estruturado em Terceira Forma Normal (3FN) com seis tabelas: `users`, `areas`, `people`, `demands`, `ingestion_runs` e `ingestion_errors`.

- **Entidade única `people`:** tanto `requester_id` quanto `owner_id` referenciam `public.people` (com `full_name` único), evitando duplicação quando a mesma pessoa atua ora como solicitante, ora como responsável.
- **`VARCHAR` com `CHECK` constraints:** todos os domínios fechados (`status`, `impact`, `urgency`, `effort`, `role` e status da carga) usam `VARCHAR` protegido por `CHECK` em vez de `ENUM` nativo do PostgreSQL, mantendo migrations Alembic diretas e reversíveis em `alembic downgrade`.
- **Cálculo determinístico de prioridade:** a coluna zerada da planilha é descartada e substituída por `priority_score` calculado em `app/domain/priority.py` com aritmética `Decimal` (pesos para impacto, urgência e esforço invertido), persistido em `NUMERIC(5,2)`.
- **Saneamento puro em `sanitizer.py`:** todas as regras de normalização (cabeçalhos, enums, áreas canônicas, booleanos, prazos, percentuais, datas e deduplicação intralote) ficam em funções puras sem dependência de banco ou rede, garantindo testes unitários isolados e determinísticos.
- **Carga idempotente com `source_hash` e quarentena:** cada linha saneada gera um `source_hash` SHA-256 sobre o JSON canônico de seus campos. O `loader.py` executa `INSERT ... ON CONFLICT (external_item_code) DO UPDATE` condicionado a `demands.source_hash IS DISTINCT FROM EXCLUDED.source_hash`, evitando escritas desnecessárias e preservando `created_at` e `created_by`. Cada gravação roda sob `SAVEPOINT`: falhas de validação ou integridade isolam apenas a linha rejeitada em `ingestion_errors` (`raw_payload` em `JSONB` e `error_reason`), mantendo o histórico completo em `ingestion_runs`.

## Alternativas descartadas

- **Tabela única desnormalizada:** replicaria nomes de pessoas e grafias de áreas em cada registro, dificultando filtros, padronização e evolução cadastral.
- **Tabelas separadas para solicitantes e responsáveis:** duplicaria pessoas que exercem ambos os papéis e criaria divergência cadastral sem ganho funcional.
- **`ENUM` nativo do PostgreSQL:** exige manipulação cuidadosa de `ALTER TYPE` fora de certos fluxos transacionais e complica o rollback de migrations no Alembic.
- **`pandas` para leitura do Excel:** aumenta o peso da imagem e aplica inferência implícita de tipos que tende a mascarar anomalias de formato em vez de rejeitá-las de forma controlada.
- **`TRUNCATE + INSERT` a cada importação:** apagaria demandas criadas manualmente pelo CRUD, quebraria UUIDs já emitidos e destruiria a trilha de auditoria.

## Consequências e trade-offs

- **Idempotência verificável:** reexecutar a carga sobre o mesmo arquivo não cria duplicatas nem atualiza `updated_at` quando o conteúdo saneado permanece idêntico.
- **Resiliência por linha:** registros problemáticos vão para quarentena com o payload original e o motivo exato da falha, permitindo saneamento na fonte sem travar o restante do portfólio.
- **Custo de `JOIN`s e sincronia de domínios:** consultas operacionais precisam cruzar `demands` com `areas` e `people` (complexidade absorvida pela camada de serviço e pelas VIEWs analíticas), e os domínios fechados exigem disciplina para permanecer sincronizados entre `CHECK` constraints, `sanitizer.py` e schemas Pydantic.
- **Dependência da chave natural na origem:** a idempotência da planilha assume que `external_item_code` identifica de forma estável o item importado, enquanto demandas cadastradas manualmente na API permanecem com `external_item_code` e `source_hash` nulos.
