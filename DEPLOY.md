# AvtoHisob — deploy, zaxira va orqaga qaytarish (YAGONA MANBA)

Bu fayl serverga chiqarish, zaxira va rollback bo'yicha **yagona manba**. Boshqa hujjatlar (veb va admin
README, ildizdagi `docs/`) shu faylga havola qiladi; ziddiyat bo'lsa shu fayl to'g'ri.

Bu repo ochiq (public): IP, parol, kalit va tokenlarni hech qachon faylga yozib commit qilmang.
Quyida `SERVER_IP` — server manzili, `CI_KALIT` — GitHub Actions deploy kalitining maxfiy qismi.

## 0. Xarita: bitta deploy yo'li, bitta zaxira tizimi

| Narsa | Ishlatiladi | Manba |
|---|---|---|
| Deploy | `production` branch'ga push → GitHub Actions → cheklangan SSH kalit → serverdagi `avtohisob-ci-gate` | `.github/workflows/deploy.yml` (uchala repo), `scripts/deploy/ci-gate.sh` |
| Backend jarayoni | PM2, `avtohisob` foydalanuvchisi, bitta nusxa | `ecosystem.config.cjs`, `scripts/deploy/deploy.sh` |
| Veb va admin | statik fayllar, nginx; har versiya alohida papkada, `current` havolasi | `ci-gate.sh` (`web`, `admin`) |
| Kunlik zaxira | root cron 02:30, GPG bilan shifrlangan, Telegram'ga | `scripts/backup/db-backup.sh`, o'rnatish `scripts/ops/install-ops.sh` |
| Migratsiyadan oldin zaxira | har backend deploy'ida avtomatik | `deploy.sh` → `backup_db` |
| Nazorat | root cron har 5 daqiqada, holat o'zgarsa Telegram | `scripts/monitor/health-alert.sh` |

