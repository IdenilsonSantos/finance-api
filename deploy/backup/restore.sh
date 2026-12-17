#!/bin/sh
# Restaura um backup no banco do compose, substituindo os dados atuais.
#   restore.sh /backups/finance-AAAAMMDD-HHMMSS.dump
#   restore.sh /backups/arquivo.dump.age   (com AGE_IDENTITY_FILE apontando para a chave privada)
# Pare a API e o app antes: docker compose stop api app
set -eu
umask 077
[ -f /etc/backup.env ] && . /etc/backup.env

src="${1:?uso: restore.sh <arquivo .dump ou .dump.age>}"
[ -f "$src" ] || { echo "restore: arquivo não encontrado: $src"; exit 1; }

dump="$src"
case "$src" in
  *.age)
    : "${AGE_IDENTITY_FILE:?defina AGE_IDENTITY_FILE com o caminho da chave privada do age}"
    dump="/tmp/restore.dump"
    age -d -i "$AGE_IDENTITY_FILE" -o "$dump" "$src"
    ;;
esac

# Começa de um banco vazio: com --clean, tabelas criadas depois do backup ficariam,
# e o registro de migrações voltaria ao antigo (a API tentaria recriá-las e não subiria).
psql -v ON_ERROR_STOP=1 -q -c 'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
pg_restore --no-owner -d "$PGDATABASE" "$dump"
[ "$dump" = "$src" ] || rm -f "$dump"
echo "restore: concluído a partir de $src"
