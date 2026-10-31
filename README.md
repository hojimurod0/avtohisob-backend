# AvtoDiler — backend

Avtomobil oldi-sottisi bilan shug'ullanuvchi dilerlar uchun API: ombor, naqd va nasiya sotuv, to'lovlar va kvitansiyalar,
qarzdorlar, hisobotlar, pasport ma'lumotlari va rasmlari, push bildirishnomalar. Veb-ilova va Android ilova shu API ga ulanadi.

**Stack:** NestJS 12 · Prisma 7 (PostgreSQL) · Node.js 22+ · pnpm · Firebase (push) · Vitest

## Ishga tushirish (local)
```bash
pnpm install
cp .env.example .env            # NODE_ENV=development, DATABASE_URL va boshqalarni to'ldiring
pnpm run prisma:generate
pnpm run prisma:deploy          # migratsiyalar
pnpm run prisma:seed            # namunaviy ma'lumot (bazani tozalaydi! productionda ishlamaydi)
pnpm run start:dev              # http://localhost:4000/api/v1, Swagger: /api/docs
```

## Buyruqlar
| Buyruq | Vazifa |
|---|---|
| `pnpm run start:dev` | Watch rejimida ishga tushirish |
| `pnpm run build` / `start:prod` | Production build va ishga tushirish |
| `pnpm test` | Unit testlar (bazasiz) |
| `pnpm run test:e2e` | E2E testlar (haqiqiy baza kerak) |
| `pnpm run lint` | Oxlint |
| `pnpm run prisma:migrate` | Yangi migratsiya yaratish (development) |
| `pnpm run prisma:deploy` | Migratsiyalarni qo'llash (production) |
| `pnpm run backup` | Baza va pasport rasmlarining zaxira nusxasi (`scripts/backup.sh`) |
| `pnpm run prisma:resolve-failed` | Faqat qo'lda: yiqilgan migratsiya yozuvini tozalash (avval sababini tekshiring!) |

## Tuzilma
```
src/
  common/      umumiy: guard, filter, interceptor, pipe (validatsiya xabarlari), helper,
               services (sale-summary — nasiya hisobi, passport-storage — pasport rasmlari)
  config/      .env ni o'qish va tekshirish
  modules/     auth, cars, sales, payments, clients, reports, notifications, devices, settings, sync, health
prisma/        schema.prisma, migrations/, seed.ts
docs/          DEPLOY.md (server), MOBILE-PASSPORT-PROMPT.md (mobil ilova uchun vazifa)
```

## Asosiy qoidalar
- Barcha summalar — butun son, AQSh dollari. Sanalar — `YYYY-MM-DD`, Toshkent vaqti.
- Javob formati: `{ success, message, data, error: { code, details }, errors }`.
- Naqd sotuv darhol yopiladi; nasiya to'liq to'langanda yopiladi; bekor qilinganda mashina omborga qaytadi.
- Bekor qilingan sotuvi bor mashina o'chirilsa — faqat yashiriladi (tarix saqlanadi).
- Pasport rasmlari `UPLOAD_DIR` da saqlanadi va faqat token bilan beriladi.

## Deploy
`production` branchga push → GitHub Actions: build + testlar → serverda zaxira nusxa, migratsiya, `pm2 restart`.
Server sozlash: [docs/DEPLOY.md](docs/DEPLOY.md).