**Ishlatilmaydi (ESKIRGAN, qo'llamang):**
- systemd + qo'lda paket yo'li (`paket-yasash.ps1`, `yangilash.sh`, `o-rnatish.sh`, `avtohisob-backend.service`) va
  uning shifrsiz zaxirasi (`avtohisob-zaxira.sh`, `/etc/avtohisob/zaxira.env`). Ildizdagi `release/` git'da emas;
  fayllar lokal `release/ESKIRGAN-systemd-paket/` ga ko'chirilgan. Serverda ishga tushirilsa PM2 bilan bir portda
  ikkinchi jarayon ochadi.
- Vercel: veb workflow va `vercel.json` olib tashlangan. GitHub'da `VERCEL_*` secretlari qolgan bo'lsa o'chiring,
  Vercel dashboard'da repo ulangan bo'lsa uzing.
- Qo'lda yozilgan zaxira cron'i (`0 0 * * * ... /var/www/.../db-backup.sh`) — o'rniga `install-ops.sh` cron'i.

## 1. Server tuzilishi (hozirgi holat: umumiy server, HTTP)

Serverda boshqa loyiha ham ishlaydi — uning fayllari, PM2 si, bazasi va nginx sozlamasiga tegilmaydi.

| Narsa | Qiymat |
|---|---|
| Linux foydalanuvchi (o'z PM2 si bilan, sudo'siz) | `avtohisob` |
| Papkalar | `/var/www/avtohisob/{backend,web,admin}`, rasmlar `/var/lib/avtohisob/uploads` |
| Backend porti (faqat 127.0.0.1) | `4100` |
| Ochiq HTTP port (veb `/`, admin `/admin/`, API `/api/v1/`) | `8090` |
| Baza va rol | `avto_hisob_db`, `avtohisob` (zaxira uchun faqat o'qiydigan `avtohisob_backup`) |
| Root'ga tegishli ops skriptlari | `/opt/avtohisob-ops`, sozlama `/etc/avtohisob/backup.env` (600) |

> HTTP shifrlanmagan: parollar tarmoqda ochiq ketadi. Haqiqiy mijoz ma'lumotidan oldin domen + HTTPS (§9).
> Mobil ilova faqat HTTPS bilan ishlaydi.

## 2. Deploy (odatiy ish)

Ish odatdagi branchda commit qilinadi; tayyor bo'lgach o'sha repo papkasida:

```powershell
git push origin HEAD:production
```

Backend va veb birga o'zgarsa — **avval backend**, yashil bo'lgach veb/admin. Push rad etilsa
(`production` da sizda yo'q commit bor): avval `git pull origin production`.

| Repo | `production` ga push bo'lganda |
|---|---|
| backend | lint, `tsc`, unit test, build, `pnpm audit`, bo'sh bazada migratsiya, e2e → `ci-gate backend <sha>` → `deploy.sh` |
| frontend | typecheck, test, build, `npm audit` → `tar` → `ci-gate web <sha> <attempt>` |
| admin | typecheck, test, build, `npm audit` → `tar` → `ci-gate admin <sha> <attempt>` |

Backend `deploy.sh` tartibi: o'rnatish → build → `.env` tekshiruvi → **migratsiyadan oldin zaxira** → migratsiya →
PM2 → `/health`. Build yoki migratsiya xato bersa ishlab turgan versiyaga tegilmaydi; PM2'dan keyin `/health`
o'tmasa oldingi commit qayta yig'ilib ishga tushiriladi. Natija Telegram'ga keladi (`TELEGRAM_*` secretlari bo'lsa).

`ci-gate` faqat quyidagilarni bajaradi (CI kaliti bilan shell olib bo'lmaydi):

| Buyruq | Vazifasi |
|---|---|
| `backend <sha>` | `production` tarixidagi commit'ni deploy qiladi (boshqa branch commit'i rad etiladi) |
| `web <sha> <attempt>`, `admin <sha> <attempt>` | stdin'dagi `tar.gz` ni yangi relizga ochadi, `current` ni almashtiradi (oxirgi 5 ta saqlanadi) |
| `web-rollback`, `admin-rollback` | `current` ni oldingi relizga qaytaradi |
| `ping` | ulanish tekshiruvi |

## 3. Migratsiyadan oldin zaxira

- Har backend deploy'ida migratsiyadan **oldin** `deploy.sh` zaxira oladi. Serverda `/etc/avtohisob/backup.env`
  root'niki (600), deploy foydalanuvchisi uni o'qiy olmaydi — shuning uchun lokal dump olinadi:
  `~avtohisob/avtohisob-backups/pre-deploy_YYYYMMDD_HHMMSS.dump` (`pg_dump -Fc`, 600, oxirgi 10 tasi).
- Shart: backend `.env` da `DEPLOY_SKIP_BACKUP=0` (`install-ops.sh` o'zi qo'yadi). `=1` bo'lsa zaxira **olinmaydi** —
  deploy logida `OGOHLANTIRISH: zaxira o'chirilgan` chiqadi. `make-env.sh` yangi `.env` da `1` yozadi — `install-ops.sh`
  ni qayta ishga tushiring yoki qo'lda `0` qiling.
- Xavfli migratsiyadan (ustun/jadval o'chirish, ma'lumotni o'zgartirish) oldin push qilishdan **oldin** serverda
  to'liq shifrlangan zaxira ham oling:

  ```bash
  sudo BACKUP_ENV_FILE=/etc/avtohisob/backup.env /opt/avtohisob-ops/backup/db-backup.sh
  ```

## 4. Orqaga qaytarish (rollback)

**Veb / admin** — bir zumda, oldingi relizga:

```bash
ssh -i CI_KALIT avtohisob@SERVER_IP web-rollback        # yoki admin-rollback
# serverda root sifatida:
sudo -u avtohisob SSH_ORIGINAL_COMMAND=web-rollback /usr/local/bin/avtohisob-ci-gate
```

**Backend:**
- Deploy o'zi yiqilsa — avtomatik (§2).
- Ishlayotgan, lekin xato versiya: GitHub → Actions → oldingi muvaffaqiyatli `production` ishga tushishi →
  **Re-run jobs** (o'sha commit qayta deploy bo'ladi) yoki bevosita
  `ssh -i CI_KALIT avtohisob@SERVER_IP backend <oldingi 40 belgili sha>`. Keyingi push yana `production` uchini
  deploy qiladi — doimiy yechim: `production` da `git revert <commit>` → push.
- Baza migratsiyasi **qaytarilmaydi**. Yangi ustun qo'shish kabi migratsiyalarda eski kod odatda ishlayveradi;
  ma'lumot buzilgan bo'lsa — zaxiradan tiklash (§5.3).

## 5. Zaxira tizimi (bitta)

### 5.1. O'rnatish (bir marta, root)

```bash
cd /var/www/avtohisob/backend
sudo bash scripts/ops/install-ops.sh /yo'l/avtohisob-backup-public.asc   # faqat OCHIQ GPG kalit
sudo /opt/avtohisob-ops/set-telegram.sh < fayl                            # 1-qator bot token, 2-qator chat ID
sudo DRY_RUN=1 FORCE_RESTORE_TEST=1 BACKUP_ENV_FILE=/etc/avtohisob/backup.env /opt/avtohisob-ops/backup/db-backup.sh
```

`install-ops.sh` (qayta ishga tushirsa bo'ladi): skriptlarni root'ga tegishli `/opt/avtohisob-ops` ga ko'chiradi
(ilova foydalanuvchisi o'zgartira olmaydi), `ci-gate` ni o'rnatadi, faqat o'qiydigan `avtohisob_backup` rolini
yaratadi, `/etc/avtohisob/backup.env` ni to'ldiradi, cron va logrotate yozadi, `DEPLOY_SKIP_BACKUP=0` qiladi.
GPG maxfiy kaliti serverga **kelmaydi** — u faqat sizda (2 joyda saqlang).

Repoda skript o'zgarsa (`db-backup.sh`, `health-alert.sh`, `ci-gate.sh`) — `install-ops.sh` ni qayta ishga tushiring,
aks holda serverda eski nusxa ishlayveradi.

### 5.2. Nima, qachon

| Cron (`/etc/cron.d/avtohisob`) | Nima |
|---|---|
| har kuni 02:30 | `db-backup.sh`: `pg_dump -Fc` + rasmlar (`uploads.tar`) → GPG → Telegram (katta fayl bo'laklarga bo'linadi); `REPORT_PASSWORD` bo'lsa parolli Excel hisobot; serverda oxirgi `RETENTION_COUNT` tasi (`install-ops.sh`: 7) `/var/backups/avtohisob` da |
| yakshanba (`RESTORE_TEST_DAY=7`) | o'sha zaxira vaqtinchalik `avtohisob_restore_test` bazasiga tiklanib, jadval/qator soni solishtiriladi |
| har 5 daqiqa | `health-alert.sh`: API `/health`, disk, xotira, zaxira yoshi, sertifikat muddati → holat o'zgarsa Telegram |

Loglar: `/var/log/avtohisob-backup.log`, `/var/log/avtohisob-monitor.log`.

### 5.3. Tiklash

Avval **bo'sh** bazaga tiklang, tekshiring, keyin almashtiring — ishlab turgan bazaga bevosita qo'llamang:

```bash
# bo'laklar bo'lsa: cat hisobot_....tar.gpg.part000 hisobot_....tar.gpg.part001 > zaxira.tar.gpg
RESTORE_UPLOADS_TO=/tmp/uploads-test bash scripts/backup/restore.sh zaxira.tar.gpg "<bo'sh baza URL>"
```

Bitta salonni tiklash: `scripts/backup/restore-dealer.mjs` (ishlatilishi fayl boshida). Zaxirani brauzerda ko'rish:
`scripts/backup/viewer/`. Deploy oldidagi lokal dump (§3) — `pg_restore --clean --no-owner -d "<baza URL>" fayl.dump`
(oldin `pm2 stop avtohisob-backend`).

## 6. Birinchi o'rnatish (bir marta)

**6.1. Tekshiruv** (hech narsani o'zgartirmaydi), kompyuterda `AvtoHisob` papkasida:

```powershell
cmd /c "ssh USER@SERVER_IP bash -s < backend\scripts\deploy\server-check.sh"
```

Band portlar, `node` ≥ 22.12, `pnpm`, `pm2`, `nginx`, `psql`, `pg_dump`, `git`, `curl`, boshqa loyihaning PM2/nginx
nomlarini ko'ring. Boshqa loyiha eski Node'da bo'lsa umumiy Node'ni almashtirmang.

**6.2. Papkalar, baza, kod:**

```bash
sudo mkdir -p /var/www/avtohisob/web /var/www/avtohisob/admin /var/lib/avtohisob/uploads
sudo chown -R avtohisob:avtohisob /var/www/avtohisob /var/lib/avtohisob && sudo chmod 750 /var/lib/avtohisob/uploads
sudo -u postgres psql -c "CREATE USER avtohisob WITH PASSWORD 'KUCHLI_PAROL';"     # parolda @ : / ? # bo'lmasin
sudo -u postgres psql -c "CREATE DATABASE avto_hisob_db OWNER avtohisob ENCODING 'UTF8' TEMPLATE template0;"
sudo -iu avtohisob git clone -b production https://github.com/hojimurod0/avtohisob-backend.git /var/www/avtohisob/backend
```

**6.3. `.env`** (`avtohisob` foydalanuvchisi, backend papkasida):

```bash
bash scripts/deploy/make-env.sh http://SERVER_IP:8090 4100
npm run admin:hash          # admin parolini so'raydi, xesh chiqaradi
nano .env                   # DATABASE_URL paroli va ADMIN_PASSWORD_HASH='...' (BIR tirnoq ichida)
```

JWT kalitlari, Swagger paroli va `HEALTH_TOKEN` avtomatik yaratiladi. `.env` nusxasini xavfsiz joyda saqlang.

**6.4. Birinchi deploy (qo'lda) va PM2:**

```bash
bash scripts/deploy/deploy.sh
pm2 startup && pm2 save     # startup chiqargan sudo buyrug'ini bajaring
```

**6.5. nginx** (HTTP port varianti):

```bash
bash scripts/deploy/render-nginx.sh port 8090 4100 | sudo tee /etc/nginx/conf.d/avtohisob.conf
sudo nginx -t && sudo systemctl reload nginx      # -t xato bersa reload qilmang
```

**6.6. Zaxira va CI darvozasi:** §5.1 (`install-ops.sh`).

**6.7. CI kaliti** (kompyuteringizda yarating, faqat deploy uchun):

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\avtohisob_ci -N '""' -C avtohisob-github-ci
```

Serverda `/home/avtohisob/.ssh/authorized_keys` ga **cheklangan** holda yoziladi (shell bermaydi):

```
restrict,command="/usr/local/bin/avtohisob-ci-gate" ssh-ed25519 AAAA... avtohisob-github-ci
```

**6.8. GitHub secretlari** — uchala repoda Settings → Environments → `production` (faqat `production` branch'ga ruxsat):

| Secret | Qiymat |
|---|---|
| `SERVER_HOST` | `SERVER_IP` |
| `SERVER_USER` | `avtohisob` |
| `SERVER_PORT` | SSH porti (22 bo'lsa shart emas) |
| `SERVER_SSH_KEY` | `avtohisob_ci` (`.pub` EMAS) faylining to'liq matni |
| `SERVER_KNOWN_HOSTS` | serverning ishonchli barmoq izi (`ssh-keyscan` natijasini serverdagi `ssh-keygen -lf` bilan solishtirib) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | ixtiyoriy, deploy natijasi xabari |

`PROJECT_PATH`, `WEB_PATH`, `ADMIN_PATH`, `SERVER_PASSWORD`, `VERCEL_*` endi ishlatilmaydi — o'chiring.
Keyin har repoda Actions → `production` → **Re-run all jobs** (yoki Run workflow → `production`).

## 7. Ishga tushgach tekshiruv

- [ ] `http://SERVER_IP:8090/health` → `{"status":"ok"}`.
- [ ] `/admin/` → admin kirish → yangi salon ochish.
- [ ] `/` → salon telefoni + PIN → mashina qo'shish → rasm → nasiyaga sotish → to'lov.
- [ ] Qarz havolasi (`/q/...`) boshqa telefonda login'siz ochiladi.
- [ ] 5 marta xato PIN → blok xabari; `pm2 logs avtohisob-backend` da haqiqiy IP (127.0.0.1 emas).
- [ ] `ss -tln | grep 4100` → faqat `127.0.0.1`.
- [ ] `ls /var/backups/avtohisob` va Telegram'da kechagi zaxira; `grep DEPLOY_SKIP_BACKUP .env` → `0`.
- [ ] Qayta yonishdan keyin `pm2 ls` da `avtohisob-backend` online.

## 8. Muammolar

| Belgi | Sabab / yechim |
|---|---|
| CI: `production environment'ida secret yo'q` | §6.8 secretlari `production` environment'ida emas |
| CI: `RAD ETILDI: ...` | `ci-gate` buyruqni rad etdi; serverda `journalctl -t avtohisob-ci` |
| CI: `Connection timed out` | serverda/provayder firewall'ida GitHub'dan SSH yopiq |
| Deploy: `'pnpm' topilmadi` | Node shu foydalanuvchi uchun yo'q: `sudo -iu avtohisob bash -lc 'which node npx pm2'` |
| Deploy: `port band` | `.env` da `PORT` ni almashtiring va nginx'ni §6.5 bilan qayta yarating |
| Deploy: `zaxira o'chirilgan` | `.env` da `DEPLOY_SKIP_BACKUP=0` (§3) |
| `JWT_... production uchun yaroqsiz` | `.env` kalitlari yo'q yoki qisqa |
| `/health` 503 | `curl http://127.0.0.1:4100/health` — baza yoki disk (1 GB dan kam bo'sh joy) |
| 502 Bad Gateway | `pm2 ls`, `pm2 logs avtohisob-backend`; port nginx va `.env` da bir xilmi |
| Veb 404 / 500 | `current` havolasi yo'q — frontend workflow hali o'tmagan |
| `/api/v1/admin` 404 | `ADMIN_*` noto'g'ri; `.env` o'zgargach `pm2 restart avtohisob-backend --update-env` |
| Migratsiya yarmida xato | `pnpm exec prisma migrate status`; `_prisma_migrations` dan qatorni o'chirmang — sababni tuzating, so'ng `prisma migrate resolve` |
| Zaxira Telegram'ga kelmadi | `/var/log/avtohisob-backup.log`; `DRY_RUN=1` bilan qo'lda (§5.1) |

## 9. Domen va HTTPS olganda

`render-nginx.sh` ning `http`/`https` rejimlari hozircha faqat **IP** qabul qiladi (`deploy/nginx/*.template`).
IP uchun sertifikat (certbot ≥ 5.4, atigi ~6 kun amal qiladi — yangilanish timer'i ishlamasa sayt bir haftada to'xtaydi):

```bash
sudo mkdir -p /var/www/certbot
bash scripts/deploy/render-nginx.sh http SERVER_IP | sudo tee /etc/nginx/conf.d/avtohisob.conf && sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --preferred-profile shortlived --webroot -w /var/www/certbot --ip-address SERVER_IP --deploy-hook "systemctl reload nginx"
bash scripts/deploy/render-nginx.sh https SERVER_IP HTTPS_PORT 4100 | sudo tee /etc/nginx/conf.d/avtohisob.conf && sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

Domen bilan (90 kunlik sertifikat, tavsiya): DNS'ni serverga yo'naltiring, shablonlarda `server_name` ni domenga
moslang (alohida o'zgarish), `certbot certonly --webroot -w /var/www/certbot -d DOMEN`. So'ng `.env` da `APP_URL`, `ALLOWED_ORIGINS` (`pm2 restart avtohisob-backend --update-env`), `backup.env` ga
`CERT_DOMAIN` (`sudo CERT_DOMAIN=DOMEN bash scripts/ops/install-ops.sh <kalit.asc>`), mobil `env/prod.json` → APK. Workflow'lardagi `environment.url`
shu domenga mos ekanini tekshiring. Boshqa loyiha 443 ni band qilgan bo'lsa `HTTPS_PORT=8443`.

## 10. Admin panel va salonlar (CLI)

Har salonga bitta egasi akkaunti (telefon + 4 xonali PIN); xodimlarni egasi ilovada qo'shadi. Ochiq ro'yxatdan
o'tish yopiq (`ALLOW_REGISTRATION=false`). Admin tokeni 12 soat; 5 xato kirish → 15 daqiqa blok. Statik IP'ingiz
bo'lsa `.env` ga `ADMIN_ALLOWED_IPS=...` yozing.

```bash
npm run dealers -- create --phone +998901234567 --name "Salon nomi" [--pin 1234] [--paid-until 2027-01-31]
npm run dealers -- list
npm run dealers -- block|unblock <telefon|id>
npm run dealers -- paid-until <telefon|id> 2027-01-31|+30d|+3m|none
npm run dealers -- reset-pin <telefon|id> [--pin 1234]
```

PM2 `instances: 1` qoladi: login bloklari jarayon xotirasida.

## 11. Mobil ilova

Mobil repoda `env/prod.json`: `API_BASE_URL` = `https://DOMEN/api/v1`, `WEB_URL` = `https://DOMEN/`, so'ng APK
qayta yig'iladi (`release/MOBIL-RELIZ.md`). Ilova faqat HTTPS bilan ishlaydi.
