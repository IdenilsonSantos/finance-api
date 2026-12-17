#!/bin/sh
# Faz um dump do banco em /backups, apaga os antigos e, se configurado,
# envia uma cópia criptografada para um bucket compatível com S3.
set -eu
# O dump é o banco inteiro: só o dono lê.
umask 077
[ -f /etc/backup.env ] && . /etc/backup.env

stamp=$(date +%Y%m%d-%H%M%S)
file="/backups/finance-$stamp.dump"

pg_dump -Fc -f "$file.partial"
mv "$file.partial" "$file"
echo "backup: $file ($(du -h "$file" | cut -f1))"

find /backups -maxdepth 1 -name 'finance-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-14}" -print -delete

if [ -z "${BACKUP_S3_BUCKET:-}" ]; then
  echo "backup: só local (BACKUP_S3_BUCKET vazio)"
  exit 0
fi

# Nunca envia o banco aberto para fora da máquina.
if [ -z "${BACKUP_AGE_RECIPIENT:-}" ]; then
  echo "backup: BACKUP_S3_BUCKET definido sem BACKUP_AGE_RECIPIENT; cópia externa NÃO enviada (só vai criptografada)"
  exit 1
fi

age -r "$BACKUP_AGE_RECIPIENT" -o "$file.age" "$file"
AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY" \
AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_KEY" \
AWS_DEFAULT_REGION="${BACKUP_S3_REGION:-us-east-1}" \
  aws s3 cp "$file.age" "s3://$BACKUP_S3_BUCKET/$(basename "$file.age")" \
    ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} --only-show-errors
rm -f "$file.age"
echo "backup: cópia criptografada enviada para s3://$BACKUP_S3_BUCKET"
