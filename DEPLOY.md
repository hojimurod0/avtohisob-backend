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

ALLOW_REGISTRATION=false               # ochiq ro'yxatdan o'tish YOPIQ qoladi (salonlarni admin ochadi, §4)
ENABLE_MAINTENANCE_ENDPOINTS=false
SWAGGER_USER=<login>
SWAGGER_PASSWORD=<kamida 12 belgi>      # bo'lmasa productionda /api/docs yopiq
THROTTLE_TTL=60000
THROTTLE_LIMIT=100
UPLOAD_DIR=/var/lib/avtohisob/uploads

# Admin panel (§4). Uchalasi to'g'ri bo'lsa yoqiq, aks holda /api/v1/admin/... — 404.
ADMIN_LOGIN=<login>
ADMIN_PASSWORD_HASH='<npm run admin:hash natijasi>'   # $ belgilari bor — BIR TIRNOQ ichida
ADMIN_JWT_SECRET=<kamida 32 belgi, JWT_* kalitlaridan boshqa>
# ADMIN_ALLOWED_IPS=1.2.3.4,5.6.7.8     # ixtiyoriy: admin API faqat shu IP'lardan (boshqalarga 404)

# Proksi va barqarorlik
HOST=127.0.0.1           # Node faqat shu interfeysda tinglaydi (production'da standart ham shu); 0.0.0.0 qo'ymang — 4000 port
                         # tashqaridan ochilsa X-Forwarded-For soxtalashtirib IP bloklari/ADMIN_ALLOWED_IPS chetlab o'tiladi
