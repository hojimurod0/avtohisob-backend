# AvtoDiler — deploy yo'riqnomasi (2026-10-28)

Bu papkada:

| Fayl | Kimga | Nima |
|---|---|---|
| `avto-diler-backend.zip` | Backend dasturchi | NestJS + Prisma manba kodi (oxirgi versiya) |
| `avto-diler-frontend.zip` | Frontend dasturchi | React + Vite manba kodi (oxirgi versiya, Vercel uchun) |
| `AvtoDiler-1.5.2.apk` | Telefonga o'rnatish | Android ilova (release, imzolangan) |
| `DEPLOY-YORIQNOMA.md` | Hammaga | Shu hujjat |

**Arxivlarda sirlar yo'q:** `.env`, Firebase kaliti, `node_modules`, `dist`, mijozlarning pasport rasmlari va yuklangan fayllar kiritilmagan. Ularni serverdagi mavjud nusxadan ishlating.

---

## ⚠️ Eng muhimi — tartibni buzmang

1. **Backend** (yangi JWT kalitlari va migratsiya bilan)
2. **Frontend** (Vercel)
3. **Domen va HTTPS**, keyin mobil ilovani shu domen bilan qayta yig'ish

Frontend backenddan oldin chiqarilsa, "Avvalgi mashina qo'shish" ishlamaydi.

---

## 1. Backend (server)

### 1.1 Push qilishdan OLDIN — serverdagi `.env`
Backend `main` yoki `production` branchiga push qilinishi bilan GitHub Actions orqali **avtomatik** deploy bo'ladi. Yangi kod production'da eski JWT kalitlari bilan **ishga tushmaydi**: ular git tarixida ochiq qolgan, shuning uchun kod ularni ataylab rad etadi. Shuning uchun **avval** serverdagi `.env` ni yangilang:

```bash
# Har biri uchun alohida, yangi qiymat yarating:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

| O'zgaruvchi | Qiymat |
|---|---|
| `JWT_ACCESS_TOKEN_SECRET_KEY` | **yangi** tasodifiy qiymat (kamida 32 belgi) |
| `JWT_REFRESH_TOKEN_SECRET_KEY` | **yangi**, yuqoridagidan farqli qiymat |
| `NODE_ENV` | `production` |
| `ALLOWED_ORIGINS` | frontend domeni, masalan `https://avtodiller.uz,https://www.avtodiller.uz` (`*` emas) |
| `SWAGGER_PASSWORD` | kamida 12 belgi (bo'lmasa `/api/docs` o'chiq turadi) |
| `ALLOW_REGISTRATION` | `false` (yangi dilerlarni administrator qo'shadi) |
| `ENABLE_MAINTENANCE_ENDPOINTS` | `false` |

Kalitlar almashganda barcha foydalanuvchilar bir marta qayta kirishi kerak bo'ladi — bu normal holat.

### 1.2 Deploy
1. **Baza zaxira nusxasini oling:** `pg_dump … > backup-2026-10-28.sql`
2. Kodni yangilang (arxivdan yoki git orqali). Keyin:
   ```bash
   pnpm install --frozen-lockfile
   pnpm run prisma:generate
   pnpm run prisma:deploy     # 2 ta yangi migratsiya; ikkalasi ham IF NOT EXISTS — xavfsiz
   pnpm run build
   pm2 restart ecosystem.config.cjs --env production
   ```
3. **Node.js 22.14 yoki undan yangi** (yoki 24) bo'lishi kerak: Node 22.13 da `nest build` yiqiladi.
4. Tekshiring: `curl https://<domen>/health` → `"status":"ok"`.

### 1.3 Yangi migratsiyalar
- `20261028120000_v1_6_0_legacy_seller_schedule` — sotuvchi, avvalgi mashinalar, oylik jadval
- `20261028150000_dealership_password_changed_at` — parol almashganda eski sessiyalarni yopish

### 1.4 Nimalar o'zgardi (qisqacha)
Xavfsizlik: rate-limit, JWT kalitlari, xizmat endpointlari, ro'yxatdan o'tish, parol almashtirish, fayl yuklash, Swagger, CORS. Pul hisobi: qo'lda kiritilgan jadval hamma joyda hisobga olinadi, parallel va takroriy to'lovlardan himoya, summa va sanalar validatsiyasi. Batafsil — `docs/QA-HISOBOT-2026-10-28.md` va `docs/YAKUNIY-HISOBOT-2026-10-28.md` (mobil loyihada).

---

## 2. Frontend (Vercel)

1. Arxivni yangi yoki mavjud GitHub repoga joylang va Vercel'ga ulang (Framework: **Vite**, build: `npm run build`, output: `dist`).
2. `.env` arxivda bor va sir saqlamaydi. Unda `VITE_API_V2=1` va `VITE_API_PASSPORT=1` turibdi — ularni o'zgartirmang.
3. **`vercel.json` dagi backend manzilini almashtiring.** Hozir u yerda `http://45.151.122.12:4000` turibdi, uni HTTPS domenga o'zgartiring:
   ```json
   { "source": "/api/:path*", "destination": "https://api.<domen>/api/:path*" },
   { "source": "/uploads/:path*", "destination": "https://api.<domen>/uploads/:path*" },
   { "source": "/health", "destination": "https://api.<domen>/health" }
   ```
4. Vercel'da o'z domeningizni ulang. Shu domenni backenddagi `ALLOWED_ORIGINS` ga yozing.
5. Tekshiring: kirish → mashinalar → sotish → to'lov → avvalgi mashina qo'shish.

`.env.localtest` faqat lokal sinov uchun edi, arxivga kiritilmagan.

---

## 3. Mobil ilova (APK)

- `AvtoDiler-1.5.2.apk` hozirgi server manzili bilan yig'ilgan: `http://45.151.122.12:4000/api/v1` (`env/prod.json`).
- Yangi APK eski backend bilan ham, yangisi bilan ham ishlaydi.
- **Domen va HTTPS ulangandan keyin APK'ni qayta yig'ish kerak:**
  1. `env/prod.json` → `"API_BASE_URL": "https://api.<domen>/api/v1"`
  2. `android/app/src/main/res/xml/network_security_config.xml` dan cleartext (HTTP) ruxsatini olib tashlang
  3. Yig'ish:
     ```bash
     flutter build apk --release --dart-define-from-file=env/prod.json
     ```
- iPhone (App Store) uchun HTTPS majburiy: HTTP manzil bilan iOS ilova serverga ulanmaydi.

---

## 4. Chiqarishdan keyin tekshiruv ro'yxati
- [ ] `/health` → ok
- [ ] Webda kirish, mashina qo'shish, nasiya va naqd sotuv, to'lov qabul qilish
- [ ] Avvalgi mashina qo'shish (sotuvchi va oylik jadval bilan)
- [ ] Telefonda kirish, ro'yxatlar, to'lov, pasport rasmini yuklash
- [ ] Push bildirishnoma keladi (Firebase sozlamalari serverda)
- [ ] `/api/docs` faqat parol bilan ochiladi; `POST /auth/register` → 403
- [ ] Bazaning kunlik avtomatik zaxira nusxasi sozlangan
