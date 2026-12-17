# Finance

Controle financeiro pessoal e em família que você instala na sua própria máquina. Seus
lançamentos, extratos e contas ficam no seu banco de dados, e nada sai dele sem você ligar.

| Área | Caminho | O que faz |
|---|---|---|
| Painel | `/dashboard` | Saldo, entradas e saídas do mês, contas e faturas |
| Transações | `/transactions` | Lançamentos, importação de extrato (OFX e PDF), agendados e transferências |
| Carteiras | `/wallets` | Contas, cartões de crédito com fatura e investimentos |
| Metas e orçamentos | `/goals`, `/budgets` | Quanto guardar e quanto gastar por categoria |
| Relatórios | `/reports` | Gastos por categoria e por período |
| Workspace | `/settings`, `/invites/:token` | Dividir as finanças com outras pessoas por convite |
| Notificações | `/notifications` | Avisos em tempo real (fatura, meta, orçamento) |

**Stack:** NestJS 11, Drizzle, PostgreSQL 17 com pgvector, Next 16, Caddy, Docker Compose.

Este repositório é a API e também o ponto de instalação. O site fica em
[`finance-app`](https://github.com/IdenilsonSantos/finance-app); a instalação abaixo já sobe os dois.

**Privacidade:**
- O extrato enviado é lido em memória e descartado: não fica em disco nem no banco.
- CPF, chave Pix, cartão e conta são mascarados nas descrições antes de gravar.
- Banco e API não têm porta aberta para fora. Só o Caddy (o servidor web) fica exposto.
- Sem telemetria. Os únicos serviços externos são os que você configurar (e-mail, cópia de backup).

## Instalar

Você precisa de:
- Docker 24 ou mais novo, com Compose (`docker compose version` deve responder).
- 2 GB de RAM livres e 5 GB de disco.
- Uma máquina amd64 ou arm64: o seu PC, um servidor em casa ou um VPS.

Escolha um caminho:

| Caminho | Para quem | Endereço |
|---|---|---|
| [1. No seu computador](#caminho-1-no-seu-computador) | Testar ou usar só nesta máquina | `http://localhost` |
| [2. Servidor só seu (Tailscale)](#caminho-2-servidor-só-seu-tailscale) | Acessar do celular e de fora de casa sem nada público | `https://<máquina>.<sua-rede>.ts.net` |
| [3. Servidor com endereço público](#caminho-3-servidor-com-endereço-público) | Um endereço na internet, para você ou mais pessoas | `https://finance.seudominio.com` |

### Caminho 1: no seu computador

1. **Instale o Docker.**
   - Windows e macOS: [Docker Desktop](https://docs.docker.com/desktop/). Abra o Docker Desktop e espere ele ficar pronto.
   - Linux: [Docker Engine](https://docs.docker.com/engine/install/) (ou `curl -fsSL https://get.docker.com | sh`).

2. **Baixe o Finance e gere a configuração.** No Windows, rode os comandos no Git Bash ou no WSL.

   ```bash
   git clone https://github.com/IdenilsonSantos/finance-api.git finance
   cd finance
   ./scripts/init-env.sh      # cria o .env com senhas e chaves aleatórias
   ```

3. **Suba.**

   ```bash
   docker compose up -d
   ```

   A primeira vez baixa as imagens e cria o banco: leva alguns minutos. Acompanhe com
   `docker compose ps` até `api` aparecer como `healthy`.

4. **Abra `http://localhost`** e crie sua conta.

A porta 80 já está em uso (comum no Windows)? No `.env`, troque `HTTP_PORT=8080` e
`PUBLIC_URL=http://localhost:8080`, rode `docker compose up -d` de novo e abra `http://localhost:8080`.

Para que só esta máquina acesse, use `CADDY_BIND=127.0.0.1` no `.env`.

### Caminho 2: servidor só seu (Tailscale)

O [Tailscale](https://tailscale.com) cria uma rede privada entre os seus aparelhos. O Finance
fica com HTTPS e só abre nos aparelhos que estão na sua rede: ninguém na internet consegue
nem chegar à tela de login.

1. **Prepare o servidor.** Qualquer Linux com acesso por SSH. Use login por chave e desligue o
   login por senha no SSH.

2. **Instale o Docker Engine** ([guia oficial](https://docs.docker.com/engine/install/)) e
   deixe seu usuário usar o Docker sem `sudo`:

   ```bash
   curl -fsSL https://get.docker.com | sh
   sudo usermod -aG docker $USER    # saia e entre de novo no SSH depois
   ```

3. **Instale o Tailscale no servidor** ([guia oficial](https://tailscale.com/download/linux)) e entre na sua conta:

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```

   No painel do Tailscale, em **DNS**, ligue **MagicDNS** e **HTTPS Certificates**. Anote o nome
   da máquina: `<máquina>.<sua-rede>.ts.net`.

4. **Baixe o Finance e configure.**

   ```bash
   git clone https://github.com/IdenilsonSantos/finance-api.git finance
   cd finance
   ./scripts/init-env.sh
   ```

   No `.env`:

   ```bash
   SITE_ADDRESS=:80
   CADDY_BIND=127.0.0.1                         # só o Tailscale alcança o Caddy
   PUBLIC_URL=https://<máquina>.<sua-rede>.ts.net
   ```

5. **Suba e publique na sua rede privada.**

   ```bash
   docker compose up -d
   sudo tailscale serve --bg 80
   ```

6. **Instale o Tailscale no celular e no computador** com a mesma conta e abra
   `https://<máquina>.<sua-rede>.ts.net`.

O servidor não precisa de nenhuma porta aberta para a internet além do SSH.

### Caminho 3: servidor com endereço público

1. **Prepare o servidor e instale o Docker** como nos passos 1 e 2 do caminho 2.

2. **Tenha um endereço.** Um domínio seu (ex.: `finance.seudominio.com`) ou um subdomínio
   gratuito, como o do [DuckDNS](https://www.duckdns.org). Crie um registro DNS do tipo `A`
   apontando para o IP público do servidor (`AAAA` se for IPv6).

3. **Libere as portas 80 e 443.** No firewall da máquina, por exemplo com `ufw`:

   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 80,443/tcp
   sudo ufw enable
   ```

   Se o seu provedor tiver firewall no painel (grupo de segurança, regras de rede), libere
   as mesmas portas lá. Veja a documentação do provedor.

4. **Baixe o Finance e configure.**

   ```bash
   git clone https://github.com/IdenilsonSantos/finance-api.git finance
   cd finance
   ./scripts/init-env.sh
   ```

   No `.env`:

   ```bash
   SITE_ADDRESS=finance.seudominio.com
   PUBLIC_URL=https://finance.seudominio.com
   ```

5. **Suba.** O Caddy pede o certificado HTTPS sozinho (Let's Encrypt) na primeira visita.

   ```bash
   docker compose up -d
   ```

6. **Crie sua conta e feche o cadastro**, para estranhos não criarem conta na sua instalação.
   Quem você convidar continua conseguindo se cadastrar.

   ```bash
   # no .env
   SIGNUP_ENABLED=false
   ```
   ```bash
   docker compose up -d
   ```

## Primeiro acesso

- Crie sua conta em **Criar conta**. Sem e-mail configurado, a confirmação do e-mail não chega,
  mas você já consegue entrar. O link de confirmação fica no log (veja [E-mail](#e-mail)).
- **Painel de admin** (opcional): preencha `ADMIN_EMAIL` e `ADMIN_PASSWORD` no `.env` antes de
  subir. O admin é criado uma vez só.

## Configuração

Tudo fica no `.env`. Depois de mudar, rode `docker compose up -d`.

| Variável | Para quê |
|---|---|
| **Endereço** | |
| `SITE_ADDRESS` | `:80` para HTTP (no PC ou com Tailscale). Um domínio para HTTPS automático |
| `PUBLIC_URL` | O endereço que você digita no navegador, com a porta se não for 80/443. Vai nos links de e-mail |
| `CADDY_BIND` | `0.0.0.0` aceita conexões de fora; `127.0.0.1` só da própria máquina |
| `HTTP_PORT`, `HTTPS_PORT` | Portas publicadas na máquina (padrão 80 e 443) |
| `FINANCE_VERSION` | `latest` ou uma versão publicada, como `1.0.0` |
| **Segurança** | |
| `POSTGRES_PASSWORD`, `JWT_SECRET`, `ADMIN_JWT_SECRET`, `AUTH_SECRET` | Gerados pelo `init-env.sh`. Não compartilhe nem troque com o sistema em uso (trocar os JWT desloga todo mundo) |
| `SIGNUP_ENABLED` | `false` fecha o cadastro; só entra quem tem conta ou convite pendente |
| `COOKIE_SECURE` | `false` só se você acessar por **http** fora do localhost (ex.: `http://192.168.0.10`). Com HTTPS ou localhost, deixe `true` |
| **Geral** | |
| `APP_TIMEZONE` | Fuso usado para "hoje" nos agendados (padrão `America/Sao_Paulo`) |
| **E-mail** | |
| `EMAIL_FROM` | Remetente, ex.: `Finance <finance@seudominio.com>` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Qualquer servidor SMTP |
| `RESEND_API_KEY` | Alternativa ao SMTP, usando o [Resend](https://resend.com) |
| **Admin** | |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Cria o admin do painel na subida |
| **Backup** | |
| `BACKUP_SCHEDULE` | Quando fazer o backup, no formato do cron (padrão `0 3 * * *`, todo dia às 3h) |
| `BACKUP_KEEP_DAYS` | Quantos dias manter em `./backups` (padrão 14) |
| `BACKUP_AGE_RECIPIENT` | Chave pública do [age](https://age-encryption.org) (`age1...`) para criptografar a cópia externa |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_REGION`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` | Bucket compatível com S3 para a cópia externa. Vazio = só local |

## E-mail

O Finance manda e-mail para confirmar a conta, redefinir a senha e convidar pessoas.

- **Com SMTP:** preencha `EMAIL_FROM` e as variáveis `SMTP_*` (serve o SMTP do seu provedor de e-mail).
- **Com Resend:** preencha `EMAIL_FROM` e `RESEND_API_KEY`.
- **Sem e-mail:** nada é enviado e os links aparecem no log da API:

  ```bash
  docker compose logs api | grep "E-mail não configurado"
  ```

  Esqueceu a senha? Peça em **Esqueci minha senha** e copie o link desse log.

## Atualizar

```bash
git pull                  # traz mudanças no compose e nos scripts
docker compose pull       # baixa as imagens novas
docker compose up -d      # recria só o que mudou; as migrações do banco rodam sozinhas
```

Para ficar numa versão fixa, use `FINANCE_VERSION=1.0.0` no `.env` em vez de `latest`.
Faça um backup antes de atualizar (abaixo).

## Backup e restauração

O serviço `backup` faz um dump do banco todo dia em `./backups` e guarda os últimos
`BACKUP_KEEP_DAYS` dias.

```bash
docker compose exec backup backup.sh      # fazer um backup agora
ls backups/                                # finance-AAAAMMDD-HHMMSS.dump
```

**Guarde uma cópia fora da máquina.** Se o disco morrer, os backups em `./backups` vão junto.
Duas formas:
- Copie `./backups` para outro lugar de vez em quando (`scp`, `rsync`, um HD externo).
- Ou deixe o backup mandar sozinho uma cópia **criptografada** para um bucket compatível com S3:
  1. No seu computador (não no servidor), gere uma chave do [age](https://age-encryption.org):
     `age-keygen -o finance-backup.key`. Guarde esse arquivo num lugar seguro: sem ele, a cópia externa não abre.
  2. Coloque a chave pública (a linha `# public key: age1...`) em `BACKUP_AGE_RECIPIENT`.
  3. Preencha `BACKUP_S3_*` e rode `docker compose up -d`.

  Sem `BACKUP_AGE_RECIPIENT`, o backup não envia nada para fora: o banco nunca sai da máquina sem criptografia.

**Restaurar** (substitui os dados atuais):

```bash
docker compose stop api app
docker compose exec backup restore.sh /backups/finance-AAAAMMDD-HHMMSS.dump
docker compose start api app
```

Para um arquivo `.dump.age` da cópia externa, ponha o arquivo e a chave privada em `./backups`
e rode
`docker compose exec -e AGE_IDENTITY_FILE=/backups/finance-backup.key backup restore.sh /backups/<arquivo>.dump.age`.
Depois apague a chave de `./backups`.

**Mudar de máquina:** instale o Finance na máquina nova por um dos caminhos, copie o `.dump`
para `./backups` dela e restaure como acima. Leve também o `.env` antigo se quiser manter as
sessões abertas e os mesmos segredos.

## Vindo de uma instalação antiga

Bancos criados antes das migrações versionadas (com `drizzle-kit push`) já têm as tabelas, e a
API não sobe ("relation ... already exists"). Marque a base como aplicada, uma vez:

```bash
docker compose run --rm --entrypoint node api dist/db/baseline.js   # responde "marked"
docker compose up -d
```

Rodar de novo não faz nada ("already").

## Problemas comuns

| Sintoma | Causa | O que fazer |
|---|---|---|
| `bind: address already in use` ao subir | Outra coisa usa a porta 80 ou 443 | Troque `HTTP_PORT`/`HTTPS_PORT` e ajuste `PUBLIC_URL` |
| `permission denied ... docker.sock` no Linux | Seu usuário não está no grupo `docker` | `sudo usermod -aG docker $USER` e entre de novo |
| Certificado HTTPS não sai (caminho 3) | DNS ainda não aponta para o servidor, ou a porta 80 está fechada | Confira com `ping seudominio`, libere a 80 e veja `docker compose logs caddy` |
| Desloga sozinho uns 15 minutos depois de entrar | Limitação conhecida desta versão: a sessão do site não renova o acesso | Entre de novo. A correção está a caminho |
| Desloga a cada recarga, acessando por http fora do localhost | Cookie seguro exige HTTPS | Use HTTPS (caminhos 2 e 3) ou `COOKIE_SECURE=false` |
| `api` fica `unhealthy` | Erro ao subir (banco antigo, variável faltando) | `docker compose logs api`; banco antigo: veja a seção acima |
| `exec format error` | Imagem de outra arquitetura | Use uma versão publicada (`FINANCE_VERSION`); as imagens saem para amd64 e arm64 |
| Notificações não chegam em tempo real | Algo entre o navegador e o Caddy bloqueando websocket | Confira se nenhum proxy extra na frente do Caddy remove o `Upgrade` |

## IA (em breve)

O assistente (conversar com suas finanças e importar extrato por mensagem) chega numa próxima
versão. Vai ser opcional e desligado por padrão, com a opção de rodar o modelo na sua própria
máquina, sem mandar nada para fora.

## Desenvolvimento

Sem Docker, como qualquer projeto Nest:

```bash
npm install
cp .env.example .env       # aponte DATABASE_URL para um Postgres local
npm run db:migrate         # depois de npm run build; ou npx drizzle-kit migrate
npm run start:dev          # http://localhost:3001/api, docs em /api/docs
npm test
```

Mudou o `src/db/schema.ts`? Gere a migração com `npm run db:generate` e commite a pasta `drizzle/`.

Imagens locais, para testar o compose sem publicar:

```bash
docker build -t ghcr.io/idenilsonsantos/finance-api:dev .
# no finance-app: docker build -t ghcr.io/idenilsonsantos/finance-app:dev .
FINANCE_VERSION=dev docker compose up -d --pull never
```

### Organização

```
src/
  auth/                    cadastro, login, sessões por aparelho, nova senha
  users/, workspaces/      conta, workspace compartilhado, membros e convites
  bank-accounts/           contas, cartões, importação de extrato (OFX e PDF)
  transactions/, transfers/, scheduled-transactions/
  budgets/, goals/, categories/, reports/, dashboard/
  notifications/, alerts/  avisos em tempo real (socket.io) e e-mail
  activity/, admin/        histórico do workspace e painel de admin
  core/                    entidades, interfaces de repositório, utilitários
  infrastructure/          repositórios Drizzle
  db/                      schema, migrações, seeds e bootstrap do container
  health/                  GET /api/health (healthcheck)
drizzle/                   migrações SQL versionadas
deploy/                    Caddyfile, entrypoint da API e serviço de backup
scripts/init-env.sh        gera o .env do self-host
```

### Imagens publicadas e versões

O workflow `Image` roda os testes e publica `ghcr.io/idenilsonsantos/finance-api` para amd64 e
arm64 a cada push na `main` (`latest`) e a cada tag `v*` (`1.2.3` e `1.2`).

Para quem mantém o projeto:
- Na primeira publicação, os pacotes no GitHub nascem privados e `docker compose pull` dá
  `denied` para todo mundo. Em **Packages** de cada repositório (`finance-api` e `finance-app`),
  abra **Package settings** e mude a visibilidade para **Public**. É uma vez só.
- `FINANCE_VERSION` vale para as duas imagens. Ao lançar uma versão, crie a mesma tag
  (`v1.2.3`) nos dois repositórios.
