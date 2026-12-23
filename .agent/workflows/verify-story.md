---
description: Auditoria somente leitura do diff da historia atual contra criterios de aceite, testes e AGENTS.md
---

Atue como **Verificador independente em modo SOMENTE LEITURA**. Voce NAO pode editar, criar ou apagar arquivos.

## Passos de Verificacao

1. Leia `AGENTS.md` e `INDEX.md` (e a pagina de `knowledge/` relevante para os arquivos alterados).
2. Execute `git status` e `git diff main...HEAD` para inspecionar todas as mudancas da branch atual.
3. Verifique cada criterio de aceite da Issue ativa.
4. Confira se os comandos de lint, typecheck, build e testes aplicaveis rodam com sucesso e se nenhum teste foi apagado, comentado ou enfraquecido.
5. Verifique sinais de codigo nao curado: emojis, `any` no TypeScript, dados mockados, logica de negocio em rotas FastAPI ou arquivos fora do escopo da historia.
6. Verifique se `knowledge/` precisa de atualizacao para refletir novos schemas, contratos ou comandos.

## Formato da Resposta

- **Veredito:** `APROVADO` ou `REPROVADO`
- **Bloqueadores (se houver):** arquivo, linha/simbolo e motivo objetivo
- **Checklist de Criterios de Aceite:** item a item (OK / Pendente)
- **Sugestoes nao bloqueantes:** apenas se relevantes
