# Self-host: desenho

Parte do [brief](2026-12-17-self-host-brief.md) e das decisões tomadas com o dono em 2026-12-17.

## Intenção

Qualquer pessoa que já usa Docker e terminal sobe o finance onde quiser, com
`docker compose up -d`: no próprio PC, num servidor em casa ou num VPS de qualquer provedor.
Cada um tem a sua cópia e os seus dados, e nada passa por serviço de terceiro que a pessoa não
tenha ligado.

A documentação e o código não citam nem pressupõem provedor de nuvem. O que muda de um lugar
para outro (abrir portas, instalar Docker) fica com a documentação do próprio provedor.

## Metas

- Instalar com: clonar, copiar o `.env.example`, gerar os segredos, `docker compose up -d`.
- Atualizar com: `docker compose pull && docker compose up -d`.
- Imagens prontas no GHCR para `linux/amd64` e `linux/arm64`.
- Banco Postgres no próprio servidor, com backup diário e opção de cópia criptografada para fora.
- Funcionar em qualquer endereço sem rebuild: `localhost`, Tailscale (`*.ts.net`), DuckDNS ou domínio próprio.
- E-mail opcional (SMTP, Resend ou nenhum).
- README no estilo do `entrega-ja-web`: direto, com tabelas.

## Fora do escopo agora

- **IA.** A `main` não tem o assistente. O compose só reserva o lugar (profile `ai`, variáveis
  `AI_*` comentadas); o Ollama entra quando a `feat/ai-statement-import` for juntada.
- Instalador para leigos (script interativo, painel).
- Mais de uma instância da API (o cron e o progresso do chat ficam em memória).
- A migração dos dados atuais do dono: vira um passo próprio depois, com ensaio e a regra de
  confirmar o destino antes de qualquer comando de banco.

## Anti-metas

- Telemetria ou chamada externa que a pessoa não ligou.
- Banco, API ou Ollama com porta pública. Só o Caddy fica exposto.
- Gravar arquivo enviado (extrato) em disco: o upload continua só em memória.
- Exigir rebuild da imagem para trocar de endereço.

## Abordagens consideradas

| | Como | Troca |
|---|---|---|
| **A. Mesma origem, API em `/backend` (escolhida)** | O Caddy manda `/backend/*` para a API (tirando o prefixo) e o resto para o Next. O navegador chama `/backend/api/...` (endereço relativo, gravado no build). | Sem CORS nem cookie entre origens, um só endereço (bom para o Tailscale, que dá um nome por máquina). Exige mudar o caminho do socket no app. |
| B. Subdomínios `app.` e `api.` | Dois nomes no Caddy, URL da API injetada em tempo de execução. | Precisa de domínio com subdomínios: não funciona com Tailscale nem DuckDNS simples. |
| C. Portas diferentes (443 e 8443) | Mesmo nome, API noutra porta, URL injetada em tempo de execução. | Duas portas no firewall e no Tailscale, CORS continua. |

Descartada: usar `/api` para os dois, porque o Next já usa `/api/auth/*` (next-auth e rotas
próprias) e a API Nest também tem `/api/auth/*`.

Onde fica o compose: **no repositório `finance-api`** (é o núcleo e já guarda a documentação).
Um repositório só para clonar; o `finance-app` só publica a imagem dele.

## Como fica

```
Internet / Tailscale
        │ 80/443
     [caddy] ──/backend/*──▶ [api :3001] ──▶ [db :5432 pgvector]
        │                         ▲
        └──── resto ────▶ [app :3000] (API_URL=http://api:3001/api no servidor)
                                                  [backup] ──▶ ./backups (+ S3 opcional)
```

Serviços do `docker-compose.yml` (raiz do `finance-api`):

| Serviço | Imagem | Observações |
|---|---|---|
| `db` | `pgvector/pgvector:pg17` | Volume `db-data`. Sem porta publicada. Healthcheck `pg_isready`. |
| `api` | `ghcr.io/<dono>/finance-api:${FINANCE_VERSION:-latest}` | Ao subir: roda as migrações e os seeds idempotentes, depois `node dist/main`. `TRUST_PROXY=1`. Healthcheck em `GET /api`. |
| `app` | `ghcr.io/<dono>/finance-app:${FINANCE_VERSION:-latest}` | Next `standalone`. `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `API_URL=http://api:3001/api`. |
| `caddy` | `caddy:2` | `SITE_ADDRESS` do `.env`: domínio → HTTPS automático; `:80` → HTTP (para Tailscale ou localhost). `HTTP_PORT`/`HTTPS_PORT` trocam as portas publicadas (no PC a 80 pode estar ocupada). Volumes para certificados. |
| `backup` | imagem pequena própria (postgres-client + cron) | `pg_dump` diário em `./backups`, guarda `BACKUP_KEEP_DAYS` (padrão 14). Opcional: criptografa com `age` e envia para um bucket S3-compatível, de qualquer provedor. |

Rede: `db` e `api` numa rede interna; só o `caddy` publica portas.

## Mudanças no `finance-api`

1. **Migrações de verdade.** Hoje o schema é aplicado com `drizzle-kit push` e a pasta `drizzle/`
   está vazia. Gerar a migração base a partir do schema atual e aplicar no início com o migrator do
   `drizzle-orm` (não depende do `drizzle-kit` na imagem). Documentar como marcar a base como
   aplicada num banco que veio de `push` (caso do banco atual do dono).
2. **Seeds no início, idempotentes:** regras de categoria e notificações. O admin só é criado se
   `ADMIN_EMAIL` e `ADMIN_PASSWORD` estiverem definidos e ainda não existir.
