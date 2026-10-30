#!/usr/bin/env bash
# Baza va pasport rasmlarining zaxira nusxasi. Har deploydan oldin va har kuni (cron) ishga tushiriladi.
#   pnpm run backup                       → ./backups/ ichiga
#   BACKUP_DIR=/var/backups/avto-diler pnpm run backup
# Eski nusxalar BACKUP_KEEP_DAYS (standart 14) kundan keyin o'chiriladi.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f .env ]; then
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
fi

: "${DATABASE_URL:?DATABASE_URL topilmadi (.env)}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
UPLOADS="${UPLOAD_DIR:-./storage/passports}"
STAMP="$(date +%Y-%m-%d_%H-%M)"

mkdir -p "$BACKUP_DIR"

# Prisma URL dagi "?schema=public" pg_dump uchun kerak emas.
pg_dump --no-owner --format=custom --file="$BACKUP_DIR/db_$STAMP.dump" "${DATABASE_URL%%\?*}"

if [ -d "$UPLOADS" ]; then
  tar -czf "$BACKUP_DIR/passports_$STAMP.tar.gz" -C "$(dirname "$UPLOADS")" "$(basename "$UPLOADS")"
fi

find "$BACKUP_DIR" -type f \( -name 'db_*.dump' -o -name 'passports_*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete

echo ">> [BACKUP] Tayyor: $BACKUP_DIR (db_$STAMP.dump)"
