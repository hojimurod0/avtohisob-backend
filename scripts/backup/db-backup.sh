#!/usr/bin/env bash
#
# AvtoDiler — PostgreSQL bazasining kunlik zaxira nusxasini oladi, GPG bilan
# shifrlaydi va Telegram guruhga yuboradi.
#
# Ishlatilishi:  bash db-backup.sh
# Cron (har kuni 00:00): 0 0 * * * /opt/avtodiler/scripts/backup/db-backup.sh >> /var/log/avtodiler-backup.log 2>&1
#
# Sozlamalar quyidagi fayldan o'qiladi (repoda emas — serverda, 600 ruxsat bilan):
#   /etc/avtodiler/backup.env
# Namuna: scripts/backup/backup.env.example
#
# Talab qilinadigan dastur(lar): pg_dump, pg_restore, gpg, curl, sha256sum, split, flock
set -euo pipefail

# ---------------------------------------------------------------------------
# 0. Sozlamalarni yuklash
# ---------------------------------------------------------------------------
ENV_FILE="${BACKUP_ENV_FILE:-/etc/avtodiler/backup.env}"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "XATO: sozlamalar fayli topilmadi: $ENV_FILE" >&2
  exit 1
fi
# shellcheck disable=SC1090
source "$ENV_FILE"

: "${DATABASE_URL:?DATABASE_URL backup.env da ko'rsatilmagan}"
: "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN backup.env da ko'rsatilmagan}"
: "${TELEGRAM_CHAT_ID:?TELEGRAM_CHAT_ID backup.env da ko'rsatilmagan}"
: "${GPG_RECIPIENT:?GPG_RECIPIENT (shifrlash uchun ochiq kalit identifikatori) ko'rsatilmagan}"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/avtodiler}"
RETENTION_COUNT="${RETENTION_COUNT:-5}"          # lokalda nechta oxirgi nusxa saqlansin
TELEGRAM_CHUNK_BYTES="${TELEGRAM_CHUNK_BYTES:-45000000}"  # ~45MB (Telegram limiti 50MB)
LOCK_FILE="${LOCK_FILE:-/var/run/avtodiler-backup.lock}"
LOG_FILE="${LOG_FILE:-/var/log/avtodiler-backup.log}"

HOSTNAME_LABEL="${BACKUP_HOST_LABEL:-$(hostname)}"

# ---------------------------------------------------------------------------
# 1. Yordamchi funksiyalar
# ---------------------------------------------------------------------------
NL=$'\n'   # Telegram xabarlarida haqiqiy yangi qator uchun (curl --data-urlencode
           # "%0A" degan matnni o'z holicha % belgisini qayta kodlab yuborib,
           # Telegram'da harf sifatida chiqarib qo'yadi — shuning uchun doim
           # haqiqiy newline belgisi ishlatiladi, literal "%0A" emas).

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

tg_send_message() {
  local text="$1"
  curl -sS --fail --retry 3 --retry-delay 5 \
    "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
    --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
    --data-urlencode "text=${text}" \
    --data-urlencode "parse_mode=HTML" >/dev/null
}

tg_send_document() {
  local file_path="$1" caption="$2"
  curl -sS --fail --retry 3 --retry-delay 5 \
    "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendDocument" \
    -F "chat_id=${TELEGRAM_CHAT_ID}" \
    -F "document=@${file_path}" \
    -F "caption=${caption}" \
    -F "parse_mode=HTML" >/dev/null
}

# Har qanday xatolikda (set -e tufayli to'xtaganda) Telegram guruhga ogohlantirish yuboriladi.
on_error() {
  local exit_code=$? line_no=${1:-"?"}
  local tail_log=""
  if [[ -f "$LOG_FILE" ]]; then
    tail_log="$(tail -n 15 "$LOG_FILE" 2>/dev/null | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')"
  fi
  log "XATOLIK: skript $line_no-qatorda to'xtadi (exit=$exit_code)"
  tg_send_message "⚠️ <b>AvtoDiler zaxira olishda xatolik yuz berdi!</b>${NL}Server: ${HOSTNAME_LABEL}${NL}Vaqt: $(date '+%d.%m.%Y %H:%M')${NL}${NL}So'nggi loglar:${NL}<pre>${tail_log}</pre>" || true
  # Chala qolgan vaqtinchalik fayllarni tozalash (shifrlanmagan dump qolib ketmasin).
  [[ -n "${PLAIN_DUMP:-}" && -f "${PLAIN_DUMP:-}" ]] && shred -u "$PLAIN_DUMP" 2>/dev/null || true
  exit "$exit_code"
}
trap 'on_error $LINENO' ERR

# ---------------------------------------------------------------------------
# 2. Bir vaqtda faqat bitta nusxa ishlashini ta'minlash (flock)
# ---------------------------------------------------------------------------
exec 200>"$LOCK_FILE"
if ! flock -n 200; then
  log "Boshqa backup jarayoni allaqachon ishlayapti, chiqildi."
  exit 0
fi

START_TS=$(date +%s)
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

TIMESTAMP="$(date '+%d_%m_%Y_%H%M')"   # kun_oy_yil_soatdaqiqa — talab qilingan tartib
BASENAME="backup_${TIMESTAMP}"
PLAIN_DUMP="${BACKUP_DIR}/${BASENAME}.dump"
ENCRYPTED_FILE="${BACKUP_DIR}/${BASENAME}.dump.gpg"

log "=== Zaxira boshlandi: ${TIMESTAMP} ==="

