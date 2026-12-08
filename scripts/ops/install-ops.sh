#!/usr/bin/env bash
#
# AvtoHisob — serverda zaxira, nazorat va CI darvozasini o'rnatadi (root). Qayta ishga tushirsa bo'ladi (idempotent).
#
#   sudo bash scripts/ops/install-ops.sh /yo'l/avtohisob-backup-public.asc
#
# Nima qiladi:
#   1. Skriptlarni root'ga tegishli /opt/avtohisob-ops ga ko'chiradi. Cron ularni shu yerdan ishga tushiradi —
#      ilova foydalanuvchisi (avtohisob) ularni o'zgartira olmaydi (root'ga ko'tarilish yo'li yopiq).
#   2. CI darvozasi: /usr/local/bin/avtohisob-ci-gate (scripts/deploy/ci-gate.sh).
#   3. GPG ochiq kalitini root keyring'iga import qiladi (maxfiy kalit serverga KELMAYDI).
#   4. Bazada faqat o'qiy oladigan `avtohisob_backup` rolini yaratadi; avto_hisob_db ga boshqa
#      loyihalarning rollari ulana olmaydi (CONNECT faqat avtohisob va avtohisob_backup).
#   5. /etc/avtohisob/backup.env (root, 600) — mavjud Telegram qiymatlari saqlanadi.
#   6. Cron: zaxira har kuni 02:30, nazorat har 5 daqiqada; loglar logrotate bilan.
#   7. Backend .env da deploy oldidan zaxirani yoqadi (DEPLOY_SKIP_BACKUP=0).
#
# Telegram tokeni bu skriptga berilmaydi — uni scripts/ops/set-telegram.sh stdin orqali yozadi.
set -Eeuo pipefail

PUBKEY="${1:?Foydalanish: install-ops.sh <avtohisob-backup-public.asc>}"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OPS=/opt/avtohisob-ops
CFG_DIR=/etc/avtohisob
CFG="$CFG_DIR/backup.env"
APP_ENV=/var/www/avtohisob/backend/.env
DB_NAME="${DB_NAME:-avto_hisob_db}"
APP_ROLE="${APP_ROLE:-avtohisob}"
RO_ROLE=avtohisob_backup

[[ $EUID -eq 0 ]] || { echo "root sifatida ishga tushiring" >&2; exit 1; }
log() { echo ">> [OPS] $*"; }

log "1/7 skriptlar -> $OPS"
install -d -o root -g root -m 755 "$OPS" "$OPS/backup" "$OPS/monitor"
install -o root -g root -m 755 "$SRC/scripts/backup/db-backup.sh" "$SRC/scripts/backup/restore.sh" "$OPS/backup/"
install -o root -g root -m 755 "$SRC/scripts/monitor/health-alert.sh" "$OPS/monitor/"
install -o root -g root -m 755 "$SRC/scripts/ops/set-telegram.sh" "$OPS/"

log "2/7 CI darvozasi"
install -o root -g root -m 755 "$SRC/scripts/deploy/ci-gate.sh" /usr/local/bin/avtohisob-ci-gate

log "3/7 GPG ochiq kalit"
gpg --batch --import "$PUBKEY" 2>&1 | grep -E 'imported|unchanged' || true
FPR="$(gpg --batch --with-colons --import-options show-only --import "$PUBKEY" | awk -F: '/^fpr/{print $10; exit}')"
[[ -n "$FPR" ]] || { echo "GPG kalit o'qilmadi" >&2; exit 1; }
gpg --batch --list-secret-keys "$FPR" >/dev/null 2>&1 && { echo "XATO: serverda maxfiy kalit bo'lmasligi kerak" >&2; exit 1; }
log "   fingerprint: $FPR"

