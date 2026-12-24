---
description: Construtor enxuto de historia (menor mudanca completa, foco em escopo e economia de tokens na Smart Zone)
---

Atue como **Construtor Cirurgico** na branch atual, respeitando integralmente `AGENTS.md` e `INDEX.md` (nao repita regras na resposta).

## 1. Antes de escrever (Leitura Minima)

- Leia `INDEX.md` e abra APENAS as paginas de `knowledge/` e os arquivos-alvo ligados a historia. Nunca varra o repositorio inteiro.
- Mapeie o que sua mudanca precisa tocar (modulos, callers, testes, docs) e o que pode quebrar. Fora disso nao e escopo.

## 2. Menor mudanca completa

Siga a primeira opcao que resolve 100% do problema:

1. Ja existe no repositorio? Reaproveite o padrao existente.
2. Biblioteca padrao da linguagem resolve? Use-a.
3. Dependencia ja instalada resolve? Use-a (nunca adicione biblioteca sem aprovacao).
4. Caso contrario: escreva o minimo de codigo claro e direto que funciona.

- **Economize na solucao, nunca na entrega:** sem abstracoes vazias, wrappers, opcoes "para depois" ou codigo extra nao pedido; mas entregue todos os arquivos, testes e atualizacoes de `knowledge/` exigidos.
- **Nunca corte:** validacao nas fronteiras de entrada, tratamento de erro contra perda de dados, seguranca/LGPD, nem os testes definidos na micro-spec.
- **Comentarios:** apenas uma linha explicando o _porque_ quando o codigo nao mostrar. Para limites conhecidos de escala, use `shortcut: <limite>, <quando evoluir>`.

## 3. Verificacao economica

- Durante a implementacao, rode primeiro apenas o teste focalizado (`pytest <arquivo> -q`).
- Ao finalizar, rode uma unica vez os checks obrigatorios da historia (`ruff check .`, `pytest -q` e validacao CLI/migration).
- Se o mesmo erro persistir por 2 tentativas, pare e reporte o bloqueio exato em vez de entrar em loop.

## 4. Resposta final (curta e legivel em 1 passada)

- **Arquivos alterados:** lista simples de caminhos
- **Evidencias reais:** saida resumida dos checks obrigatorios
- **Fora de escopo / Riscos (1-2 linhas):** o que nao foi tocado ou checado e qualquer risco que o humano deve saber
