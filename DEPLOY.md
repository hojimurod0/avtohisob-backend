# AvtoHisob backend — serverga qo'yish

Domen va server manzillari hali belgilanmagan. Quyida `BACKEND_DOMAIN` va `FRONTEND_DOMAIN` — o'zingiz tanlagan domenlar.

## 1. Server talablari
- Ubuntu 22.04+, Node.js 22 (so'nggi 22.x), pnpm 10, PostgreSQL 15+, nginx, PM2 (`npm i -g pm2`).
- Alohida baza va foydalanuvchi:
  ```sql
  CREATE USER avtohisob WITH PASSWORD '<kuchli-parol>';
  CREATE DATABASE avto_hisob_db OWNER avtohisob ENCODING 'UTF8';
  ```
  Baza kodirovkasi **UTF8** bo'lishi shart (migratsiyalarda maxsus belgilar bor).

## 2. `.env` (serverda, gitga qo'ymang)
```
PORT=4000
NODE_ENV=production
APP_URL=https://BACKEND_DOMAIN
ALLOWED_ORIGINS=https://FRONTEND_DOMAIN
DATABASE_URL=postgresql://avtohisob:<parol>@localhost:5432/avto_hisob_db?schema=public

JWT_ACCESS_TOKEN_SECRET_KEY=<uzun tasodifiy qator>
JWT_ACCESS_TOKEN_EXPIRES_IN=1d
JWT_REFRESH_TOKEN_SECRET_KEY=<boshqa uzun tasodifiy qator>
JWT_REFRESH_TOKEN_EXPIRES_IN=30d
JWT_REFRESH_TOKEN_DAYS=30

ALLOW_REGISTRATION=false
ENABLE_MAINTENANCE_ENDPOINTS=false
SWAGGER_USER=<login>
SWAGGER_PASSWORD=<kamida 12 belgi>      # bo'lmasa productionda /api/docs yopiq
THROTTLE_TTL=60000
THROTTLE_LIMIT=100
UPLOAD_DIR=/var/lib/avtohisob/uploads
```
Tasodifiy kalit: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
Firebase (push) kerak bo'lmasa, `FIREBASE_*` o'zgaruvchilarini yozmang.

## 3. O'rnatish va ishga tushirish
```bash
git clone <repo> /var/www/avtohisob-backend && cd /var/www/avtohisob-backend
pnpm install --frozen-lockfile
pnpm run prisma:generate
pnpm run prisma:deploy        # barcha migratsiyalar, jumladan car_expenses va overheads
pnpm run build:tsc            # yoki pnpm run build (Node'ni yangilagan bo'lsangiz)
pm2 start ecosystem.config.cjs --env production && pm2 save
```
Tekshirish: `curl http://localhost:4000/health` → `status: ok`.

## 4. Birinchi diler akkaunti
Productionda ro'yxatdan o'tish yopiq. Birinchi akkaunt uchun vaqtincha `.env` da `ALLOW_REGISTRATION=true` qiling, `pm2 restart avtohisob-backend --update-env`, `POST /api/v1/auth/register` ga so'rov yuboring (`name`, `phone` +998..., `password` 4 xonali, `dealership_name`), so'ng `ALLOW_REGISTRATION=false` qilib qayta ishga tushiring.

## 5. nginx (HTTPS)
```nginx
server {
    listen 80;
    server_name BACKEND_DOMAIN;
    client_max_body_size 10m;
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
So'ng `certbot --nginx -d BACKEND_DOMAIN` (HTTPS).

## 6. Frontend va mobil
- Frontend: `../frontend/vercel.json` dagi `BACKEND_DOMAIN_NI_YOZING` o'rniga backend domenini yozing (yoki `deploy/nginx.conf` da `proxy_pass` ni sozlang).
- Mobil: `env/prod.json` dagi `API_BASE_URL` va `WEB_URL` ni yangi domenlarga o'zgartiring.

## 7. Yangilash
```bash
git pull && pnpm install --frozen-lockfile && pnpm run prisma:generate && pnpm run prisma:deploy && pnpm run build:tsc && pm2 restart avtohisob-backend
```
Muhim migratsiyadan oldin zaxira oling (`scripts/backup/db-backup.sh`).
