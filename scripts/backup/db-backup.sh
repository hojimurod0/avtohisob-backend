#!/usr/bin/env bash
#
# AvtoHisob — PostgreSQL bazasining kunlik zaxira nusxasini oladi va Telegram guruhga yuboradi.
#
# Ishlatilishi:  bash db-backup.sh   (repodagi nusxadan ishga tushiriladi — export-report.mjs shu yerdan topiladi)
# Cron: qo'lda yozilmaydi — scripts/ops/install-ops.sh o'rnatadi (/etc/cron.d/avtohisob, 02:30, /opt/avtohisob-ops). Qo'llanma: DEPLOY.md §5.
# Sinov (Telegram'ga yubormaydi, xabarlarni ekranga chiqaradi): DRY_RUN=1 bash db-backup.sh
#
# Sozlamalar BACKUP_ENV_FILE (standart: /etc/avtohisob/backup.env) faylidan o'qiladi —
# u repoda emas, serverda, 600 ruxsat bilan turadi. Namuna: scripts/backup/backup.env.example
#
# Har kuni ikki fayl yuboriladi (nomda faqat sana: hisobot_8_dekabr):
#   hisobot_KUN_OY.xlsx       — parolli Excel hisobot (REPORT_PASSWORD berilgan bo'lsa; REPORT_DEALERSHIP_ID=all — barcha salonlar)
#   hisobot_KUN_OY.tar.gpg — texnik zaxira, GPG bilan shifrlangan. Ichida:
#       database.dump — pg_dump custom format (restore.sh bilan qayta tiklash uchun)
#       data.sql      — shu dump'dan olingan o'qiladigan ma'lumotlar (viewer/backup-viewer.html uchun)
#       uploads.tar   — UPLOAD_DIR dagi rasmlar (pasport, mashina), BACKUP_UPLOADS=0 bo'lmasa
#       uploads-manifest.txt — diler (papka) bo'yicha rasmlar hajmi va soni
#
# Talab qilinadigan dastur(lar): pg_dump, pg_restore, gpg, tar, curl, sha256sum, split, flock, shred;
# Excel hisobot uchun qo'shimcha: node va backend'ning `pnpm build` qilingan nusxasi.
set -Eeuo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ---------------------------------------------------------------------------
# 0. Sozlamalarni yuklash
# ---------------------------------------------------------------------------
ENV_FILE="${BACKUP_ENV_FILE:-/etc/avtohisob/backup.env}"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "XATO: sozlamalar fayli topilmadi: $ENV_FILE" >&2
  exit 1
fi
# Fayl bash sifatida bajariladi, shuning uchun uni boshqa foydalanuvchilar o'qiy/yoza olmasligi shart.
ENV_MODE="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE")"
if [[ "$ENV_MODE" != "600" && "$ENV_MODE" != "400" ]]; then
  echo "XATO: $ENV_FILE ruxsati $ENV_MODE — 600 bo'lishi kerak (chmod 600)" >&2
  exit 1
fi
# shellcheck disable=SC1090
source "$ENV_FILE"

: "${DATABASE_URL:?DATABASE_URL backup.env da ko'rsatilmagan}"
: "${GPG_RECIPIENT:?GPG_RECIPIENT (shifrlash uchun ochiq kalit identifikatori) ko'rsatilmagan}"

DRY_RUN="${DRY_RUN:-0}"
if [[ "$DRY_RUN" != "1" ]]; then
  : "${TELEGRAM_BOT_TOKEN:?TELEGRAM_BOT_TOKEN backup.env da ko'rsatilmagan}"
  : "${TELEGRAM_CHAT_ID:?TELEGRAM_CHAT_ID backup.env da ko'rsatilmagan}"
fi

