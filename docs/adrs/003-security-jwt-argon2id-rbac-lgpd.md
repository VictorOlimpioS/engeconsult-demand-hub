# ADR-003: Segurança com Argon2id, JWT, RBAC no servidor e proteção LGPD

- **Status:** Aceito
- **Data:** 2026-12-26

## Contexto

O hub concentra dados operacionais do portfólio e autenticação de usuários com perfis distintos (`admin` e `viewer`). O desenho de segurança precisa impedir escalação de privilégio, evitar vazamento de credenciais ou dados pessoais em logs, respostas de erro e consultas analíticas, e usar bibliotecas ativas e compatíveis com Python 3.12.

## Decisão

Toda a política de autenticação, autorização e auditoria foi concentrada no backend:

- **Senhas com Argon2id:** o hashing usa exclusivamente `pwdlib[argon2]` em vez de `passlib`, com verificação equalizada em tempo no login para não diferenciar usuário inexistente, senha inválida ou conta inativa.
- **JWT estrito com `PyJWT`:** tokens são assinados com allowlist fechada em `HS256` e chave carregada como `SecretStr`, reduzindo risco de vazamento acidental em logs ou representações de configuração.
- **Desafio HTTP consistente:** a dependência de autenticação usa `HTTPBearer(auto_error=False)` para devolver `401 Unauthorized` com header `WWW-Authenticate: Bearer` e o contrato padrão `{code, message, details, request_id}` tanto para ausência de token quanto para token inválido ou expirado.
- **Revalidação no PostgreSQL a cada requisição:** `get_current_user` e `require_roles` consultam o estado atual de `is_active` e `role` no banco em vez de confiar cegamente nos claims do JWT, garantindo efeito imediato para bloqueio de conta ou rebaixamento de perfil.
- **RBAC imposto no servidor:** mutações exigem `admin` nas rotas FastAPI (`viewer` recebe `403`); o frontend apenas espelha essas permissões para esconder controles indisponíveis.
- **Auditoria e score server-side:** `created_at`, `updated_at`, `created_by`, `updated_by` e `priority_score` são sempre resolvidos no servidor a partir do usuário autenticado e das regras de domínio, ignorando campos enviados pelo cliente.
- **Observabilidade alinhada à LGPD:** logs são emitidos em JSON estruturado com `X-Request-ID` sanitizado (regex restrita com fallback UUID v4) e redação recursiva de chaves sensíveis, sem registrar `Authorization`, cookies, payloads, senhas ou PII; erros `422` omitem `input`/`ctx` e erros `500` não expõem stack trace nem SQL. Além disso, a camada `analytics` não referencia `public.users`.

## Alternativas descartadas

- **`passlib` legado:** projeto sem manutenção ativa e com atritos conhecidos frente ao Python 3.12 e versões atuais de `bcrypt`.
- **Confiar apenas no claim `role` do JWT até expirar:** manteria usuários desativados ou rebaixados operando com privilégios antigos durante toda a janela de validade do token.
- **Restringir ações apenas na interface web:** protege apenas o fluxo de UI e é trivialmente contornável com requisições diretas à API.
- **Expor a API com CORS aberto:** amplia a superfície de exposição no navegador em comparação ao acesso na mesma origem via proxy reverso.

## Consequências e trade-offs

- **Custo de consulta por requisição:** revalidar o usuário no banco adiciona um `SELECT` simples por chave primária em cada chamada autenticada — impacto irrelevante no volume atual e mitigável com cache de curta duração se o tráfego crescer.
- **Contratos previsíveis para auditoria e suporte:** `X-Request-ID` correlaciona falhas entre resposta HTTP e logs JSON sem expor detalhes internos ou dados pessoais ao cliente.

### Próximos passos de hardening (fora do Code Freeze atual)

- Exigir entropia mínima de 32 bytes na validação de `JWT_SECRET_KEY` durante o carregamento das configurações.
- Endurecer `web_extractor.py` exigindo esquema `https`, rejeitando credenciais embutidas na URL e aplicando teto de bytes em streaming durante o download da planilha.
