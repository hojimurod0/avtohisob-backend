#!/usr/bin/env bash
#
# nginx sozlamasini ekranga chiqaradi.
#   bash scripts/deploy/render-nginx.sh port  PUBLIC_PORT [API_PORT]          # sertifikatsiz, alohida HTTP port
#   bash scripts/deploy/render-nginx.sh http  SERVER_IP                       # sertifikatdan oldin
#   bash scripts/deploy/render-nginx.sh https SERVER_IP [HTTPS_PORT] [API_PORT]
#   bash scripts/deploy/render-nginx.sh domain-http DOMEN               # domen: sertifikatdan oldin (80)
#   bash scripts/deploy/render-nginx.sh domain DOMEN [API_PORT]         # domen: to'liq HTTPS
# Masalan:
#   bash scripts/deploy/render-nginx.sh https SERVER_IP 443 4000 | sudo tee /etc/nginx/sites-available/avtohisob
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
MODE="${1:-}"; IP="${2:-}"; HTTPS_PORT="${3:-443}"; API_PORT="${4:-4000}"
BASE_DIR="${BASE_DIR:-/var/www/avtohisob}"
if [[ "$MODE" == "port" ]]; then
  PUBLIC_PORT="${2:-}"; API_PORT="${3:-4100}"
  [[ "$PUBLIC_PORT" =~ ^[0-9]+$ && "$API_PORT" =~ ^[0-9]+$ ]] || { echo "Ishlatilishi: render-nginx.sh port PUBLIC_PORT [API_PORT]" >&2; exit 1; }
  sed -e "s|__PUBLIC_PORT__|$PUBLIC_PORT|g" -e "s|__API_PORT__|$API_PORT|g" -e "s|__BASE_DIR__|$BASE_DIR|g"     deploy/nginx/avtohisob-port.conf.template
  exit 0
fi
if [[ "$MODE" == "domain" || "$MODE" == "domain-http" ]]; then
  # domain-http — sertifikat olishdan oldin (faqat 80: ACME + yo'naltirish); domain — to'liq HTTPS.
  DOMAIN="${2:-}"; API_PORT="${3:-4100}"
  [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ && "$API_PORT" =~ ^[0-9]+$ ]] \
    || { echo "Ishlatilishi: render-nginx.sh domain|domain-http DOMEN [API_PORT]" >&2; exit 1; }
  TEMPLATE=deploy/nginx/avtohisob-domain.conf.template
  [[ "$MODE" == "domain-http" ]] && TEMPLATE=deploy/nginx/avtohisob-domain-http.conf.template
  sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__API_PORT__|$API_PORT|g" -e "s|__BASE_DIR__|$BASE_DIR|g" "$TEMPLATE"
  exit 0
fi
[[ "$IP" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "SERVER_IP noto'g'ri: '$IP'" >&2; exit 1; }
[[ "$HTTPS_PORT" =~ ^[0-9]+$ && "$API_PORT" =~ ^[0-9]+$ ]] || { echo "Port raqam bo'lishi kerak" >&2; exit 1; }
case "$MODE" in
  http)  TEMPLATE=deploy/nginx/avtohisob-http.conf.template ;;
  https) TEMPLATE=deploy/nginx/avtohisob.conf.template ;;
  *) echo "Ishlatilishi: render-nginx.sh port|http|https SERVER_IP [HTTPS_PORT] [API_PORT]" >&2; exit 1 ;;
esac
SUFFIX=""; [[ "$HTTPS_PORT" == "443" ]] || SUFFIX=":$HTTPS_PORT"
sed -e "s|__SERVER_IP__|$IP|g" -e "s|__HTTPS_PORT__|$HTTPS_PORT|g" -e "s|__PORT_SUFFIX__|$SUFFIX|g" \
    -e "s|__API_PORT__|$API_PORT|g" -e "s|__BASE_DIR__|$BASE_DIR|g" "$TEMPLATE"
