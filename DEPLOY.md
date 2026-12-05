# AvtoHisob — serverga deploy qo'llanmasi (Eskiz VPS, faqat IP, `production` branch)

Bu repo ochiq (public): IP, parol va kalitlarni hech qachon faylga yozib commit qilmang.

Quyida:
- `SERVER_IP` — serveringiz IP manzili;
- `USER` — serverga kiradigan va PM2 ni yuritadigan Linux foydalanuvchisi;
- `HTTPS_PORT` — 443 bo'sh bo'lsa `443`, boshqa loyiha band qilgan bo'lsa `8443`;
- `API_PORT` — 4000 bo'sh bo'lsa `4000`, band bo'lsa `4100`.

## Sinov varianti: sertifikatsiz, alohida portda (umumiy server)

Serverda boshqa loyiha ishlab tursa va domen/sertifikat bo'lmasa. Boshqa loyihaning fayllari, PM2 si, bazasi va nginx sozlamasi o'zgartirilmaydi.

| Narsa | Qiymat |
|---|---|
| Linux foydalanuvchi (o'z PM2 si bilan) | `avtohisob` |
| Papka | `/var/www/avtohisob` |
| Backend porti (faqat 127.0.0.1) | `4100` |
| Ochiq HTTP port (veb, admin, API) | `8090` |
| Baza va baza foydalanuvchisi | `avto_hisob_db`, `avtohisob` |

Farqlari: `.env` — `bash scripts/deploy/make-env.sh http://SERVER_IP:8090 4100`; nginx — `bash scripts/deploy/render-nginx.sh port 8090 4100 > /etc/nginx/conf.d/avtohisob.conf && nginx -t && systemctl reload nginx` (certbot bo'limi o'tkazib yuboriladi); GitHub secret `SERVER_USER=avtohisob`.

> HTTP shifrlanmagan: parollar tarmoqda ochiq ketadi. Faqat taqdimot/sinov uchun, haqiqiy mijoz ma'lumoti kiritmang. Mobil ilova faqat HTTPS bilan ishlaydi, bu variantga ulanmaydi.

## 0. Qanday ishlaydi

```
https://SERVER_IP[:HTTPS_PORT]/          → veb ilova      (/var/www/avtohisob/web/current)
https://SERVER_IP[:HTTPS_PORT]/admin/    → admin panel    (/var/www/avtohisob/admin/current)
https://SERVER_IP[:HTTPS_PORT]/api/v1/   → backend        (nginx → 127.0.0.1:API_PORT, PM2)
```

| Repo | `production` ga push bo'lganda |
|---|---|
| `avtohisob-backend` | lint, test, build, bo'sh bazada migratsiya, e2e → serverda `scripts/deploy/deploy.sh` |
| `avtohisob-frontend` | typecheck, test, build → tayyor fayllar serverga |
| `avtohisob-admin` | typecheck, test, build → tayyor fayllar serverga |

Backend deploy tartibi: o'rnatish → build → **baza zaxirasi** → migratsiya → PM2 → `/health`. Xato bo'lsa
oldingi versiya qoladi yoki qaytariladi (baza migratsiyasi qaytarilmaydi — kerak bo'lsa zaxiradan tiklanadi).

## 1. Serverni tekshirish (hech narsani o'zgartirmaydi)

Kompyuteringizda, `AvtoHisob` papkasida:

```powershell
cmd /c "ssh USER@SERVER_IP bash -s < backend\scripts\deploy\server-check.sh"
```

Natijadan aniqlang:
- **80/443 port**ni kim tinglayapti → `HTTPS_PORT`;
- **4000 port** band-mi → `API_PORT`;
- `node` ≥ 22.12, `pnpm` 10, `pm2`, `nginx`, `psql`, `pg_dump`, `git`, `curl` bor-mi;
- boshqa loyihaning PM2 nomlari va nginx saytlari — ularga tegilmaydi.

Yetishmaganini o'rnatish:

```bash
sudo npm i -g pnpm@10 pm2          # nvm ishlatilsa sudo siz
sudo apt install -y nginx postgresql-client git curl
sudo snap install --classic certbot && sudo ln -sf /snap/bin/certbot /usr/local/bin/certbot
certbot --version                  # 5.4 yoki yangiroq SHART (IP sertifikat uchun)
```

Boshqa loyiha eski Node versiyasida ishlayotgan bo'lsa, umumiy Node'ni almashtirmang — avval ayting.

## 2. Papkalar, baza, kod

```bash
sudo mkdir -p /var/www/avtohisob/web /var/www/avtohisob/admin /var/lib/avtohisob/uploads /var/www/certbot
sudo chown -R USER:USER /var/www/avtohisob /var/lib/avtohisob
chmod 700 /var/lib/avtohisob/uploads
```

Alohida baza (parolda `@ : / ? #` belgilari bo'lmasin):

```bash
sudo -u postgres psql -c "CREATE USER avtohisob WITH PASSWORD 'KUCHLI_PAROL';"
sudo -u postgres psql -c "CREATE DATABASE avto_hisob_db OWNER avtohisob ENCODING 'UTF8' TEMPLATE template0;"
```

Kod (GitHub'da `production` branch yaratilgandan keyin):

```bash
git clone -b production https://github.com/hojimurod0/avtohisob-backend.git /var/www/avtohisob/backend
cd /var/www/avtohisob/backend
pnpm install --frozen-lockfile
```

## 3. `.env`

```bash
bash scripts/deploy/make-env.sh https://SERVER_IP 4000            # 443 port
# yoki:  bash scripts/deploy/make-env.sh https://SERVER_IP:8443 4100
npm run admin:hash          # admin parolini so'raydi (kamida 10 belgi), xesh chiqaradi
nano .env                   # DATABASE_URL paroli va ADMIN_PASSWORD_HASH='...' (BIR tirnoq ichida)
```

JWT kalitlari, Swagger paroli va `HEALTH_TOKEN` avtomatik yaratiladi. `.env` nusxasini xavfsiz joyda saqlang.

## 4. Birinchi deploy (qo'lda)

```bash
cd /var/www/avtohisob/backend
bash scripts/deploy/deploy.sh
pm2 startup                 # chiqargan sudo buyrug'ini bajaring (server qayta yonganda ishga tushsin); boshqa loyiha uchun qilingan bo'lsa shart emas
pm2 save
```

Oxirida `TAYYOR: ... ishlayapti` chiqishi kerak.

## 5. nginx va HTTPS (IP uchun sertifikat)

**5.1. Vaqtinchalik HTTP sozlama:**

```bash
cd /var/www/avtohisob/backend
bash scripts/deploy/render-nginx.sh http SERVER_IP | sudo tee /etc/nginx/sites-available/avtohisob
sudo ln -sf /etc/nginx/sites-available/avtohisob /etc/nginx/sites-enabled/avtohisob
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` xato bersa, reload qilmang. Boshqa loyiha 80 portda aynan shu IP'ni `server_name` qilib olgan bo'lsa,
yangi sayt o'rniga uning blokiga `location /.well-known/acme-challenge/ { root /var/www/certbot; }` qo'shiladi.

**5.2. Sertifikat** (avval `--staging` bilan sinab ko'ring, keyin usiz):

```bash
sudo certbot certonly --staging --preferred-profile shortlived --webroot -w /var/www/certbot --ip-address SERVER_IP
sudo certbot delete --cert-name SERVER_IP
sudo certbot certonly --preferred-profile shortlived --webroot -w /var/www/certbot --ip-address SERVER_IP --deploy-hook "systemctl reload nginx"
```

**5.3. To'liq sozlama:**

```bash
bash scripts/deploy/render-nginx.sh https SERVER_IP HTTPS_PORT API_PORT | sudo tee /etc/nginx/sites-available/avtohisob
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
systemctl list-timers | grep -i certbot
```

> IP sertifikati atigi **6 kun** amal qiladi. Avtomatik yangilanish (timer) ishlamasa, sayt va mobil ilova
> bir haftada to'xtaydi. Oxirgi ikki buyruqni albatta tekshiring. Domen olsangiz bu xavf yo'qoladi.

**Firewall:** 80 va `HTTPS_PORT` ochiq, `API_PORT` va 5432 yopiq bo'lsin: `sudo ufw allow 80,8443/tcp`.
`ufw` hali yoqilmagan va boshqa loyiha bo'lsa, ko'r-ko'rona `ufw enable` qilmang (SSH va boshqa portlar uzilishi mumkin).

## 6. GitHub Actions (CI/CD)

**6.1. Deploy uchun alohida SSH kalit** (kompyuteringizda):

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\avtohisob_ci -N '""' -C avtohisob-ci
```

```powershell
ssh USER@SERVER_IP "mkdir -p ~/.ssh && echo '$(Get-Content $HOME\.ssh\avtohisob_ci.pub)' >> ~/.ssh/authorized_keys && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
```

```powershell
ssh -i $HOME\.ssh\avtohisob_ci USER@SERVER_IP "echo kalit ishlaydi"
```

**6.2. Secretlar** — uchala repoda: Settings → Secrets and variables → Actions → New repository secret.

| Secret | Qiymat | Qaysi repo |
|---|---|---|
| `SERVER_HOST` | `SERVER_IP` | uchalasi |
| `SERVER_USER` | `USER` | uchalasi |
| `SERVER_SSH_KEY` | `avtohisob_ci` (`.pub` EMAS) faylining to'liq matni | uchalasi |
| `SERVER_PORT` | SSH porti (22 bo'lsa shart emas) | uchalasi |
| `SERVER_KNOWN_HOSTS` | `ssh-keyscan -p 22 SERVER_IP` natijasi (tavsiya) | uchalasi |
| `PROJECT_PATH` | `/var/www/avtohisob/backend` (standart shu) | backend |
| `WEB_PATH` | `/var/www/avtohisob/web` (standart shu) | frontend |
| `ADMIN_PATH` | `/var/www/avtohisob/admin` (standart shu) | admin |

**Eski secretlarni tekshiring:** `PROJECT_PATH` eski papkani ko'rsatsa yangilang. `SERVER_PASSWORD`,
`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` — o'chiring (ishlatilmaydi). Vercel dashboard'da repo ulangan bo'lsa, uzing.

**6.3.** Har repoda: Actions → oxirgi `production` ishga tushishi → **Re-run all jobs** (yoki Run workflow → branch `production`).

GitHub serveri SSH'ga ulana olmasa (`Connection timed out`): Eskiz panelida/firewall'da chet eldan SSH ochiqligini
tekshiring. Ochib bo'lmasa — serverga GitHub "self-hosted runner" o'rnatiladi yoki §4 dagi qo'lda deploy ishlatiladi.

## 7. Ishga tushgach tekshiruv

- [ ] `https://SERVER_IP[:port]/health` → `{"status":"ok"}`, brauzerda qulf belgisi bor.
- [ ] `/admin/` → admin kirish → yangi salon ochish.
- [ ] `/` → salon telefoni + PIN bilan kirish → mashina qo'shish → rasm yuklash → nasiyaga sotish → to'lov.
- [ ] Qarz havolasi (`/q/...`) boshqa telefonda login'siz ochiladi.
- [ ] 5 marta xato PIN → blok xabari. `pm2 logs avtohisob-backend` da IP sizning haqiqiy IP'ingiz (127.0.0.1 emas).
- [ ] `ss -tln | grep API_PORT` → faqat `127.0.0.1`.
- [ ] `sudo reboot` mumkin bo'lsa: qayta yongach `pm2 ls` da `avtohisob-backend` online.

## 8. Zaxira (vaqtinchalik sinovda shart emas)

Hozircha server sinov uchun: `make-env.sh` yaratgan `.env` da `DEPLOY_SKIP_BACKUP=1` turadi, zaxira olinmaydi va
bu bo'limni o'tkazib yuborasiz. **Haqiqiy mijoz ma'lumoti kirishidan oldin** o'sha qatorni o'chiring va quyidagini bajaring.

Har deploy oldidan lokal dump olinadi (`~/avtohisob-backups`, oxirgi 10 ta). Bu kifoya emas — server buzilsa u ham
yo'qoladi. Kunlik shifrlangan zaxira (baza + rasmlar → Telegram):

```bash
sudo apt install -y gpg
sudo mkdir -p /etc/avtohisob && sudo cp scripts/backup/backup.env.example /etc/avtohisob/backup.env
sudo chmod 600 /etc/avtohisob/backup.env && sudo nano /etc/avtohisob/backup.env   # DATABASE_URL (?schema=... SIZ), bot token, chat id, GPG kalit, UPLOAD_DIR
sudo DRY_RUN=1 bash scripts/backup/db-backup.sh
sudo crontab -e   # 0 0 * * * BACKUP_ENV_FILE=/etc/avtohisob/backup.env bash /var/www/avtohisob/backend/scripts/backup/db-backup.sh >> /var/log/avtohisob-backup.log 2>&1
```

Bitta haqiqiy zaxirani bo'sh bazaga tiklab ko'ring:
`RESTORE_UPLOADS_TO=/tmp/uploads-test bash scripts/backup/restore.sh backup_....tar.gpg "<bo'sh baza URL>"`.
Bitta salonni tiklash: `scripts/backup/restore-dealer.mjs` (ishlatilishi fayl boshida).

## 9. Keyingi yangilanishlar

Ish odatdagi branchda commit qilinadi; tayyor bo'lgach o'sha repo papkasida `production` ga yuboriladi:

```powershell
git push origin HEAD:production
```

Push rad etilsa (`production` da sizda yo'q commit bor — masalan revert): avval `git pull origin production`.

Backend va veb birga o'zgarsa — **avval backend**, yashil bo'lgach veb/admin.

**Orqaga qaytarish**
- Backend: `production` da `git revert <commit>` → push.
- Veb/admin (serverda, darhol): `cd /var/www/avtohisob/web && ls -1t releases && ln -sfn releases/<oldingi> current.tmp && mv -Tf current.tmp current`

## 10. Muammolar

| Belgi | Sabab / yechim |
|---|---|
| Deploy: `'pnpm' topilmadi` | Node/pnpm shu `USER` uchun o'rnatilmagan; `ssh USER@SERVER_IP "bash -lc 'which node pnpm pm2'"` |
| Deploy: `port band` | `.env` da `PORT` ni almashtiring va nginx'ni §5.3 bilan qayta yarating |
| `JWT_... production uchun yaroqsiz` | `.env` kalitlari yo'q yoki qisqa |
| `/health` 503 | `curl http://127.0.0.1:API_PORT/health` — qaysi qism `down`: baza yoki disk (1 GB dan kam bo'sh joy) |
| 502 Bad Gateway | `pm2 ls`, `pm2 logs avtohisob-backend`; `API_PORT` nginx va `.env` da bir xilmi |
| Veb 404 / 500 | `current` havolasi yo'q — frontend workflow hali o'tmagan |
| Sertifikat xatosi yoki boshqa sayt sertifikati | boshqa loyiha shu portda — `HTTPS_PORT=8443` ishlating; muddatini `sudo certbot certificates` bilan tekshiring |
| `/api/v1/admin` 404 | `ADMIN_*` noto'g'ri; `pm2 logs` da sababi yoziladi; `.env` o'zgargach `pm2 restart avtohisob-backend --update-env` |
| Migratsiya yarmida xato | `pnpm exec prisma migrate status`; `_prisma_migrations` dan qatorni o'chirmang — avval sababni tuzating, so'ng `prisma migrate resolve` |

## 11. Admin panel va salonlar (CLI)

Har salonga bitta egasi akkaunti (telefon + 4 xonali PIN); xodimlarni egasi ilovada qo'shadi. Ochiq ro'yxatdan
o'tish yopiq (`ALLOW_REGISTRATION=false`). Admin tokeni 12 soat; 5 xato kirish → 15 daqiqa blok. Statik IP'ingiz
bo'lsa `.env` ga `ADMIN_ALLOWED_IPS=1.2.3.4` yozing.

```bash
npm run dealers -- create --phone +998901234567 --name "Salon nomi" [--pin 1234] [--paid-until 2027-01-31]
npm run dealers -- list
npm run dealers -- block|unblock <telefon|id>
npm run dealers -- paid-until <telefon|id> 2027-01-31|+30d|+3m|none
npm run dealers -- reset-pin <telefon|id> [--pin 1234]
```

PM2 `instances: 1` qoladi: login bloklari jarayon xotirasida.

## 12. Mobil ilova

Mobil repoda `env/prod.json`: `API_BASE_URL` = `https://SERVER_IP[:port]/api/v1`, `WEB_URL` = `https://SERVER_IP[:port]/`,
so'ng APK qayta yig'iladi. IP o'zgarsa barcha foydalanuvchiga yangi APK kerak bo'ladi — shuning uchun mijozlarga
tarqatishdan oldin domen olish tavsiya etiladi.

## 13. Domen olganda

Domen DNS'ini serverga yo'naltiring → nginx'da `server_name` va sertifikatni domenga almashtiring
(`certbot --nginx -d domen`, 90 kunlik) → `.env` da `APP_URL`, `ALLOWED_ORIGINS` → mobil `env/prod.json` → APK.
