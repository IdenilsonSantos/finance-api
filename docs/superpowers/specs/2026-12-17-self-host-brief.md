# Self-host: ponto de partida

Documento de entrada para planejar, numa conversa nova, a ida do finance para
um VPS próprio. Não é o design ainda: diz o que existe hoje, o que já foi
decidido e o que falta o dono decidir antes de planejar.

## Por quê

Privacidade. Os dados financeiros e o que o usuário conversa com a IA não devem
passar por serviços de terceiros. Hoje o banco fica num Postgres gerenciado de terceiros e a IA de testes roda
no PC do dono.

## Como está hoje

| Parte | Onde roda | Observações |
|---|---|---|
| finance-api (NestJS 11, Drizzle) | local (`npm run start:dev`) | Lê `DATABASE_URL`, `JWT_SECRET`, `ADMIN_JWT_SECRET`, `RESEND_API_KEY`/`EMAIL_FROM`, `APP_URL`, `FRONTEND_URL`, `TRUST_PROXY`, `APP_TIMEZONE`, `AI_*`. Tem cron (`@nestjs/schedule`) para lançamentos agendados. |
| finance-app (Next 16) | local (`npm run dev`) | Lê `API_URL` e `NEXT_PUBLIC_API_URL`. O README ainda é o padrão do create-next-app. |
| Postgres | Postgres gerenciado (produção) | Usa pgvector 0.8.7 (memória do assistente, vetores de 768). |
| IA | Ollama no PC do dono (qwen2.5:3b, GTX 1650 de 4 GB) | O provedor é trocável pelo `.env` (`AI_PROVIDER=openai-compatible`, `AI_MODEL`, `AI_TIMEOUT_MS`). O qwen3-coder de 30B não carrega nesse PC. |
| E-mail | Resend | Serviço externo: decidir se fica. |

Não há Dockerfile nem docker-compose em nenhum dos dois repositórios.

## O que já foi decidido

- O motivo é privacidade: rodar num VPS do dono.
- O provedor de IA fica atrás de uma interface própria e precisa continuar
  trocável (memória: "Integrações agnósticas ao fornecedor").
- Nada de KMS ou vault. A rodada de segurança parte da `main`, e a branch
  `fix/security-pii` será descartada.
- Sem merge e sem push da `feat/ai-statement-import` (API) e da
  `feat/assistant-chat` (app) por enquanto.

## Restrições técnicas que o plano precisa respeitar

- **Uma instância só da API.** O progresso do chat (`ProgressService`) fica em
  memória, e o cron dos agendados rodaria em dobro com duas instâncias.
- **IA em VPS sem GPU é lenta.** No PC do dono, com GPU, o 3B leva de 5 a 15 s
  por resposta, e a primeira, com o modelo frio, quase 1 min. Numa CPU de VPS
  isso multiplica. Modelos 7B ou maiores precisam de 8 a 16 GB de RAM só para a IA.
- **Os dados de produção estão no Postgres gerenciado.** Migrar exige dump/restore com
  pgvector, janela de manutenção e conferência dos dados depois.
- **Antes de qualquer comando de banco, confirmar o destino.** O terminal do
  VS Code pode estar com o `DATABASE_URL` de produção (memória: "Confirmar
  destino antes de comando de banco").

## Perguntas para o dono (decidem o plano)

1. **VPS:** já tem um (qual provedor e quanto de CPU, RAM e disco)? Se não tem,
   qual o orçamento por mês? Com GPU fica muito mais caro. Sem GPU, a IA fica lenta.
2. **IA:** aceita uma IA mais lenta (CPU) em troca de privacidade total? Ou
   aceita usar uma API de nuvem com chave só para a IA, mantendo os dados no VPS?
3. **Banco:** sai do Postgres gerenciado para um Postgres no próprio VPS? Isso traz backups
   por conta própria.
4. **Front:** o finance-app também vai para o VPS, ou pode ficar numa
   hospedagem estática de terceiros? Ele só fala com a API.
5. **Domínio e HTTPS:** já tem domínio? (Caddy ou Traefik com Let's Encrypt.)
6. **E-mail:** continua no Resend?
7. **Quem usa:** só você, ou mais pessoas? Isso muda o tamanho da máquina e o
   cuidado com disponibilidade.

## Direção sugerida (a confirmar)

Docker Compose num VPS só, com estes serviços:
- `api`: NestJS em build de produção.
- `app`: Next em modo standalone.
- `db`: imagem `pgvector/pgvector`, com volume e backup diário (pg_dump
  rotacionado, cópia para fora do VPS).
- `ollama`: começando por CPU, com o modelo 3B.
- Caddy na frente, com HTTPS automático.

Além disso:
- Rede interna: só o Caddy exposto. Banco e Ollama sem porta pública.
- Firewall e SSH só por chave.
- Migração do banco atual por dump/restore, com ensaio antes e corte depois.
