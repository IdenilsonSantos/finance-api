#!/bin/sh
# Agenda o backup.sh no cron com BACKUP_SCHEDULE e fica rodando.
set -eu
# O crond não repassa o ambiente: guarda as variáveis para o backup.sh ler.
export -p | grep -E "export (PG|BACKUP_|TZ)" > /etc/backup.env
echo "${BACKUP_SCHEDULE:-0 3 * * *} /usr/local/bin/backup.sh > /proc/1/fd/1 2>&1" > /etc/crontabs/root
echo "backup: agendado (${BACKUP_SCHEDULE:-0 3 * * *}), guardando ${BACKUP_KEEP_DAYS:-14} dias em /backups"
exec crond -f -l 8