BACKUP_DIR="${BACKUP_DIR:-/var/backups/avtohisob}"
RETENTION_COUNT="${RETENTION_COUNT:-5}"                   # lokalda nechta oxirgi nusxa saqlansin
TELEGRAM_CHUNK_BYTES="${TELEGRAM_CHUNK_BYTES:-45000000}"  # ~45MB (Telegram limiti 50MB)
LOCK_FILE="${LOCK_FILE:-/var/run/avtohisob-backup.lock}"
LOG_FILE="${LOG_FILE:-/var/log/avtohisob-backup.log}"
# Excel hisobot backend kodini (dist/, node_modules) ishlatadi. Root bu kodni ishga tushirmaydi —
# u ilova foydalanuvchisi (REPORT_RUN_AS) nomidan, faqat o'qiydigan baza roli bilan ishlaydi.
REPORT_APP_DIR="${REPORT_APP_DIR:-/var/www/avtohisob/backend}"
REPORT_SCRIPT="${REPORT_SCRIPT:-${REPORT_APP_DIR}/scripts/backup/export-report.mjs}"
REPORT_RUN_AS="${REPORT_RUN_AS:-avtohisob}"
REPORT_DEALERSHIP_ID="${REPORT_DEALERSHIP_ID:-all}"
# To'liq tiklash uchun sozlama fayllari ham shifrlangan zaxiraga qo'shiladi (config/ papkasi).
BACKUP_CONFIG_FILES="${BACKUP_CONFIG_FILES:-/var/www/avtohisob/backend/.env /etc/nginx/conf.d/avtohisob.conf /etc/nginx/sites-available/avto-hisob.uz /etc/cron.d/avtohisob}"
NODE_BIN="${NODE_BIN:-node}"   # cron'ning PATH'ida node bo'lmasa, to'liq yo'lni bering (masalan nvm bilan o'rnatilgan bo'lsa)
# Mijoz hisoboti (Excel) shu chatga boradi; berilmasa texnik zaxira bilan bir chatga.
TELEGRAM_CLIENT_CHAT_ID="${TELEGRAM_CLIENT_CHAT_ID:-${TELEGRAM_CHAT_ID:-}}"
# Rasmlar (pasport, mashina) papkasi — backend .env dagi UPLOAD_DIR bilan bir xil bo'lsin.
UPLOAD_DIR="${UPLOAD_DIR:-}"
BACKUP_UPLOADS="${BACKUP_UPLOADS:-1}"   # 0 — rasmlar zaxiraga qo'shilmaydi (masalan alohida rsync bilan olinsa)

# GPG_RECIPIENT bir nechta bo'lishi mumkin (bo'sh joy bilan): masalan dasturchi va mijoz kaliti.
# Har biri zaxirani o'z maxfiy kaliti bilan ocha oladi.
GPG_RECIPIENT_ARGS=()
for recipient in $GPG_RECIPIENT; do
  GPG_RECIPIENT_ARGS+=(--recipient "$recipient")
done

# ---------------------------------------------------------------------------
# 1. Yordamchi funksiyalar
# ---------------------------------------------------------------------------
# Telegram xabarlarida haqiqiy yangi qator. curl --data-urlencode "%0A" matnining
# '%' belgisini qayta kodlab yuboradi va Telegram uni harf sifatida ko'rsatadi,
# shuning uchun doim haqiqiy newline belgisi ishlatiladi.
NL=$'\n'
WORK_DIR=""
REPORT_FILE=""

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }

# Bot tokeni URL ichida bo'lgani uchun u curl'ga buyruq qatori orqali emas, stdin (-K -) orqali
# beriladi — aks holda serverdagi boshqa foydalanuvchilar `ps` da tokenni ko'rishi mumkin.
tg_api() {
  local method="$1"; shift
  curl -sS --fail --retry 3 --retry-delay 5 -K - "$@" >/dev/null \
    <<<"url = \"https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}\""
}

tg_send_message() {
  local text="$1"
  if [[ "$DRY_RUN" == "1" ]]; then
    printf '[DRY_RUN] sendMessage:\n%s\n' "$text"
    return 0
  fi
  tg_api sendMessage \
    --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" \
    --data-urlencode "text=${text}" \
    --data-urlencode "parse_mode=HTML"
}

