#!/bin/sh
# Migrações e seeds idempotentes antes de subir a API.
set -e
node dist/db/bootstrap.js
exec node dist/main
