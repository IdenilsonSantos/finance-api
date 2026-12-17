#!/bin/sh
# Cria o .env a partir do .env.selfhost.example, com segredos aleatórios.
# Nunca sobrescreve um .env que já exista.
set -eu
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env já existe; nada foi alterado."
  exit 0
fi

secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

# tr tira o \r: o modelo pode ter vindo com CRLF (clone feito no Windows).
tr -d '\r' < .env.selfhost.example > .env
for key in POSTGRES_PASSWORD JWT_SECRET ADMIN_JWT_SECRET AUTH_SECRET; do
  value=$(secret)
  sed -i.bak "s/^$key=__GERAR__$/$key=$value/" .env
done
rm -f .env.bak

if grep -q "__GERAR__" .env; then
  echo "Erro: algum segredo ficou como __GERAR__ no .env. Apague o .env e rode de novo." >&2
  exit 1
fi
chmod 600 .env 2>/dev/null || true
echo ".env criado com segredos novos. Confira SITE_ADDRESS e PUBLIC_URL antes de subir."