tg_send_document() {
  local file_path="$1" caption="$2" chat_id="${3:-${TELEGRAM_CHAT_ID:-}}"
  if [[ "$DRY_RUN" == "1" ]]; then
    printf '[DRY_RUN] sendDocument: %s\n%s\n' "$(basename "$file_path")" "$caption"
    return 0
  fi
  tg_api sendDocument \
    -F "chat_id=${chat_id}" \
    -F "document=@${file_path}" \
    -F "caption=${caption}" \
    -F "parse_mode=HTML"
}

# Vaqtinchalik ishchi papkadagi shifrlanmagan fayllarni ishonchli o'chiradi
# (muvaffaqiyatda ham, xatoda ham chiqishda ishlaydi).
cleanup() {
  if [[ -n "$WORK_DIR" && -d "$WORK_DIR" ]]; then
    find "$WORK_DIR" -type f -exec shred -u {} + 2>/dev/null || true
    rm -rf "$WORK_DIR"
  fi
  # Mijoz hisoboti (parolli Excel) yuborilgach lokalda saqlanmaydi.
  if [[ -n "$REPORT_FILE" && -f "$REPORT_FILE" ]]; then
    shred -u "$REPORT_FILE" 2>/dev/null || rm -f "$REPORT_FILE"
  fi
}
trap cleanup EXIT

