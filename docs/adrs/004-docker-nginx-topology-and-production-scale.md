# ADR-004: Topologia Docker Compose + Nginx e evolução para escala de produção

- **Status:** Aceito
- **Data:** 2026-12-26

## Contexto

O projeto precisa subir localmente com um único comando, mantendo fidelidade ao comportamento de produção (mesma origem entre SPA e API, migrations aplicadas automaticamente, segredos isolados e acesso direto ao PostgreSQL para BI), sem adicionar infraestrutura distribuída que o volume atual ainda não exige. Ao mesmo tempo, a arquitetura precisa deixar claro o caminho de evolução para cargas muito maiores e operação multi-tenant.

## Decisão

A execução foi padronizada em Docker Compose com três serviços coordenados por healthchecks:

- **`db` (PostgreSQL 16):** volume persistente e porta `5432` exposta no host para consumo direto por ferramentas de BI e inspeção SQL.
- **`backend` (Python 3.12 + FastAPI):** sobe após o banco ficar saudável e executa `entrypoint.sh` idempotente (`alembic upgrade head` seguido de `python -m app.db.seed`), finalizando com `exec "$@"` para manter o Uvicorn como PID 1 e assegurar tratamento correto de sinais (`SIGTERM`).
- **`frontend` (build multi-stage Node -> Nginx):** compila os assets em `node:20-alpine` e entrega apenas os estáticos em `nginx:1.27-alpine`, atuando como proxy reverso de `/api/*` e `/health` na mesma origem (eliminando CORS no navegador) e com fallback SPA. O template do Nginx usa `NGINX_ENVSUBST_FILTER` restrito (`BACKEND_UPSTREAM` e `PORT`) para escutar em porta dinâmica IPv4/IPv6 e encaminhar upstreams HTTPS (`proxy_ssl_server_name on`), mantendo o container web com menor privilégio e sem acesso ao `.env` ou segredos da aplicação.

### Evolução planejada para produção

- **Cenário de 1 milhão de linhas:** mover a ingestão para workers assíncronos com Celery + Redis; substituir a carga linha a linha por leitura em streaming e carga em lote via `COPY` para tabela de staging seguida de merge; particionar tabelas volumosas por período; adicionar índices compostos alinhados aos filtros reais e promover as VIEWs pesadas para `MATERIALIZED VIEW`s com refresh assíncrono.
- **Cenário multi-tenant:** introduzir `tenant_id` nas entidades operacionais, ativar Row-Level Security (RLS) no PostgreSQL para garantir isolamento estrito inclusive em conexões diretas de BI, e evoluir identidade e políticas de autorização para Zitadel + Casbin.

## Alternativas descartadas

- **Expor a API com CORS aberto diretamente ao navegador:** aumenta a complexidade de segurança e cria diferenças entre desenvolvimento e produção.
- **Rodar servidor Node/Vite em produção no container `frontend`:** produz imagem maior, entrega estáticos com menor eficiência e obriga a manter camadas extras para proxy e headers de segurança.
- **Adicionar Celery, Redis ou serviços de LLM desde o início:** introduziria filas, monitoramento e pontos extras de falha sem demanda real de volume na fase atual.

## Consequências e trade-offs

- **Paridade e simplicidade operacional:** `docker compose up --build -d` entrega banco, migrations, seed, API e SPA atrás de proxy reverso em um único fluxo reprodutível, mantendo segredos restritos ao `backend`.
- **Escala horizontal das migrations:** rodar `alembic upgrade head` no `entrypoint.sh` é conveniente em instância única, mas em produção com múltiplas réplicas do backend deverá ser movido para um job dedicado de pré-deploy para evitar corrida de migrations.
- **Limite do modelo síncrono atual:** a ingestão via CLI e as VIEWs calculadas em tempo de leitura atendem com folga o portfólio atual, mas o salto para centenas de milhares de registros exige executar o roteiro assíncrono e de materialização descrito acima.
