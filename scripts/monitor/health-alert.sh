#!/usr/bin/env bash
#
# AvtoHisob — server nazorati (root cron, har 5 daqiqada). Holat O'ZGARGANDA Telegram'ga yozadi:
# muammo paydo bo'lganda bir marta, tuzalganda bir marta ("spam" yo'q).
#
# Tekshiruvlar:
#   api      — backend /health javobi "ok" (ketma-ket 2 marta xato bo'lsa — deploy paytidagi qisqa uzilish hisobga olinmaydi)
#   disk     — / bo'limi DISK_MAX_PERCENT dan ko'p band
#   memory   — mavjud RAM MEM_MIN_MB dan kam
#   backup   — oxirgi shifrlangan zaxira BACKUP_MAX_AGE_H soatdan eski (cron ishlamay qolgan)
#   cert     — HTTPS sertifikati CERT_MIN_DAYS kundan kam qolgan (CERT_DOMAIN berilsa)
#
# Sozlamalar: /etc/avtohisob/backup.env (TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID) + ixtiyoriy qiymatlar pastda.
# Sinov: DRY_RUN=1 bash health-alert.sh
set -uo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/etc/avtohisob/backup.env}"
# shellcheck disable=SC1090
[[ -r "$ENV_FILE" ]] && source "$ENV_FILE"

API_URL="${MONITOR_API_URL:-http://127.0.0.1:4100/health}"
DISK_MAX_PERCENT="${DISK_MAX_PERCENT:-80}"
MEM_MIN_MB="${MEM_MIN_MB:-150}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/avtohisob}"
BACKUP_MAX_AGE_H="${BACKUP_MAX_AGE_H:-26}"
CERT_DOMAIN="${CERT_DOMAIN:-}"
CERT_MIN_DAYS="${CERT_MIN_DAYS:-14}"
STATE_DIR="${MONITOR_STATE_DIR:-/var/lib/avtohisob-monitor}"
DRY_RUN="${DRY_RUN:-0}"

mkdir -p "$STATE_DIR" && chmod 700 "$STATE_DIR"
exec 9>"$STATE_DIR/.lock"; flock -n 9 || exit 0

NL=$'\n'
send() {
  if [[ "$DRY_RUN" == "1" || -z "${TELEGRAM_BOT_TOKEN:-}" || -z "${TELEGRAM_CHAT_ID:-}" ]]; then
    printf '[telegram] %s\n' "$1"; return 0
  fi
  curl -sS --fail --retry 3 --retry-delay 5 -K - -o /dev/null \
    --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" --data-urlencode "text=$1" --data "parse_mode=HTML" \
    <<<"url = \"https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage\""
}

# check <nom> <0|1 muammo bormi> <matn>
check() {
  local name="$1" bad="$2" text="$3" file="$STATE_DIR/$1" prev
  prev="$(cat "$file" 2>/dev/null || echo ok)"
  if [[ "$bad" == "1" && "$prev" != "bad" ]]; then
    send "🚨 <b>AvtoHisob server</b>: ${text}${NL}🕒 $(date '+%d.%m.%Y %H:%M')" && echo bad > "$file"
  elif [[ "$bad" == "0" && "$prev" == "bad" ]]; then
    send "✅ <b>AvtoHisob server</b>: ${name} — tiklandi${NL}🕒 $(date '+%d.%m.%Y %H:%M')" && echo ok > "$file"
  fi
}

# --- api (2 marta ketma-ket) ---
body="$(curl -s --max-time 10 "$API_URL" || true)"
if [[ "$body" == *'"status":"ok"'* ]]; then
  echo 0 > "$STATE_DIR/api.fails"; check api 0 ""
else
  fails=$(( $(cat "$STATE_DIR/api.fails" 2>/dev/null || echo 0) + 1 )); echo "$fails" > "$STATE_DIR/api.fails"
  (( fails >= 2 )) && check api 1 "backend javob bermayapti (/health). <code>pm2 logs avtohisob-backend</code>"
fi

# --- disk ---
used="$(df --output=pcent / | tail -1 | tr -dc '0-9')"
check disk "$(( used >= DISK_MAX_PERCENT ? 1 : 0 ))" "disk ${used}% band (chegara ${DISK_MAX_PERCENT}%)"

# --- memory ---
avail="$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)"
check memory "$(( avail < MEM_MIN_MB ? 1 : 0 ))" "RAM kam qoldi: ${avail} MB"

# --- backup yangiligi ---
last="$(find "$BACKUP_DIR" -maxdepth 1 \( -name 'hisobot_*.tar.gpg' -o -name 'backup_*.tar.gpg' \) -printf '%T@\n' 2>/dev/null | sort -n | tail -1)"
if [[ -z "$last" ]]; then
  check backup 1 "zaxira fayli topilmadi ($BACKUP_DIR)"
else
  age_h=$(( ( $(date +%s) - ${last%.*} ) / 3600 ))
  check backup "$(( age_h >= BACKUP_MAX_AGE_H ? 1 : 0 ))" "oxirgi zaxira ${age_h} soat oldin olingan (cron ishlamayaptimi?)"
fi

# --- HTTPS sertifikati ---
if [[ -n "$CERT_DOMAIN" ]]; then
  end="$(echo | timeout 15 openssl s_client -servername "$CERT_DOMAIN" -connect "127.0.0.1:443" 2>/dev/null \
         | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [[ -z "$end" ]]; then
    check cert 1 "$CERT_DOMAIN sertifikatini o'qib bo'lmadi"
  else
    days=$(( ( $(date -d "$end" +%s) - $(date +%s) ) / 86400 ))
    check cert "$(( days < CERT_MIN_DAYS ? 1 : 0 ))" "$CERT_DOMAIN sertifikati ${days} kunda tugaydi (certbot renew ishlamayapti)"
  fi
fi
exit 0