3. **E-mail opcional.** Hoje a API não sobe sem `SMTP_HOST` ou `RESEND_API_KEY`. Sem nenhum dos
   dois, ela sobe e escreve no log o link que iria por e-mail (verificação, nova senha, convite),
   com um aviso claro. O login não exige e-mail verificado, então nada trava.
4. **Cadastro aberto ou fechado:** `SIGNUP_ENABLED` (padrão `true`). Com `false`, só entra quem já
   tem conta ou convite. O README recomenda fechar depois de criar a própria conta quando a
   instância estiver na internet.
5. **Dockerfile** multi-stage (build com dev deps, runtime só com deps de produção, usuário não-root).
6. **Workflow** que publica a imagem no GHCR para amd64 e arm64 a cada push na `main` (`latest`) e a
   cada tag `v*` (versão). Usa runner ARM nativo (`ubuntu-24.04-arm`) em vez de QEMU.
7. `docker-compose.yml`, `deploy/Caddyfile`, `deploy/backup/`, `.env.selfhost.example` e
   `scripts/init-env.sh` (gera os segredos com `openssl rand`).
8. Teste que garante que os uploads de extrato não gravam em disco (`FileInterceptor` sem `dest`/`storage`).

## Mudanças no `finance-app`

1. `output: 'standalone'` no `next.config.ts`.
2. **Socket na mesma origem:** `useNotifications` passa a usar `NEXT_PUBLIC_SOCKET_URL` (vazio =
   mesma origem) e `NEXT_PUBLIC_SOCKET_PATH` (padrão `/socket.io`). No build da imagem:
   `NEXT_PUBLIC_API_URL=/backend/api`, `NEXT_PUBLIC_SOCKET_PATH=/backend/socket.io`. Em
   desenvolvimento nada muda (os padrões continuam apontando para `localhost:3001`).
3. Dockerfile e workflow iguais aos da API.
4. README do app aponta para o guia de self-host no `finance-api`.

O `client.ts` só roda no navegador (as páginas que o importam são `"use client"`), então o endereço
relativo funciona; as rotas do servidor usam `API_URL`, lido em tempo de execução.

## Acesso (escolha de quem instala, no README)

| Modo | `SITE_ADDRESS` | Como |
|---|---|---|
| No próprio PC | `:80` | `http://localhost`. Nada exposto. |
| Rede privada (Tailscale) | `:80`, com o Caddy só em `127.0.0.1` | `tailscale serve --bg 80` na máquina; HTTPS em `https://<máquina>.<tailnet>.ts.net` |
| Domínio ou DuckDNS | `finance.exemplo.com` | DNS apontando para a máquina, portas 80 e 443 abertas |

O guia é o mesmo em qualquer máquina com Docker (Linux, macOS ou Windows com Docker Desktop) e
em qualquer arquitetura (amd64 ou arm64).

## Caminhos de instalação (pedido do dono)

O guia não para em "rode o compose": para cada cenário dá o caminho inteiro, do zero ao finance
aberto no navegador, com os comandos.

| Caminho | Para quem | Passos |
|---|---|---|
| **1. No meu computador** | Quer testar ou usar só na própria máquina | Instalar Docker (Desktop no Windows/macOS, Engine no Linux) → clonar → `scripts/init-env.sh` → `docker compose up -d` → `http://localhost` |
| **2. Num servidor, acesso só meu (Tailscale)** | Quer acessar do celular e de outros lugares sem nada público | Servidor Linux com SSH por chave → instalar Docker e Tailscale → clonar e configurar com `SITE_ADDRESS=:80` → `tailscale serve --bg 80` → abrir `https://<máquina>.<tailnet>.ts.net` nos aparelhos com Tailscale |
| **3. Num servidor, com endereço público** | Quer um endereço na internet, para si ou para outras pessoas | Domínio próprio ou subdomínio gratuito (DuckDNS) apontando para o IP → liberar 80 e 443 no firewall da máquina e no painel do provedor → `SITE_ADDRESS=meu.endereco` → HTTPS automático → fechar o cadastro (`SIGNUP_ENABLED=false`) depois de criar a conta |

Comum a todos, depois da instalação:
- **Primeiro acesso:** criar a conta (ou o admin pelo `.env`).
- **E-mail:** como ligar SMTP ou Resend, e onde achar os links no log sem e-mail.
- **Atualizar** e **fixar versão**.
- **Backup e restauração**, incluindo restaurar num servidor novo.
- **Problemas comuns:** porta ocupada, Docker sem permissão no Linux, certificado que não sai
  (DNS ou porta 80 fechada), arquitetura errada.

Nada é específico de provedor: onde um passo depende dele ("liberar portas no painel"), o guia diz
o que fazer e manda para a documentação do provedor.

## Decisões do builder (tomadas por mim, a conferir)

- Postgres 17. Dump do banco atual restaura numa versão igual ou maior.
- `FINANCE_VERSION=latest` por padrão; o README mostra como fixar uma versão.
- Prefixo `/backend` (curto e sem colisão com rotas do Next).
- O backup criptografa com `age` (uma chave pública no `.env`), mais simples que GPG.

## Depois (etapa da IA)

Profile `ai` com Ollama em rede interna sem saída para a internet; as quatro formas de rodar a IA
(nenhuma, local, Ollama noutra máquina pelo Tailscale, provedor externo com máscara rígida de CPF,
Pix, telefone e conta) e o teste de vazamento com textos reais de extrato.