# Har qanday xatolikda (set -e tufayli to'xtaganda) Telegram guruhga ogohlantirish yuboriladi.
on_error() {
  local exit_code=$? line_no=${1:-"?"}
  local tail_log=""
  if [[ -f "$LOG_FILE" ]]; then
    tail_log="$(tail -n 15 "$LOG_FILE" 2>/dev/null | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')"
  fi
  log "XATOLIK: skript $line_no-qatorda to'xtadi (exit=$exit_code)"
  tg_send_message "⚠️ <b>AvtoHisob zaxira olishda xatolik yuz berdi!</b>${NL}Vaqt: $(date '+%d.%m.%Y %H:%M:%S')${NL}${NL}So'nggi loglar:${NL}<pre>${tail_log}</pre>" || true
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
WORK_DIR="$(mktemp -d "${BACKUP_DIR}/.work.XXXXXX")"
chmod 700 "$WORK_DIR"

DISPLAY_DATE="$(date '+%d.%m.%Y %H:%M:%S')"   # xabarda: kun.oy.yil soat:daqiqa:sekund
# Fayl nomida faqat sana. Shu kunda qayta ishga tushirilsa, eskisi ustiga yozilmasligi uchun _2, _3 qo'shiladi.
# Nom AvtoDiler'dagidek: hisobot_8_dekabr (.xlsx va .tar.gpg).
UZ_MONTHS=(yanvar fevral mart aprel may iyun iyul avgust sentabr oktabr noyabr dekabr)
DAY_STAMP="$(date '+%-d')_${UZ_MONTHS[$(( $(date '+%-m') - 1 ))]}"
BASENAME="hisobot_${DAY_STAMP}"
run_no=1
while [[ -e "${BACKUP_DIR}/${BASENAME}.tar.gpg" ]]; do
  run_no=$((run_no + 1))
  BASENAME="hisobot_${DAY_STAMP}_${run_no}"
done
DUMP_FILE="${WORK_DIR}/database.dump"
DATA_FILE="${WORK_DIR}/data.sql"
PAYLOAD_FILE="${WORK_DIR}/payload.tar"
ENCRYPTED_FILE="${BACKUP_DIR}/${BASENAME}.tar.gpg"

log "=== Zaxira boshlandi: ${BASENAME} ==="

# ---------------------------------------------------------------------------
# 3. Bazani dump qilish — pg_dump custom format (-Fc)
#    * -Fc: siqilgan, selektiv/parallel restore qilish mumkin bo'lgan
#      professional standart format.
#    * pg_dump MVCC orqali bazaning bitta vaqtdagi izchil ("consistent
#      snapshot") holatini o'qiydi — qatorlar qulflanmaydi, API so'rovlariga
#      ta'sir qilmaydi va hech narsani o'chirmaydi yoki o'zgartirmaydi (faqat READ).
# ---------------------------------------------------------------------------
log "pg_dump ishga tushdi..."
# Baza paroli buyruq qatorida (`ps` da) ko'rinmasligi uchun URL'dan ajratilib PGPASSWORD ga o'tkaziladi.
DB_CONN="$DATABASE_URL"
if [[ "$DATABASE_URL" =~ ^(postgres(ql)?://[^:/@]+):([^@]*)@(.+)$ ]]; then
  PGPASSWORD="$(printf '%b' "${BASH_REMATCH[3]//%/\\x}")"   # %40 -> @ kabi URL kodlashni ochadi
  export PGPASSWORD
  DB_CONN="${BASH_REMATCH[1]}@${BASH_REMATCH[4]}"
fi
pg_dump "$DB_CONN" \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-privileges \
  --file="$DUMP_FILE"
log "pg_dump tugadi: $(du -h "$DUMP_FILE" | cut -f1)"

# Dump butunligini tekshirish — buzilgan fayl Telegram'ga ketib qolmasin.
log "Dump butunligi tekshirilmoqda (pg_restore --list)..."
pg_restore --list "$DUMP_FILE" >/dev/null

# O'qiladigan nusxa — aynan shu dump'dan (alohida so'rov emas), shuning uchun
# ikkalasi bir vaqtdagi bir xil holat. Viewer shu faylni o'qiydi.
pg_restore --data-only --no-owner --no-privileges --file="$DATA_FILE" "$DUMP_FILE"

# ---------------------------------------------------------------------------
# 3a. Tiklash testi (standart: haftada bir, yakshanba). "Tiklab ko'rilmagan zaxira — zaxira emas":
#     dump vaqtinchalik bazaga to'liq tiklanadi va har jadvaldagi qatorlar soni dump ichidagi
#     (data.sql) son bilan solishtiriladi. Root sifatida ishlaydi (postgres orqali createdb).
#     RESTORE_TEST_DAY: 1=Du … 7=Ya, "daily" — har kuni, "off" — o'chiq. Qo'lda: FORCE_RESTORE_TEST=1
# ---------------------------------------------------------------------------
RESTORE_RESULT=""
restore_test() {
  local db="avtohisob_restore_test" expected actual diff tables rows
  if [[ $EUID -ne 0 ]]; then
    log "Tiklash testi o'tkazib yuborildi (root emas)"
    return 0
  fi
  log "Tiklash testi: vaqtinchalik baza $db"
  runuser -u postgres -- dropdb --if-exists "$db"
  runuser -u postgres -- createdb "$db"
  # Dump fayli root'niki (600) — postgres uni stdin orqali o'qiydi.
  if ! runuser -u postgres -- pg_restore --no-owner --no-privileges --exit-on-error -d "$db" < "$DUMP_FILE"; then
    runuser -u postgres -- dropdb --if-exists "$db"
    log "XATO: dump vaqtinchalik bazaga tiklanmadi"
    return 1
  fi
  # Kutilgan: data.sql dagi COPY bloklari (bir qator = bir yozuv). Haqiqiy: tiklangan bazadagi count(*).
  expected="$(awk '/^COPY /{t=$2; gsub(/"|^public\./,"",t); n=0; inb=1; next}
                   inb && /^\\\.$/{print t, n; inb=0; next}
                   inb{n++}' "$DATA_FILE" | sort)"
  actual="$(runuser -u postgres -- psql -X -At -F' ' -d "$db" -c "
    select table_name,
           (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text
      from information_schema.tables
     where table_schema = 'public' and table_type = 'BASE TABLE'" | sort)"
  runuser -u postgres -- dropdb --if-exists "$db"
  diff="$(join -a1 -e MISSING -o 0,1.2,2.2 <(echo "$expected") <(echo "$actual") | awk '$2 != $3')"
  if [[ -n "$diff" ]]; then
    log "XATO: tiklash testida qatorlar soni mos emas:"$'\n'"$diff"
    return 1
  fi
  tables="$(echo "$expected" | grep -c .)"
  rows="$(echo "$expected" | awk '{s+=$2} END{print s+0}')"
  RESTORE_RESULT="🧪 Tiklash testi: o'tdi (${tables} jadval, ${rows} yozuv mos)"
  log "$RESTORE_RESULT"
}
RESTORE_TEST_DAY="${RESTORE_TEST_DAY:-7}"
if [[ "${FORCE_RESTORE_TEST:-0}" == "1" || "$RESTORE_TEST_DAY" == "daily" || "$RESTORE_TEST_DAY" == "$(date +%u)" ]]; then
  restore_test
fi

PAYLOAD_ITEMS=(database.dump data.sql)

# Rasmlar: bazada faqat fayl nomi bor, rasmlarning o'zi diskda. Server yo'qolsa ular ham kerak.
if [[ "$BACKUP_UPLOADS" != "0" ]]; then
  if [[ -n "$UPLOAD_DIR" && -d "$UPLOAD_DIR" ]]; then
    log "Rasmlar arxivlanmoqda: $UPLOAD_DIR"
    MANIFEST_FILE="${WORK_DIR}/uploads-manifest.txt"
    {
      echo "# AvtoHisob rasmlari: diler_id  bayt  fayllar  ($(date '+%d.%m.%Y %H:%M:%S'))"
      for dealer_dir in "$UPLOAD_DIR"/*/; do
        [[ -d "$dealer_dir" ]] || continue
        bytes="$(du -sb "$dealer_dir" 2>/dev/null | cut -f1)"
        files="$(find "$dealer_dir" -type f | wc -l | tr -d ' ')"
        echo "$(basename "$dealer_dir")  ${bytes:-0}  ${files}"
      done
    } > "$MANIFEST_FILE"
    tar --format=gnu -C "$UPLOAD_DIR" -cf "${WORK_DIR}/uploads.tar" .
    chmod 600 "$MANIFEST_FILE" "${WORK_DIR}/uploads.tar"
    PAYLOAD_ITEMS+=(uploads.tar uploads-manifest.txt)
    log "Rasmlar arxivi: $(du -h "${WORK_DIR}/uploads.tar" | cut -f1)"
  else
    log "OGOHLANTIRISH: UPLOAD_DIR berilmagan yoki topilmadi — rasmlar zaxiraga KIRMADI"
    tg_send_message "⚠️ Zaxirada rasmlar yo'q: backup.env da UPLOAD_DIR berilmagan yoki papka topilmadi. Dasturchiga xabar bering."
  fi
else
  log "BACKUP_UPLOADS=0 — rasmlar zaxiraga qo'shilmadi."
fi

# Sozlamalar (.env — JWT kalitlari va admin sozlamasi, nginx, cron): ularsiz server qayta qurilganda
# foydalanuvchilar tizimdan chiqib ketadi va admin panel ishlamaydi.
mkdir -m 700 "${WORK_DIR}/config"
for cfg_file in $BACKUP_CONFIG_FILES; do
  if [[ -r "$cfg_file" ]]; then
    cp -p "$cfg_file" "${WORK_DIR}/config/$(echo "${cfg_file#/}" | tr '/' '_')"
  else
    log "OGOHLANTIRISH: sozlama fayli topilmadi: $cfg_file"
  fi
done
chmod -R go-rwx "${WORK_DIR}/config"
PAYLOAD_ITEMS+=(config)

tar --format=gnu -C "$WORK_DIR" -cf "$PAYLOAD_FILE" "${PAYLOAD_ITEMS[@]}"
chmod 600 "$DUMP_FILE" "$DATA_FILE" "$PAYLOAD_FILE"

# ---------------------------------------------------------------------------
# 4. Shifrlash (GPG, asymmetric — faqat ochiq kalit bilan)
#    Serverda faqat OCHIQ kalit turadi. Maxfiy kalit serverda SAQLANMAYDI —
#    u faqat egasida bo'ladi. Shu sababli server to'liq buzib kirilsa ham,
#    tajovuzkor zaxiralarni DECHIFRLAY OLMAYDI.
# ---------------------------------------------------------------------------
log "GPG bilan shifrlanmoqda..."
gpg --batch --yes --trust-model always \
  "${GPG_RECIPIENT_ARGS[@]}" \
  --output "$ENCRYPTED_FILE" \
  --encrypt "$PAYLOAD_FILE"
chmod 600 "$ENCRYPTED_FILE"

# Shifrlanmagan fayllar endi kerak emas — ishonchli o'chiriladi.
cleanup
WORK_DIR=""

ENC_CHECKSUM="$(sha256sum "$ENCRYPTED_FILE" | cut -d' ' -f1)"
ENC_SIZE_BYTES=$(stat -c%s "$ENCRYPTED_FILE" 2>/dev/null || stat -f%z "$ENCRYPTED_FILE")
log "Shifrlash tugadi. Hajm: $(du -h "$ENCRYPTED_FILE" | cut -f1), SHA256: ${ENC_CHECKSUM}"

# ---------------------------------------------------------------------------
# 5. Mijoz uchun parolli Excel hisobot (ixtiyoriy). Bu bosqich muvaffaqiyatsiz
#    bo'lsa ham asosiy (texnik) zaxira baribir yuboriladi.
# ---------------------------------------------------------------------------
if [[ -n "${REPORT_PASSWORD:-}" ]]; then
  log "Excel hisobot tayyorlanmoqda (salon: ${REPORT_DEALERSHIP_ID})..."
  REPORT_FILE="${BACKUP_DIR}/${BASENAME}.xlsx"
  REPORT_TMP="$(mktemp -d)"
  chmod 700 "$REPORT_TMP"
  if [[ $EUID -eq 0 ]]; then chown "$REPORT_RUN_AS" "$REPORT_TMP"; fi
  # Parol va baza manzili buyruq qatorida emas, muhit o'zgaruvchisida (runuser muhitni saqlaydi).
  if (
    cd "$REPORT_TMP"
    export DATABASE_URL REPORT_PASSWORD REPORT_DEALERSHIP_ID
    if [[ $EUID -eq 0 ]]; then
      runuser -u "$REPORT_RUN_AS" -- "$NODE_BIN" "$REPORT_SCRIPT" "$REPORT_TMP/report.xlsx" "$DISPLAY_DATE"
    else
      "$NODE_BIN" "$REPORT_SCRIPT" "$REPORT_TMP/report.xlsx" "$DISPLAY_DATE"
    fi
  ) && [[ -s "$REPORT_TMP/report.xlsx" ]]; then
    install -m 600 "$REPORT_TMP/report.xlsx" "$REPORT_FILE"
  else
    log "OGOHLANTIRISH: Excel hisobot yaratilmadi (texnik zaxira baribir yuboriladi)"
    tg_send_message "⚠️ Excel hisobot yaratilmadi, texnik zaxira esa tayyor. Dasturchiga xabar bering."
    REPORT_FILE=""
  fi
  rm -rf "$REPORT_TMP"
else
  log "REPORT_PASSWORD berilmagan — Excel hisobot o'tkazib yuborildi."
fi

# ---------------------------------------------------------------------------
# 6. Telegram'ga yuborish (texnik fayl 50MB limitidan oshsa — qismlarga bo'lib yuboriladi)
# ---------------------------------------------------------------------------
# Xabar AvtoDiler'dagidek qisqa: Excel — sana bilan, shifrlangan fayl — "Dasturchi uchun".
# Tiklash testi, hajm va SHA256 logda (/var/log/avtohisob-backup.log); muammo bo'lsa alohida ogohlantirish keladi.
CAPTION="🗄 <b>AvtoHisob — kunlik zaxira</b>${NL}📅 Sana: ${DISPLAY_DATE}"

if [[ -n "$REPORT_FILE" ]]; then
  REPORT_SIZE_BYTES=$(stat -c%s "$REPORT_FILE" 2>/dev/null || stat -f%z "$REPORT_FILE")
  if (( REPORT_SIZE_BYTES > TELEGRAM_CHUNK_BYTES )); then
    log "OGOHLANTIRISH: Excel hisobot Telegram limitidan katta, yuborilmadi"
    tg_send_message "⚠️ Excel hisobot Telegram limitidan katta bo'lib ketdi, yuborilmadi. Dasturchiga xabar bering."
  else
    tg_send_document "$REPORT_FILE" "$CAPTION" "$TELEGRAM_CLIENT_CHAT_ID"
  fi
  # Mijozga ikkita bir xil xabar ketmasligi uchun texnik nusxa qisqa izoh bilan yuboriladi.
  CAPTION="Dasturchi uchun"
else
  CAPTION="${CAPTION}${NL}Dasturchi uchun"
fi

if (( ENC_SIZE_BYTES > TELEGRAM_CHUNK_BYTES )); then
  log "Fayl ${TELEGRAM_CHUNK_BYTES} baytdan katta — qismlarga bo'linmoqda..."
  split -b "$TELEGRAM_CHUNK_BYTES" -d -a 3 "$ENCRYPTED_FILE" "${ENCRYPTED_FILE}.part"
  PART_FILES=("${ENCRYPTED_FILE}".part*)
  PART_COUNT=${#PART_FILES[@]}
  log "${PART_COUNT} qismga bo'lindi."

  tg_send_message "📦 Zaxira ${PART_COUNT} qismga bo'lindi. Qismlar birin-ketin yuboriladi; qayta yig'ish uchun ularni tartib bilan <code>cat</code> qilib birlashtiring."

  i=1
  for part in "${PART_FILES[@]}"; do
    tg_send_document "$part" "${CAPTION} (qism ${i}/${PART_COUNT})"
    rm -f "$part"
    i=$((i + 1))
  done
else
  tg_send_document "$ENCRYPTED_FILE" "$CAPTION"
fi

log "Telegram'ga muvaffaqiyatli yuborildi."

# ---------------------------------------------------------------------------
# 7. Lokal tozalash — faqat oxirgi N nusxa saqlanadi (faqat shu skript yaratgan
#    zaxira fayllari o'chiriladi, ishlab chiqarish ma'lumotlariga tegilmaydi).
# ---------------------------------------------------------------------------
log "Eski zaxira fayllari tozalanmoqda (oxirgi ${RETENTION_COUNT} tasi saqlanadi)..."
# Faqat mavjud fayllar ro'yxatga olinadi: masalan, eski backup_*.gpg qolmagan bo'lsa, ls'ga
# ochilmagan glob berilib, u exit=2 qaytarardi va pipefail skriptni to'xtatardi.
shopt -s nullglob
old_backups=("${BACKUP_DIR}"/hisobot_*.gpg "${BACKUP_DIR}"/backup_*.gpg)
shopt -u nullglob
if (( ${#old_backups[@]} > RETENTION_COUNT )); then
  # shellcheck disable=SC2012
  ls -1t -- "${old_backups[@]}" | tail -n +$((RETENTION_COUNT + 1)) | while read -r old_file; do
    log "O'chirilmoqda: $old_file"
    shred -u "$old_file"
  done
fi

DURATION=$(( $(date +%s) - START_TS ))
log "=== Zaxira yakunlandi: ${BASENAME} (${DURATION}s) ==="