log "4/7 faqat o'qiydigan baza roli"
install -d -o root -g root -m 700 "$CFG_DIR"
touch "$CFG"; chmod 600 "$CFG"
cfg_get() { sed -nE "s/^$1=\"?([^\"]*)\"?\$/\1/p" "$CFG" | tail -1; }
cfg_set() { # qiymat faylga yoziladi, buyruq qatorida ko'rinmaydi
  local k="$1" v="$2" tmp; tmp="$(mktemp "$CFG_DIR/.cfg.XXXXXX")"
  grep -v -E "^$k=" "$CFG" > "$tmp" || true
  printf '%s="%s"\n' "$k" "$v" >> "$tmp"
  chmod 600 "$tmp"; mv "$tmp" "$CFG"
}
psql_su() { runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -q "$@"; }
if [[ -z "$(cfg_get DATABASE_URL)" ]] || ! psql_su -Atc "select 1 from pg_roles where rolname='$RO_ROLE'" | grep -q 1; then
  pass="$(openssl rand -hex 24)"
  if psql_su -Atc "select 1 from pg_roles where rolname='$RO_ROLE'" | grep -q 1; then
    psql_su -c "ALTER ROLE $RO_ROLE WITH LOGIN PASSWORD '$pass'" </dev/null
  else
    psql_su -c "CREATE ROLE $RO_ROLE WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '$pass'" </dev/null
  fi
  cfg_set DATABASE_URL "postgresql://$RO_ROLE:$pass@127.0.0.1:5432/$DB_NAME"
fi
psql_su -d "$DB_NAME" <<SQL
REVOKE CONNECT ON DATABASE $DB_NAME FROM PUBLIC;
GRANT CONNECT ON DATABASE $DB_NAME TO $APP_ROLE, $RO_ROLE;
GRANT USAGE ON SCHEMA public TO $RO_ROLE;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO $RO_ROLE;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO $RO_ROLE;
ALTER DEFAULT PRIVILEGES FOR ROLE $APP_ROLE IN SCHEMA public GRANT SELECT ON TABLES TO $RO_ROLE;
ALTER DEFAULT PRIVILEGES FOR ROLE $APP_ROLE IN SCHEMA public GRANT SELECT ON SEQUENCES TO $RO_ROLE;
SQL

log "5/7 $CFG"
upload_dir="$(sed -nE 's/^UPLOAD_DIR="?([^"]*)"?$/\1/p' "$APP_ENV" | tail -1)"
cfg_set GPG_RECIPIENT "$FPR"
cfg_set UPLOAD_DIR "${upload_dir:-/var/lib/avtohisob/uploads}"
cfg_set BACKUP_DIR "/var/backups/avtohisob"
cfg_set RETENTION_COUNT "${RETENTION_COUNT:-7}"
cfg_set RESTORE_TEST_DAY "${RESTORE_TEST_DAY:-7}"
[[ -n "${CERT_DOMAIN:-}" ]] && cfg_set CERT_DOMAIN "$CERT_DOMAIN"
api_port="$(sed -nE 's/^PORT="?([0-9]+)"?$/\1/p' "$APP_ENV" | tail -1)"
cfg_set MONITOR_API_URL "http://127.0.0.1:${api_port:-4100}/health"

log "6/7 cron va logrotate"
cat > /etc/cron.d/avtohisob <<'CRON'
# AvtoHisob (install-ops.sh). Skriptlar root'niki: /opt/avtohisob-ops
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * *   root  BACKUP_ENV_FILE=/etc/avtohisob/backup.env /opt/avtohisob-ops/backup/db-backup.sh >> /var/log/avtohisob-backup.log 2>&1
*/5 * * * *  root  /opt/avtohisob-ops/monitor/health-alert.sh >> /var/log/avtohisob-monitor.log 2>&1
CRON
chmod 644 /etc/cron.d/avtohisob
cat > /etc/logrotate.d/avtohisob-ops <<'LR'
/var/log/avtohisob-backup.log /var/log/avtohisob-monitor.log {
    weekly
    rotate 8
    compress
    missingok
    notifempty
    create 600 root root
}
LR
install -d -o root -g root -m 700 /var/backups/avtohisob

log "7/7 deploy oldidan zaxira"
if grep -qE '^DEPLOY_SKIP_BACKUP=' "$APP_ENV"; then
  sed -i -E 's/^DEPLOY_SKIP_BACKUP=.*/DEPLOY_SKIP_BACKUP=0/' "$APP_ENV"
fi
command -v pg_dump >/dev/null || { echo "pg_dump yo'q: apt install postgresql-client" >&2; exit 1; }

log "TAYYOR. Telegram: scripts/ops/set-telegram.sh; sinov: DRY_RUN=1 FORCE_RESTORE_TEST=1 $OPS/backup/db-backup.sh"
