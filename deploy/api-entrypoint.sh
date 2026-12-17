#!/bin/sh
# Migrações e seeds idempotentes antes de subir a API.
set -e

# Segredo com o valor do modelo é público: não sobe assim.
for value in "$JWT_SECRET" "$ADMIN_JWT_SECRET" "$DATABASE_URL"; do
  case "$value" in
    *__GERAR__*)
      echo "Erro: o .env ainda tem __GERAR__. Gere os segredos com ./scripts/init-env.sh." >&2
      exit 1
      ;;
  esac
done

node dist/db/bootstrap.js
exec node dist/main
