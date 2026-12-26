# Roteiro de Uso e Validação Manual — Engeconsult Demand Hub

Este guia prático permite validar o sistema de ponta a ponta em cerca de 5 minutos com a stack local em execução (`docker compose up --build -d` e carga inicial concluída).

Pré-requisitos:

- Stack ativa e saudável em `http://localhost` (`db`, `backend` e `frontend` em estado `healthy`).
- Credenciais locais configuradas no seu `.env` (`SEED_ADMIN_USER` / `SEED_ADMIN_PASSWORD` e `SEED_VIEWER_USER` / `SEED_VIEWER_PASSWORD`).

---

## Demonstração e Guia Rápido de Uso

O tour abaixo (~57s) foi gravado por uma rotina automatizada em **Playwright** sobre o ambiente Docker local e serve também como um guia visual rápido de uso da plataforma. Ele percorre login, a diferença entre os perfis `admin` e `viewer`, filtros, `Insights` com correção inline recalculando sem F5, drill-down, modal somente leitura e responsividade em Tablet (`768px`) e Mobile (`390px`).

https://github.com/user-attachments/assets/2f8de81f-2028-4bf7-bfaa-d1e0e444a397

---

## Etapa 1 — Login e Sessão (`/login`)

1. Abra uma janela do navegador em `http://localhost/demands` sem estar autenticado.
2. Confirme que o `ProtectedRoute` redireciona automaticamente para `http://localhost/login`.
3. Tente entrar com uma senha incorreta e observe o alerta `Usuário ou senha inválidos.` (`HTTP 401`, sem revelar se o usuário existe).
4. Informe as credenciais de `admin` configuradas no seu `.env` e clique em **Entrar**.
5. Já dentro de `/demands`, pressione **F5** (recarregar a página) e confirme que a sessão continua ativa: o `AuthProvider` revalida o token salvo no `sessionStorage` chamando `GET /api/v1/auth/me` antes de liberar a tela.

![Tela de login em Desktop 1024x640](images/01-login-desktop.png)

---

## Etapa 2 — Gestão de Demandas como `admin` (`/demands`)

1. Confira o contador **30 demandas** no topo da listagem, refletindo os registros saneados da planilha, além dos controles de escrita (**+ Nova demanda** e menu **...** na coluna `AÇÕES`).
2. Teste os filtros combinados na barra **Filtros de demandas**: digite um termo em **Busca geral**, selecione uma pessoa no campo **Responsável** (`PersonCombobox` alimentado por `GET /api/v1/people`), filtre por **Área** (5 áreas canônicas) ou **Status** e ajuste o tamanho de página em **Por página**.
3. Clique em **+ Nova demanda**, preencha um projeto de teste em status **Planejamento**, informe um solicitante e um responsável pelo `PersonCombobox` (escolhendo um nome existente ou digitando um novo nome) e selecione Impacto `Crítico`, Urgência `Crítico` e Esforço `Baixo`.
4. Ao salvar, confirme que a prioridade aparece calculada automaticamente no servidor como **100,00** (o cliente não envia `priority_score` nem campos de auditoria). Edite a mesma demanda mudando o Esforço para `Muito Alto` e confirme o recálculo imediato na tabela.
5. Teste a trava de exclusão em demanda ativa: no menu **...** de uma demanda com status **Em andamento** (por exemplo, `Projeto Neoenergia`, Item `#7`), tente excluir e confirme o bloqueio (`HTTP 409 DEMAND_CONFLICT`, exigindo pausar ou cancelar a demanda antes da remoção).
6. Por fim, abra o menu **...** da demanda de teste criada no passo 3 (em **Planejamento**) e exclua-a normalmente (`HTTP 204 No Content`), deixando o portfólio limpo novamente com os 30 registros originais.

![Listagem de demandas logado como admin em Desktop 1024x640](images/02-demands-admin-desktop.png)

---

## Etapa 3 — Sala de Insights e Governança (`/insights`)

1. Clique em **Insights** no menu lateral. A página é carregada sob demanda via `React.lazy` e consulta em paralelo as 4 VIEWs do schema `analytics`.
2. No topo, observe os 4 cartões de KPI (**DEMANDAS ATIVAS**, **CONFLITOS EXCLUSIVOS**, **DEMANDAS ATRASADAS** e **CONFORMIDADE CADASTRAL**). Clique nos links de cada KPI (`Ver ranking`, `Ver conflitos`, `Ver prazos` e `Auditar anomalias`) e confirme a rolagem suave direta até a respectiva seção.
3. Clique no ícone de informação (`i`) ao lado do título de cada seção para abrir o popover **Como é calculado**, que documenta as regras de negócio, faixas de prioridade e premissas de não dupla contagem.
4. Na seção **Carga da Equipe e Conflitos Exclusivos**, clique em **Ver demandas** em qualquer responsável para validar o drill-down: o sistema navega para `/demands` com os filtros de responsável e área já aplicados na URL. Volte a `/insights` e teste também o filtro global de área no topo (**Todas as áreas**).
5. Role até **Qualidade Cadastral e Governança** e clique nos 5 cards de regras de anomalia (`Concluída com progresso < 100%`, `Concluída sem data final`, `Planejamento com progresso > 0%`, `Ativa sem data final` e `Bloqueio detectado na observação`) para filtrar a tabela de auditoria por regra específica.
6. Como `admin`, clique em **Corrigir** em uma linha da tabela de anomalias, ajuste o dado no modal (por exemplo, informe uma data final ou corrija o progresso) e salve. Observe que os contadores de conformidade, cards de regra e gráficos são recalculados na hora sem precisar pressionar F5.
7. No topo da página, abra **Exportar CSV** e baixe o **Relatório Executivo** ou a **Auditoria de Anomalias**. Abra o arquivo em um editor de texto ou planilha e confirme o formato UTF-8 limpo e a proteção contra Formula Injection (células iniciadas por `=`, `+`, `-` ou `@` são neutralizadas antes da gravação).

