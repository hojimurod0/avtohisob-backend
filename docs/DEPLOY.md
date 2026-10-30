# AvtoDiler — serverni ishga tushirish (production)

Ubuntu 22.04/24.04 serveri uchun. Tavsiya: kamida 2 vCPU, 4 GB RAM, 80 GB SSD (2 GB RAM da ham ishlaydi — swap shart).
Misollarda domen `api.avtodiler.uz`, frontend `avtodiler.uz` — o'zingiznikiga almashtiring.

## 1. Tizim va swap
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx postgresql postgresql-client certbot python3-certbot-nginx ufw
# 2 GB swap — xotira tugab server o'chib qolmasin
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 2. Node.js 22, pnpm, pm2
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo npm i -g pnpm@9 pm2
pm2 install pm2-logrotate          # loglar diskni to'ldirmasin
pm2 set pm2-logrotate:max_size 20M && pm2 set pm2-logrotate:retain 14
```

## 3. PostgreSQL
```bash
sudo -u postgres psql -c "CREATE USER avtodiler WITH PASSWORD 'KUCHLI_PAROL';"
sudo -u postgres psql -c "CREATE DATABASE avto_diller_db OWNER avtodiler;"
```

## 4. Loyiha va `.env`
```bash
git clone <repo> /var/www/avto-diler-backend && cd /var/www/avto-diler-backend
git checkout production
cp .env.example .env && nano .env
```
`.env` da albatta:
- `NODE_ENV=production`, `PORT=4000`, `APP_URL=https://api.avtodiler.uz`
- `ALLOWED_ORIGINS=https://avtodiler.uz,https://www.avtodiler.uz`
- `DATABASE_URL=postgresql://avtodiler:KUCHLI_PAROL@localhost:5432/avto_diller_db?schema=public`
- `JWT_ACCESS_TOKEN_SECRET_KEY` va `JWT_REFRESH_TOKEN_SECRET_KEY` — har biri 32+ belgi, **har xil** (`openssl rand -hex 32`)
- `UPLOAD_DIR=/var/lib/avto-diler/passports` (loyiha papkasidan tashqarida — qayta klon qilinsa rasmlar yo'qolmaydi)
- `SWAGGER_PASSWORD` — 12+ belgi (aks holda Swagger o'chiq bo'ladi)
- `ENABLE_MAINTENANCE_ENDPOINTS=false`, `ALLOW_REGISTRATION=false`
- Firebase: `FIREBASE_SERVICE_ACCOUNT_PATH` yoki `FIREBASE_SERVICE_ACCOUNT_JSON`

```bash
sudo mkdir -p /var/lib/avto-diler/passports && sudo chown -R $USER /var/lib/avto-diler
# Eski serverdan ko'chirilsa yoki UPLOAD_DIR o'zgartirilsa — mavjud rasmlarni ko'chiring:
#   cp -a <eski_loyiha>/storage/passports/. /var/lib/avto-diler/passports/
pnpm install --frozen-lockfile && pnpm run prisma:generate && pnpm run prisma:deploy && pnpm run build
pm2 start ecosystem.config.cjs --env production && pm2 save && pm2 startup   # server qayta yonsa o'zi ishga tushadi
```
> ⚠️ Productionda `pnpm run prisma:seed` / `prisma:clean` **ishlatilmaydi** — ular bazani to'liq o'chiradi (himoya qo'yilgan).

## 5. Nginx + HTTPS
`/etc/nginx/sites-available/avto-diler-api`:
```nginx
server {
    server_name api.avtodiler.uz;
    client_max_body_size 10m;              # pasport rasmlari
    location / {
        proxy_pass http://127.0.0.1:4000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```
```bash
sudo ln -s /etc/nginx/sites-available/avto-diler-api /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.avtodiler.uz     # HTTPS sertifikati, avtomatik yangilanadi
```

## 6. Firewall — 4000-port tashqaridan yopiq bo'lsin
```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

## 7. Zaxira nusxa (har kuni 03:00)
```bash
crontab -e
# qo'shing:
0 3 * * * cd /var/www/avto-diler-backend && BACKUP_DIR=/var/backups/avto-diler pnpm run backup >> /var/log/avto-diler-backup.log 2>&1
```
Nusxalarni **boshqa joyga** ham ko'chirib turing (boshqa server, Google Drive, S3) — disk buzilsa ham ma'lumot qolsin.
Tiklash: `pg_restore --clean --no-owner -d "$DATABASE_URL" db_YYYY-MM-DD_HH-MM.dump` va `tar -xzf passports_*.tar.gz -C /var/lib/avto-diler`.

## 8. Frontend (Vercel) va mobil ilova
- `avto-diler-frontend/vercel.json` dagi `http://45.151.122.12:4000` ni `https://api.avtodiler.uz` ga almashtiring.
- Vercel → Settings → Git → **Production Branch = `production`**.
- Mobil ilova bazaviy manzili: `https://api.avtodiler.uz/api/v1`.

## 9. GitHub Actions (avtomatik deploy)
Faqat `production` branchga push qilinganda serverga chiqadi (oldin zaxira nusxa olinadi, keyin migratsiyalar).
Secrets: `SERVER_HOST`, `SERVER_USER`, `SERVER_SSH_KEY`, `SERVER_PORT`, `PROJECT_PATH=/var/www/avto-diler-backend`.

## Tekshiruv
```bash
curl https://api.avtodiler.uz/health        # {"status":"ok",...}
pm2 status && pm2 logs avto-diler-backend --lines 50
```
