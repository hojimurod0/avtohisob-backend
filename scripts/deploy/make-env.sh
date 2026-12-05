#!/usr/bin/env bash
#
# Production .env faylini tayyorlaydi: JWT kalitlari va parollar serverning o'zida tasodifiy yaratiladi.
# Mavjud .env ustiga YOZILMAYDI.
#
#   bash scripts/deploy/make-env.sh http://SERVER_IP:8090 4100   # sertifikatsiz sinov (shifrlanmagan)
#   bash scripts/deploy/make-env.sh https://SERVER_IP            # 443 port
#   bash scripts/deploy/make-env.sh https://SERVER_IP:8443 4100  # boshqa HTTPS port, backend porti 4100
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

APP_URL="${1:-}"
PORT="${2:-4000}"
[[ "$APP_URL" == http://* || "$APP_URL" == https://* ]] || { echo "Ishlatilishi: bash scripts/deploy/make-env.sh http(s)://SERVER_IP[:port] [backend_port]" >&2; exit 1; }
[[ "$APP_URL" == https://* ]] || echo "OGOHLANTIRISH: HTTP shifrlanmagan — faqat sinov/taqdimot uchun." >&2
[[ ! -e .env ]] || { echo ".env allaqachon bor — tegilmadi." >&2; exit 1; }

rand() { node -e 'console.log(require("crypto").randomBytes(Number(process.argv[1])).toString("hex"))' "$1"; }

umask 077
cat > .env <<ENV
NODE_ENV=production
PORT=$PORT
HOST=127.0.0.1
APP_URL=$APP_URL
ALLOWED_ORIGINS=$APP_URL
TRUST_PROXY=1

# Baza parolini yozing (UZGARTIRING so'zi o'rniga). Parolda @ : / ? # belgilari bo'lmasin.
DATABASE_URL=postgresql://avtohisob:UZGARTIRING@127.0.0.1:5432/avto_hisob_db?schema=public
DB_POOL_MAX=10

JWT_ACCESS_TOKEN_SECRET_KEY=$(rand 48)
JWT_ACCESS_TOKEN_EXPIRES_IN=1d
JWT_REFRESH_TOKEN_SECRET_KEY=$(rand 48)
JWT_REFRESH_TOKEN_EXPIRES_IN=30d
JWT_REFRESH_TOKEN_DAYS=30

ALLOW_REGISTRATION=false
ENABLE_MAINTENANCE_ENDPOINTS=false
THROTTLE_TTL=60000
THROTTLE_LIMIT=100

# Pasport va mashina rasmlari — kod papkasidan tashqarida.
UPLOAD_DIR=/var/lib/avtohisob/uploads

# Vaqtinchalik sinov: deploy oldidan baza zaxirasi olinmaydi. Haqiqiy mijoz ma'lumoti kirgach bu qatorni o'chiring.
DEPLOY_SKIP_BACKUP=1

SWAGGER_USER=swagger
SWAGGER_PASSWORD=$(rand 12)
HEALTH_TOKEN=$(rand 24)

# Admin panel: 'npm run admin:hash' natijasini BIR TIRNOQ ichida yozing.
ADMIN_LOGIN=admin
ADMIN_PASSWORD_HASH=''
ADMIN_JWT_SECRET=$(rand 48)
ENV
chmod 600 .env
echo ".env yaratildi. Endi: nano .env  (DATABASE_URL paroli va ADMIN_PASSWORD_HASH)"