# ---------------------------------------------------------------------------
# 3. Bazani dump qilish — pg_dump custom format (-Fc)
#    * -Fc: siqilgan, binary, selektiv/parallel restore qilish mumkin bo'lgan
#      professional standart format (oddiy .sql.gz'dan ko'ra tavsiya etiladi).
#    * pg_dump MVCC orqali bazaning bitta vaqtdagi izchil ("consistent
#      snapshot") holatini o'qiydi — hech qanday qator qulflanmaydi,
#      yozish/o'qish so'rovlariga (API request/response) ta'sir qilmaydi,
#      va hech narsani o'chirmaydi yoki o'zgartirmaydi (faqat READ).
# ---------------------------------------------------------------------------
log "pg_dump ishga tushdi..."
pg_dump "$DATABASE_URL" \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-privileges \
  --file="$PLAIN_DUMP"
chmod 600 "$PLAIN_DUMP"
log "pg_dump tugadi: $(du -h "$PLAIN_DUMP" | cut -f1)"

# Dump butunligini tekshirish — buzilgan fayl Telegram'ga ketib qolmasin.
log "Dump butunligi tekshirilmoqda (pg_restore --list)..."
pg_restore --list "$PLAIN_DUMP" >/dev/null

CHECKSUM="$(sha256sum "$PLAIN_DUMP" | cut -d' ' -f1)"
log "SHA256 (shifrlanmagan): ${CHECKSUM}"

# ---------------------------------------------------------------------------
# 4. Shifrlash (GPG, asymmetric — faqat ochiq kalit bilan)
#    Serverda faqat OCHIQ kalit turadi. Maxfiy kalit serverda SAQLANMAYDI —
#    u faqat sizda (offline/parol menejerida) bo'ladi. Shu sababli server
#    to'liq buzib kirilsa ham, tajovuzkor zaxiralarni DECHIFRLAY OLMAYDI.
# ---------------------------------------------------------------------------
log "GPG bilan shifrlanmoqda (recipient: ${GPG_RECIPIENT})..."
gpg --batch --yes --trust-model always \
  --recipient "$GPG_RECIPIENT" \
  --output "$ENCRYPTED_FILE" \
  --encrypt "$PLAIN_DUMP"
chmod 600 "$ENCRYPTED_FILE"

# Shifrlanmagan dump endi kerak emas — diskdan ishonchli o'chiriladi (shred).
shred -u "$PLAIN_DUMP"
unset PLAIN_DUMP

ENC_CHECKSUM="$(sha256sum "$ENCRYPTED_FILE" | cut -d' ' -f1)"
ENC_SIZE_BYTES=$(stat -c%s "$ENCRYPTED_FILE" 2>/dev/null || stat -f%z "$ENCRYPTED_FILE")
ENC_SIZE_HUMAN="$(du -h "$ENCRYPTED_FILE" | cut -f1)"
log "Shifrlash tugadi. Hajm: ${ENC_SIZE_HUMAN}, SHA256: ${ENC_CHECKSUM}"

# ---------------------------------------------------------------------------
# 5. Telegram'ga yuborish (50MB limitidan oshsa — qismlarga bo'lib yuboriladi)
# ---------------------------------------------------------------------------
DURATION=$(( $(date +%s) - START_TS ))
CAPTION="🗄 <b>AvtoDiler DB zaxira</b>${NL}📅 ${TIMESTAMP//_/.}${NL}💾 Hajm: ${ENC_SIZE_HUMAN}${NL}🖥 Server: ${HOSTNAME_LABEL}${NL}⏱ Davomiyligi: ${DURATION}s${NL}🔐 SHA256 (shifrlangan): <code>${ENC_CHECKSUM}</code>"

if (( ENC_SIZE_BYTES > TELEGRAM_CHUNK_BYTES )); then
  log "Fayl ${TELEGRAM_CHUNK_BYTES} baytdan katta — qismlarga bo'linmoqda..."
  split -b "$TELEGRAM_CHUNK_BYTES" -d -a 3 "$ENCRYPTED_FILE" "${ENCRYPTED_FILE}.part"
  PART_FILES=("${ENCRYPTED_FILE}".part*)
  PART_COUNT=${#PART_FILES[@]}
  log "${PART_COUNT} qismga bo'lindi."

  tg_send_message "📦 Zaxira ${PART_COUNT} qismga bo'lindi (asl hajm ${ENC_SIZE_HUMAN}). Qismlar birin-ketin yuboriladi. Qayta yig'ish uchun: barcha qismlarni tartib bilan <code>cat</code> qiling, so'ng GPG bilan dechifrlang."

  i=1
  for part in "${PART_FILES[@]}"; do
    tg_send_document "$part" "${CAPTION}${NL}🔢 Qism: ${i}/${PART_COUNT}"
    rm -f "$part"
    i=$((i + 1))
  done
else
  tg_send_document "$ENCRYPTED_FILE" "$CAPTION"
fi

log "Telegram'ga muvaffaqiyatli yuborildi."

# ---------------------------------------------------------------------------
# 6. Lokal tozalash — faqat oxirgi N nusxa saqlanadi (ishlab chiqarish ma'lumotlariga
#    HECH QACHON tegilmaydi, faqat o'zi yaratgan zaxira fayllari o'chiriladi).
# ---------------------------------------------------------------------------
log "Eski zaxira fayllari tozalanmoqda (oxirgi ${RETENTION_COUNT} tasi saqlanadi)..."
# shellcheck disable=SC2012
ls -1t "${BACKUP_DIR}"/backup_*.dump.gpg 2>/dev/null | tail -n +$((RETENTION_COUNT + 1)) | while read -r old_file; do
  log "O'chirilmoqda: $old_file"
  shred -u "$old_file"
done

log "=== Zaxira yakunlandi: ${BASENAME} (${DURATION}s) ==="