![Visão geral de Insights com os 4 KPIs e gráficos em Desktop 1024x640](images/03-insights-overview-desktop.png)

![Seção de Qualidade Cadastral e Governança com cards de regras e botão Corrigir em Desktop 1024x640](images/04-insights-anomalies-desktop.png)

---

## Etapa 4 — Visão `viewer` e RBAC Real

1. Abra o menu do usuário no canto superior direito (`AD`) e clique em **Sair**.
2. Faça login novamente usando as credenciais de `viewer` definidas no seu `.env`.
3. Em `/demands`, verifique o RBAC visual aplicado na interface:
   - O avatar no topo exibe `VI`.
   - O botão **+ Nova demanda** desaparece e dá lugar ao selo **Somente leitura**.
   - Na última coluna da tabela, o menu de editar/excluir é substituído pelo botão **Ver detalhes**.
4. Navegue até `/insights` e confirme que `viewer` continua podendo analisar indicadores, usar drill-down e exportar CSV, mas o botão **Corrigir** não é exibido.
5. Para comprovar que a autorização também é garantida no servidor (e não apenas escondida no frontend), execute uma tentativa de criação autenticada com o token JWT do `viewer` e confirme a resposta `HTTP 403 Forbidden` (`code: "FORBIDDEN"`):

```bash
curl -i -X POST http://localhost/api/v1/demands \
  -H "Authorization: Bearer <TOKEN_VIEWER>" \
  -H "Content-Type: application/json" \
  -d '{"project_name":"Teste RBAC","objective":"Validar 403","area_code":"TI","requester_name":"Solicitante","owner_name":"Responsavel","status":"PLANNING","impact":"LOW","urgency":"LOW","effort":"LOW","requires_exclusive_dedication":false,"estimated_days":5,"start_date":"2026-01-10","progress_pct":"0.00"}'
```

![Listagem de demandas logado como viewer em Desktop 1024x640](images/05-demands-viewer-desktop.png)

---

## Etapa 5 — Responsividade nos 3 Breakpoints

Valide a adaptação de layout no DevTools do navegador (ou redimensionando a janela) em **Desktop (`1440px`)**, **Tablet (`768px`)** e **Mobile (`390px`)**:

- **Navegação (`AppShell`):** no Desktop, a barra lateral fica fixa à esquerda exibindo `Demandas` e `Insights`. Em Tablet e Mobile, ela recolhe automaticamente no botão hambúrguer (`Abrir menu`) no topo esquerdo, abrindo um drawer lateral sobreposto quando acionado.
- **Tela `/demands`:** no Desktop, os 5 filtros ficam em uma linha horizontal com a tabela completa abaixo; no Tablet, os filtros quebram de forma equilibrada mantendo a tabela rolável horizontalmente; no Mobile, o botão `+ Nova demanda` e todos os filtros empilham em largura total sem cortar controles.
- **Tela `/insights`:** os 4 KPIs passam de 4 colunas no Desktop para grade `2x2` no Tablet e coluna única no Mobile; o seletor de área, `Exportar CSV` e `Atualizar` empilham no Mobile e os gráficos Recharts recalculam sua largura automaticamente.

| Tela | Desktop (`1024x640`) | Tablet (`768x1024`) | Mobile (`390x844`) |
| --- | --- | --- | --- |
| `/demands` | ![Demands Desktop](images/02-demands-admin-desktop.png) | ![Demands Tablet](images/06-demands-tablet.png) | ![Demands Mobile](images/07-demands-mobile.png) |
| `/insights` | ![Insights Desktop](images/03-insights-overview-desktop.png) | ![Insights Tablet](images/08-insights-tablet.png) | ![Insights Mobile](images/09-insights-mobile.png) |

---

## Etapa 6 — Prova de Idempotência via CLI

Com os containers `db` e `backend` ativos, copie a planilha local para dentro do container (sem nunca versionar arquivos `.xlsx`) e execute a ingestão duas vezes seguidas:

```bash
docker compose cp <caminho-da-planilha.xlsx> backend:/tmp/download.xlsx

# 1a execucao (em banco recem-inicializado)
docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx

# 2a execucao imediata com o mesmo arquivo
docker compose exec -T backend python -m app.ingestion.cli --source file --path /tmp/download.xlsx
```

Resultado esperado no resumo JSON emitido em `stdout`:

- **1a execução (banco zerado):** `"status": "SUCCESS"`, `"rows_read": 30`, `"rows_inserted": 30`, `"rows_updated": 0`, `"rows_unchanged": 0`, `"rows_rejected": 0`.
- **2a execução (mesmo arquivo):** `"status": "SUCCESS"`, `"rows_read": 30`, `"rows_inserted": 0`, `"rows_updated": 0`, `"rows_unchanged": 30`, `"rows_rejected": 0`.

Caso o banco já contenha os 30 registros antes do teste, ambas as execuções devem retornar `"rows_inserted": 0`, `"rows_updated": 0` e `"rows_unchanged": 30`, provando que o `source_hash` impede duplicidade e evita atualizações desnecessárias de `updated_at`. Se quiser validar o cenário completo de carga limpa, execute `docker compose down -v` seguido de `docker compose up --build -d` (o `entrypoint.sh` reaplica migrations e seed automaticamente) e repita os dois comandos acima.
