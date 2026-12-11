# AvtoHisob — backend (NestJS + Prisma + PostgreSQL)

Avtosalon hisobi uchun API: mashinalar ombori, **xarajatlar va tannarx**, **umumiy xarajatlar**, naqd va nasiya sotuvlar, to'lovlar, hisobotlar, bildirishnomalar. Veb (`../frontend`) va mobil (Flutter) ilova shu API bilan ishlaydi.

- API prefiksi: `/api/v1` (health: `/health`, Swagger: `/api/docs`)
- Javob formati: `{ success, message, data, error }`
- Autentifikatsiya: telefon + 4 xonali PIN, JWT (access + refresh)

## Tezkor ishga tushirish (lokal)

Node.js 22+, pnpm 10, PostgreSQL 15+ kerak.

```bash
pnpm install
cp .env.example .env        # qiymatlarni to'ldiring (DEPLOY.md ga qarang)
pnpm run prisma:generate
pnpm run prisma:deploy      # migratsiyalar
pnpm run build:tsc          # dist/ ga kompilyatsiya
pnpm run start:prod         # http://localhost:4000
```

Ishlab chiqish: `pnpm run start:dev`. Testlar: `pnpm test` (84 ta), tur tekshiruvi: `npx tsc --noEmit`.

> `pnpm run build` (`nest build`) ba'zi Node 22.13 versiyalarida Nest CLI ichida yiqiladi (`ERR_REQUIRE_CYCLE_MODULE`). Bunday holda `build:tsc` ishlating yoki Node'ni yangilang.

## Modullar

| Modul | Endpointlar |
|---|---|
| auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me`, `PUT /auth/change-password` |
| cars | `GET/POST /cars`, `GET/PUT/DELETE /cars/:id`, pasport rasmlari, **`GET/POST /cars/:id/expenses`**, **`DELETE /expenses/:id`** |
| overheads | **`GET/POST /overheads`**, **`DELETE /overheads/:id`** (ijara, oylik, reklama...) |
| sales | sotuv, avvalgi (legacy) sotuv, bekor qilish, pasport, hisobot matni |
| payments | to'lov qabul qilish, bekor qilish |
| reports | kassa hisoboti |
| settings, notifications, devices, clients, sync, health | |

Foyda hisobi: tannarx = "Mashina olingan narxi" nomli xarajat + qolgan xarajatlar; foyda = sotilgan narx − tannarx. Mashina javobida `total_expenses` bor.

## Zaxira nusxa

`scripts/backup/` — kunlik zaxira (pg_dump + rasmlar, GPG, Telegram), serverga `scripts/ops/install-ops.sh` o'rnatadi.

Deploy, zaxira va orqaga qaytarish — yagona manba: **DEPLOY.md**.
