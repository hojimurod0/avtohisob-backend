#!/usr/bin/env bash
#
# AvtoHisob — Telegram'dan olingan shifrlangan zaxira (backup_*.tar.gpg) faylini
# dechifrlab, PostgreSQL bazasiga qayta tiklaydi.
#
# Ishlatilishi:
#   bash restore.sh backup_03_11_2026_200040.tar.gpg "postgresql://user:pass@host:5432/dbname"
#
#   # Fayl qismlarga bo'lingan bo'lsa, avval ularni tartib bilan birlashtiring:
#   cat backup_..._.tar.gpg.part000 backup_..._.tar.gpg.part001 > backup_..._.tar.gpg
#
# Rasmlarni ham tiklash (zaxirada uploads.tar bo'lsa) — bo'sh papkaga:
#   RESTORE_UPLOADS_TO=/var/lib/avtohisob/uploads bash restore.sh backup_....tar.gpg "postgresql://..."
# Bitta dilerni tiklash uchun: restore-dealer.mjs (avval shu skript bilan vaqtinchalik bazaga tiklang).
#
# Diqqat: bu skript MAVJUD bazani RESTORE qiladi — bo'sh/yangi bazaga qaytarishni
# tavsiya etamiz, ishlab turgan production bazasiga bevosita qo'llamang.
set -euo pipefail

ENCRYPTED_FILE="${1:?Foydalanish: restore.sh <fayl.tar.gpg> <target-database-url> [kutilgan-sha256]}"
TARGET_DB_URL="${2:?Foydalanish: restore.sh <fayl.tar.gpg> <target-database-url> [kutilgan-sha256]}"
EXPECTED_SHA256="${3:-}"

if [[ ! -f "$ENCRYPTED_FILE" ]]; then
  echo "XATO: fayl topilmadi: $ENCRYPTED_FILE" >&2
  exit 1
fi

if [[ -n "$EXPECTED_SHA256" ]]; then
  ACTUAL="$(sha256sum "$ENCRYPTED_FILE" | cut -d' ' -f1)"
  if [[ "$ACTUAL" != "$EXPECTED_SHA256" ]]; then
    echo "XATO: SHA256 mos kelmadi! Fayl buzilgan yoki o'zgartirilgan bo'lishi mumkin." >&2
    exit 1
  fi
  echo "SHA256 tasdiqlandi."
fi

WORK_DIR="$(mktemp -d)"
chmod 700 "$WORK_DIR"
cleanup() {
  find "$WORK_DIR" -type f -exec shred -u {} + 2>/dev/null || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "Dechifrlanmoqda (maxfiy GPG kalit talab qilinadi)..."
gpg --batch --yes --output "$WORK_DIR/payload.tar" --decrypt "$ENCRYPTED_FILE"
tar -C "$WORK_DIR" -xf "$WORK_DIR/payload.tar" database.dump

echo "Dump butunligi tekshirilmoqda..."
pg_restore --list "$WORK_DIR/database.dump" >/dev/null

echo "Bazaga qayta tiklanmoqda..."
pg_restore \
  --clean --if-exists \
  --no-owner --no-privileges \
  --dbname="$TARGET_DB_URL" \
  "$WORK_DIR/database.dump"

RESTORE_UPLOADS_TO="${RESTORE_UPLOADS_TO:-}"
if [[ -n "$RESTORE_UPLOADS_TO" ]]; then
  if tar -tf "$WORK_DIR/payload.tar" uploads.tar >/dev/null 2>&1; then
    echo "Rasmlar tiklanmoqda: $RESTORE_UPLOADS_TO"
    mkdir -p "$RESTORE_UPLOADS_TO"
    tar -C "$WORK_DIR" -xf "$WORK_DIR/payload.tar" uploads.tar
    tar -C "$RESTORE_UPLOADS_TO" -xf "$WORK_DIR/uploads.tar"
    tar -C "$WORK_DIR" -xf "$WORK_DIR/payload.tar" uploads-manifest.txt 2>/dev/null && cp "$WORK_DIR/uploads-manifest.txt" "$RESTORE_UPLOADS_TO/.restore-manifest.txt" || true
    echo "Rasmlar tiklandi. Backend foydalanuvchisiga egalik bering: chown -R <user> \"$RESTORE_UPLOADS_TO\""
  else
    echo "OGOHLANTIRISH: bu zaxirada rasmlar (uploads.tar) yo'q."
  fi
fi

echo "Qayta tiklash yakunlandi. Vaqtinchalik fayllar o'chirildi."
