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
