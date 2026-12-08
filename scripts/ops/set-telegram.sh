#!/usr/bin/env bash
#
# AvtoHisob — Telegram bot tokeni va guruh Chat ID'sini /etc/avtohisob/backup.env ga yozadi (root).
# Qiymatlar buyruq qatorida emas, STDIN orqali beriladi (ps / bash tarixida ko'rinmaydi):
#   1-qator: bot tokeni   2-qator: chat ID (guruh uchun odatda -100... bilan boshlanadi)
#
#   ssh root@server '/opt/avtohisob-ops/set-telegram.sh' < fayl   (yoki lokal avtohisob-sozlash.ps1)
#
# Yozishdan oldin tekshiradi: token haqiqiymi (getMe) va bot guruhga xabar yubora oladimi.
set -euo pipefail
CFG=/etc/avtohisob/backup.env
[[ $EUID -eq 0 ]] || { echo "root sifatida ishga tushiring" >&2; exit 1; }
[[ -f "$CFG" ]] || { echo "$CFG yo'q — avval install-ops.sh" >&2; exit 1; }

IFS= read -r TOKEN || true
IFS= read -r CHAT || true
TOKEN="$(printf '%s' "$TOKEN" | tr -d '\r[:space:]')"
CHAT="$(printf '%s' "$CHAT" | tr -d '\r[:space:]')"
[[ "$TOKEN" =~ ^[0-9]{5,12}:[A-Za-z0-9_-]{30,}$ ]] || { echo "XATO: bot tokeni formati noto'g'ri" >&2; exit 1; }
[[ "$CHAT" =~ ^-?[0-9]{5,20}$ ]] || { echo "XATO: chat ID formati noto'g'ri" >&2; exit 1; }

api() { curl -sS --max-time 20 -K - "${@:2}" <<<"url = \"https://api.telegram.org/bot${TOKEN}/$1\""; }
me="$(api getMe)"
[[ "$me" == *'"ok":true'* ]] || { echo "XATO: token qabul qilinmadi (getMe)" >&2; exit 1; }
bot="$(sed -nE 's/.*"username":"([^"]+)".*/\1/p' <<<"$me")"
res="$(api sendMessage --data-urlencode "chat_id=$CHAT" --data "parse_mode=HTML" \
  --data-urlencode "text=🔐 <b>AvtoHisob</b>: server zaxira va nazorat xabarlari shu guruhga keladi.")"
[[ "$res" == *'"ok":true'* ]] || { echo "XATO: bot guruhga yoza olmadi — bot guruhda va chat ID to'g'rimi? Javob: $(sed -nE 's/.*"description":"([^"]+)".*/\1/p' <<<"$res")" >&2; exit 1; }

tmp="$(mktemp /etc/avtohisob/.cfg.XXXXXX)"
grep -v -E '^TELEGRAM_(BOT_TOKEN|CHAT_ID)=' "$CFG" > "$tmp" || true
printf 'TELEGRAM_BOT_TOKEN="%s"\nTELEGRAM_CHAT_ID="%s"\n' "$TOKEN" "$CHAT" >> "$tmp"
chmod 600 "$tmp"; mv "$tmp" "$CFG"
echo "OK: @$bot guruhga yoza oladi, sozlama saqlandi."
