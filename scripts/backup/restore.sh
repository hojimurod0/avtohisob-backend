#!/usr/bin/env bash
#
# AvtoDiler — Telegram'dan olingan shifrlangan zaxira (.dump.gpg yoki qismlar)
# faylini dechifrlab, PostgreSQL bazasiga qayta tiklaydi.
#
# Ishlatilishi:
#   # Bir butun fayl bo'lsa:
#   bash restore.sh backup_03_11_2026_0000.dump.gpg "postgresql://user:pass@host:5432/dbname"
#
#   # Qismlardan iborat bo'lsa, avval ularni tartib bilan birlashtiring:
#   cat backup_..._0000.dump.gpg.part000 backup_..._0000.dump.gpg.part001 ... > backup_..._0000.dump.gpg
#   bash restore.sh backup_..._0000.dump.gpg "postgresql://user:pass@host:5432/dbname"
#
# Diqqat: bu skript MAVJUD bazani RESTORE qiladi — bo'sh/yangi bazaga
# qaytarishni tavsiya etamiz, ishlab turgan production bazasiga bevosita
# qo'llamang.
set -euo pipefail

ENCRYPTED_FILE="${1:?Foydalanish: restore.sh <fayl.dump.gpg> <target-database-url> [kutilgan-sha256]}"
TARGET_DB_URL="${2:?Foydalanish: restore.sh <fayl.dump.gpg> <target-database-url> [kutilgan-sha256]}"
EXPECTED_SHA256="${3:-}"

if [[ ! -f "$ENCRYPTED_FILE" ]]; then
  echo "XATO: fayl topilmadi: $ENCRYPTED_FILE" >&2
  exit 1
fi

if [[ -n "$EXPECTED_SHA256" ]]; then
  ACTUAL="$(sha256sum "$ENCRYPTED_FILE" | cut -d' ' -f1)"
  if [[ "$ACTUAL" != "$EXPECTED_SHA256" ]]; then
    echo "XATO: SHA256 mos kelmadi! Fayl buzilgan yoki o'zgartirilgan bo'lishi mumkin." >&2
    echo "Kutilgan: $EXPECTED_SHA256" >&2
    echo "Haqiqiy:  $ACTUAL" >&2
    exit 1
  fi
  echo "SHA256 tasdiqlandi: $ACTUAL"
fi

PLAIN_DUMP="${ENCRYPTED_FILE%.gpg}"

echo "Dechifrlanmoqda (maxfiy GPG kalit talab qilinadi)..."
gpg --batch --yes --output "$PLAIN_DUMP" --decrypt "$ENCRYPTED_FILE"
chmod 600 "$PLAIN_DUMP"

echo "Dump butunligi tekshirilmoqda..."
pg_restore --list "$PLAIN_DUMP" >/dev/null

echo "Bazaga qayta tiklanmoqda: ${TARGET_DB_URL%%@*}@***"
pg_restore \
  --clean --if-exists \
  --no-owner --no-privileges \
  --dbname="$TARGET_DB_URL" \
  "$PLAIN_DUMP"

echo "Vaqtinchalik dechifrlangan fayl o'chirilmoqda..."
shred -u "$PLAIN_DUMP"

echo "Qayta tiklash yakunlandi."