TRUST_PROXY=1            # mijoz bilan Node orasidagi proksilar soni (§5)
DB_POOL_MAX=10           # Postgres ulanishlari (yoki DATABASE_URL da connection_limit)
DB_STATEMENT_TIMEOUT_MS=30000
LOG_FORMAT=json          # production'da standart json (bir qator — bitta yozuv); text — o'qish uchun
HEALTH_TOKEN=<kamida 16 belgi>   # tashqi monitoring: X-Health-Token sarlavhasi bilan /health batafsil
# HEALTH_DISK_MIN_FREE_MB=1024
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
PM2 `instances: 1` qoladi: login cheklovlari (PIN xato urinishlari, admin kirishi) jarayon xotirasida —
bir nechta nusxa bo'lsa har biri o'z hisobini yuritib, cheklov zaiflashadi.
Tekshirish: `curl http://127.0.0.1:4000/health` → `status: ok`; `ss -tlnp | grep 4000` → faqat `127.0.0.1:4000`.
Firewall: `ufw default deny incoming && ufw allow 22,80,443/tcp && ufw enable` (4000 tashqaridan yopiq bo'lsin).

## 4. Avtosalonlar (dilerlar): admin panel va CLI
Har bir avtosalonga bitta akkaunt — egasi telefon + 4 xonali PIN bilan kiradi. Ochiq ro'yxatdan o'tish
(`ALLOW_REGISTRATION`) productionda **yoqilmaydi**: salonni server egasi ochadi.

**Admin hisobini sozlash** (bir marta):
```bash
npm run admin:hash            # parolni so'raydi (kamida 10 belgi), bcrypt xeshini chiqaradi
# .env ga: ADMIN_LOGIN=..., ADMIN_PASSWORD_HASH='...', ADMIN_JWT_SECRET=... (tasodifiy, ≥32)
pm2 restart avtohisob-backend --update-env
```
Logda `Admin API yoqilgan` yozuvi chiqadi (o'chiq bo'lsa — sababi). Panel: alohida `avtohisob-admin` loyihasi
(masalan `https://ADMIN_DOMAIN/admin`; uning domenini `ALLOWED_ORIGINS` ga qo'shing). Xavfsizlik: admin tokeni 12 soat, refresh yo'q; IP bo'yicha 5 xato kirish
→ 15 daqiqa blok; diler tokeni admin yo'llarida ishlamaydi (va aksincha); har bir amal `audit_log` ga
`ADMIN_*` bilan yoziladi (kim, IP, nima o'zgardi). Iloji bo'lsa `ADMIN_ALLOWED_IPS` bilan cheklang.

Admin API (`/api/v1/admin`): `POST auth/login`, `GET dealerships?search=&status=active|blocked|expired&page=&limit=`,
`POST dealerships` (salon + egasi akkaunti), `PATCH dealerships/:id` (nomi, egasi, `status` active/blocked,
`paid_until` YYYY-MM-DD yoki null), `POST dealerships/:id/reset-password`, `GET stats`.

**CLI** (serverda, panelsiz ham ishlaydi; amallar `audit_log` ga `ADMIN_CLI_*`):
```bash
npm run dealers -- create --phone +998901234567 --name "Salon nomi" [--pin 1234] [--paid-until 2027-01-31]
npm run dealers -- list
npm run dealers -- block|unblock <telefon|id>
npm run dealers -- paid-until <telefon|id> 2027-01-31|+30d|+3m|none
npm run dealers -- reset-pin <telefon|id> [--pin 1234]
```
Bloklangan yoki obuna muddati (`paid_until`, Toshkent bo'yicha kun oxirigacha) o'tgan salon kira olmaydi:
login, refresh va har bir so'rovda 403 `DEALERSHIP_BLOCKED` / `SUBSCRIPTION_EXPIRED`. Ma'lumotlari o'chmaydi —
blokdan chiqarilgach yoki muddat uzaytirilgach hammasi joyida.

**Salonni butunlay o'chirish** (qaytarib bo'lmaydi; panelda ataylab yo'q): avval zaxira oling, so'ng
```sql
DELETE FROM dealerships WHERE id = '<uuid>';   -- mashina, sotuv, to'lov va h.k. CASCADE bilan o'chadi
```
va `UPLOAD_DIR/<uuid>/` papkasini o'chiring. Odatda o'chirish o'rniga **bloklash** kifoya.

## 4a. v2: xodimlar va mijozga qarz havolasi

- Migratsiya `20261202100000_staff_and_public_links` (`npx prisma migrate deploy`): `staff` jadvali,
  `refresh_tokens.staff_id`, `sales/payments.created_by_*`, `sales.public_token`, hamda telefonni
  `dealerships` va `staff` orasida yagona qiluvchi trigger. Yangi `.env` o'zgaruvchisi yo'q.
- Xodimlarni salon EGASI ilovada qo'shadi (`/api/v1/staff`); admin panelda faqat `staff_count` ko'rinadi.
  Salon bloklansa / obunasi tugasa — xodimlar ham kira olmaydi.
- Ochiq qarz sahifasi: `GET /api/v1/public/sales/:token` (login'siz, IP bo'yicha 20 so'rov/daqiqa —
  `TRUST_PROXY` to'g'ri bo'lishi shart, aks holda barcha mijozlar bitta IP hisoblanadi). Veb manzili
  `<WEB_URL>/q/<token>`. API qisqa tavsifi: `docs/API-v2-xodimlar-havola.md`.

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
        proxy_set_header X-Request-Id $request_id;   # backend logidagi so'rov ID'si bilan bir xil
    }
    # Batafsil /health faqat ichkaridan (yoki X-Health-Token bilan); tashqaridan faqat {status}.
    location = /health {
        proxy_pass http://127.0.0.1:4000;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```
So'ng `certbot --nginx -d BACKEND_DOMAIN` (HTTPS).

**TRUST_PROXY** — mijoz va Node orasidagi proksilar soni. Login cheklovlari va throttling mijozning haqiqiy
IP'si bo'yicha ishlaydi; son noto'g'ri bo'lsa barcha foydalanuvchilar bitta IP (proksi) bo'lib ko'rinadi
yoki mijoz o'z IP'sini soxtalashtira oladi.
1. Brauzer/mobil → nginx → Node: `TRUST_PROXY=1` (standart).
2. Brauzer → Vercel (frontend `/api` ni backendga proksilaydi) → nginx → Node: `TRUST_PROXY=2`.
   Mobil ilova to'g'ridan-to'g'ri backend domeniga borsa ham 2 xavfsiz emas — bunday aralash holatda
   frontendni backend domeniga to'g'ridan-to'g'ri so'rov yuboradigan qilib sozlash (`VITE_API_URL`) yaxshiroq, shunda 1 qoladi.
3. Cloudflare kabi CDN orqasida: CDN IP diapazonlarini ro'yxat qilib bering (`TRUST_PROXY=loopback,173.245.48.0/20,...`).

## 5a. Zaxira (baza + rasmlar)
`scripts/backup/db-backup.sh` (cron, har kuni): baza dump'i va `UPLOAD_DIR` rasmlari (`uploads.tar` + diler
bo'yicha hajm `uploads-manifest.txt`) bitta GPG-shifrlangan faylda Telegram'ga. Sozlamalar:
`scripts/backup/backup.env.example` → `/etc/avtohisob/backup.env` (600). `UPLOAD_DIR` ni albatta yozing.
Excel hisobot (mijozga) faqat bitta salonniki: `REPORT_DEALERSHIP_ID` berilmasa bu bosqich o'tkazib yuboriladi.

Tiklash: `RESTORE_UPLOADS_TO=/var/lib/avtohisob/uploads bash scripts/backup/restore.sh backup_....tar.gpg "<bo'sh baza URL>"`.
Bitta salonni tiklash: zaxirani vaqtinchalik bazaga tiklang, so'ng
`node scripts/backup/restore-dealer.mjs` (ishlatilishi fayl boshida) — faqat shu salon qatorlari asosiy bazaga
ko'chiriladi; rasmlari uchun `uploads.tar` dan `./<uuid>/` papkasini oling.

## 6. Frontend va mobil
- Frontend: `../frontend/vercel.json` dagi `BACKEND_DOMAIN_NI_YOZING` o'rniga backend domenini yozing (yoki `deploy/nginx.conf` da `proxy_pass` ni sozlang).
- Mobil: `env/prod.json` dagi `API_BASE_URL` (`https://...`) va `WEB_URL` ni yangi domenlarga o'zgartiring.
  Hozir fayl BO'SH — shunday yig'ilgan ilova demo bo'lib qoladi. Android release yig'ish endi manzil bo'sh bo'lsa
  yoki `android/key.properties` yo'q bo'lsa xato bilan to'xtaydi (audit A4, A5). `release/` dagi eski
  `AvtoHisob-1.0.0.apk` — DEMO yig'ma: mijozga bermang, haqiqiy manzil bilan qayta yig'ing.
- Imzo kaliti (`.jks` + `key.properties`): server zaxirasidan tashqari, alohida xavfsiz joyda saqlang — yo'qolsa
  Play/APK yangilanishi o'rnatilmaydi.
- Tartib: avval backend, keyin veb. Veb Foyda/Saqlash sahifalari `GET /api/v1/expenses?car_ids=` (audit A6) dan
  foydalanadi; eski backendda avtomatik har mashina alohida so'rovga qaytadi.

## 6a. Ishga tushirishdan keyin tekshiring
- `curl -fsS https://<backend>/health` → 200 (`HEALTH_TOKEN` berilgan bo'lsa — u bilan); Node to'g'ridan-to'g'ri ochiq emas (faqat nginx orqali).
- Login cheklovi: 5 ta noto'g'ri PIN → 429 (`TOO_MANY_ATTEMPTS`), to'g'ri IP ko'rinayotganini logdan tekshiring
  (hamma so'rov bitta IP bo'lsa — `TRUST_PROXY` noto'g'ri, §5).
- Zaxira: `DRY_RUN=1 scripts/backup/db-backup.sh` (bu kompyuterda Windows'da to'liq sinalmagan — pg_dump/gpg yo'q),
  keyin bitta haqiqiy zaxirani `restore.sh` bilan boshqa bazaga tiklab ko'ring.
- `REPORT_DEALERSHIP_ID` faqat Excel hisobot oladigan salonning UUID si.

## 7. Yangilash
Har yangilashda migratsiyadan OLDIN zaxira oling (zaxira xato bersa — to'xtang, migratsiya qilmang):
```bash
git pull && pnpm install --frozen-lockfile && pnpm run prisma:generate
BACKUP_ENV_FILE=/etc/avtohisob/backup.env bash scripts/backup/db-backup.sh   # 1) zaxira
pnpm run prisma:deploy && pnpm run build:tsc && pm2 restart avtohisob-backend   # 2) migratsiya, build
curl -fsS http://127.0.0.1:4000/health                                         # 3) tekshiruv
```
Health xato bersa: `pm2 logs avtohisob-backend`; buzuvchi migratsiyadan keyin orqaga qaytish — zaxiradan `restore.sh` (§5a).
GitHub Actions deploy (`.github/workflows/deploy.yml`) ham serverda `/etc/avtohisob/backup.env` bo'lsa migratsiyadan oldin
zaxira oladi va reload'dan keyin `/health` ni tekshiradi.
