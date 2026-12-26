# Registro de Revisão de IA (AI Review Log)

## Propósito

Este arquivo funciona como um diário vivo para documentar falhas identificadas e correções aplicadas sobre sugestões geradas por ferramentas de Inteligência Artificial ao longo do desenvolvimento do projeto.

Os registros acumulados aqui servem como evidência prática e base direta para a **resposta #4 do `README.md`** (governança, revisão crítica e mitigação de riscos no uso de IA durante o ciclo de engenharia).

Sempre que uma sugestão de IA apresentar problemas de segurança, SQL, tipagem, arquitetura ou aderência aos requisitos e precisar ser corrigida manualmente ou via nova iteração, adicione uma nova entrada usando o template abaixo.

---

## Registro #1 — US-03 (Testes com mock excessivo e captura indevida de `ValueError`)

- **Data:** 2026-12-23
- **História / PR:** US-03 (PR #3)
- **Ferramenta de IA:** Antigravity (Construtor + Verificador somente leitura)
- **Sugestão da IA:** Na implementação inicial de `GET /health`, a IA substituiu toda a função `check_database_connection()` por `monkeypatch` nos dois testes (sem nunca exercitar `SELECT 1` nem o bloco `except`) e capturou `ValueError` junto com `SQLAlchemyError` na checagem do banco.
- **Problema identificado:** Os testes davam falsa sensação de cobertura (o tratamento de erro real nunca rodava) e capturar `ValueError` mascarava erro de configuração/URL inválida como falha transitória de banco (`503`).
- **Correção aplicada:** Restringi o tratamento em `backend/app/core/database.py` apenas a `SQLAlchemyError`, adicionei teste unitário exercitando `check_database_connection()` com falha real de engine e validei o `503` ao vivo parando o container `db`.

## Registro #2 — US-04 (Prefixo duplicado em `CHECK` constraints, cobertura parcial e senhas sem `SecretStr`)

- **Data:** 2026-12-23
- **História / PR:** US-04 (PR #4)
- **Ferramenta de IA:** Antigravity (Construtor + auditoria cruzada `/verify-story` e `/review-security-lgpd`)
- **Sugestão da IA:** Na migration `001_initial_schema.py`, o Construtor declarou `CheckConstraint(..., name="ck_<tabela>_<campo>")` sobre uma `Base.metadata` que já definia `naming_convention` com `"ck": "ck_%(table_name)s_%(constraint_name)s"`, cobriu nos testes de integração apenas 4 das 8 `CHECK` constraints e tipou `seed_admin_password` e `seed_viewer_password` como `str | None` em `Settings`.
- **Problema identificado:** O PostgreSQL criou constraints com prefixo duplicado (`ck_demands_ck_demands_status`, `ck_users_ck_users_role`, entre outras), 4 constraints de domínio ficaram sem prova automatizada (`impact`, `urgency`, `effort` e `ingestion_runs.status`), e senhas em `str` puro aumentavam o risco de exposição acidental em `repr(settings)` ou tracebacks.
- **Correção aplicada:** Alinhei os nomes das 8 `CHECK` constraints à `naming_convention` em `001_initial_schema.py` (validando os nomes finais no PostgreSQL após `alembic downgrade base` e `alembic upgrade head`), expandi `test_schema_and_seed.py` para cobrir todas as 8 constraints além do prefixo `$argon2id$` e dos 5 códigos canônicos no seed, e migrei as senhas do seed em `backend/app/core/config.py` para `pydantic.SecretStr`.

## Registro #3 — PR #31 (Upstream `.internal` em IPv6 incompatível com Uvicorn em IPv4)

- **Data:** 2026-12-25
- **História / PR:** PR #31 (deploy temporário de homologação na Railway)
- **Ferramenta de IA:** Assistente da Railway
- **Sugestão da IA:** Durante o ajuste do container frontend na Railway, o assistente sugeriu configurar `BACKEND_UPSTREAM=http://backend.railway.internal:8080` no Nginx para encaminhar as requisições pela rede interna.
- **Problema identificado:** A rede `.internal` da Railway trafega em IPv6, enquanto o Uvicorn do backend sobe vinculado a `0.0.0.0` (IPv4), o que causaria erro `502 Bad Gateway` no proxy reverso.
- **Correção aplicada:** Recusei a sugestão antes da aplicação. Mantive o `BACKEND_UPSTREAM` via HTTPS com `proxy_ssl_server_name on` em `frontend/nginx.conf.template`, preservei o PostgreSQL na rede privada e mantive no PR #31 apenas a escuta dinâmica da variável `PORT` em IPv4 e IPv6 no Nginx.
