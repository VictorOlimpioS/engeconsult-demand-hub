# Registro de Revisão de IA (AI Review Log)

## Propósito

Este arquivo funciona como um diário vivo para documentar falhas identificadas e correções aplicadas sobre sugestões geradas por ferramentas de Inteligência Artificial ao longo do desenvolvimento do projeto.

Os registros acumulados aqui servem como evidência prática e base direta para a **resposta #4 do `README.md`** (governança, revisão crítica e mitigação de riscos no uso de IA durante o ciclo de engenharia).

Sempre que uma sugestão de IA apresentar problemas de segurança, SQL, tipagem, arquitetura ou aderência aos requisitos e precisar ser corrigida manualmente ou via nova iteração, adicione uma nova entrada usando o template abaixo.

---

## Template de Registro

Copie o bloco abaixo para cada nova ocorrência:

```markdown
### [YYYY-MM-DD] - Título curto do incidente/correção

- **Data:** YYYY-MM-DD
- **História/PR:** #N (link ou identificador da história/PR)
- **Ferramenta de IA:** Nome da ferramenta / modelo utilizado
- **O que a IA sugeriu:** Resumo objetivo do trecho de código, consulta, decisão técnica ou configuração proposta pela IA.
- **Falha identificada (segurança/SQL/tipagem/arquitetura):** Categoria principal e explicação técnica clara do problema encontrado.
- **Correção aplicada:** O que foi alterado para corrigir o problema e como a correção foi validada (teste, lint, revisão manual).
```

---

## Registros

<!-- Adicione novos registros abaixo em ordem cronológica inversa (mais recente no topo). -->
