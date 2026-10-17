# 🚗 Avto Diller Backend (Enterprise Auto Dealer Platform)

Ushbu backend eng so'nggi zamonaviy enterprise standartlar asosida (NestJS 12, Node.js 22/24 Pure ESM, Prisma 7 Driver Adapter, Vitest 4, Oxlint, Firebase FCM, Swagger va CI/CD) ishlab chiqilgan.

---

## 🛠 Texnologik Stack

| Qatlam | Texnologiya | Versiya / Standart |
| :--- | :--- | :--- |
| **Runtime & Til** | Node.js + TypeScript | Node 22 (LTS) / TS 6+ (Pure ESM `"type": "module"`, `"moduleResolution": "nodenext"`) |
| **Paket boshqaruvchi** | pnpm | v12+ |
| **Asosiy Framework** | NestJS | ^12.0.1 |
| **Web Server** | Express | ^5.2.1 |
| **Baza & ORM** | PostgreSQL + Prisma 7 | `@prisma/adapter-pg` driver adapteri bilan |
| **Autentifikatsiya** | Passport JWT | Dual-token (Access + DB Refresh Token) |
| **Xavfsizlik** | Helmet + Bcrypt + Throttler | Global & route-level rate limiting |
| **Ko'p tillilik** | i18n | `uz-latn`, `uz-cyrl`, `ru`, `en` (Accept-Language / ?lang=) |
| **Push Bildirishnomalar** | Firebase Admin SDK | FCM push notifications + mock fallback |
| **Monitoring** | Terminus | `/health` (DB Ping + Memory Heap) |
| **Hujjatlashtirish** | Swagger OpenAPI | `/api/docs` (JWT BearerAuth) |
| **Test & Linter** | Vitest 4 + Oxlint | Ultra-tezkor test va Rust asosidagi linter |
| **DevOps** | PM2 + GitHub Actions | `ecosystem.config.cjs` va `deploy.yml` |

---

## 📁 Papkalar Strukturasi (Clean Architecture)

```
avto-diller-backend/
├── .github/workflows/
│   └── deploy.yml                   # CI/CD: test, build va SSH orqali deploy
├── prisma/
│   ├── schema.prisma                # Ma'lumotlar bazasi modellari va enumlar
│   ├── prisma.config.ts             # Prisma v7 maxsus konfiguratsiyasi
│   └── seed.ts                      # Markalar va modellarni yuklovchi seed skript
├── src/
│   ├── config/                      # Markazlashtirilgan tipizatsiyalangan konfiguratsiya
│   │   ├── app-config.interface.ts  # Config interfeyslari
│   │   ├── app-config.service.ts    # Env o'qish va keshlovchi servis
│   │   └── config.module.ts         # Global Config moduli
│   ├── common/                      # Reusable shared komponentlar
│   │   ├── decorators/              # @CurrentUser(), @ResponseMessage(), @Public(), @Roles()
│   │   ├── dto/                     # PaginationQueryDto
│   │   ├── filters/                 # HttpExceptionFilter (yagona xatolik va i18n formati)
│   │   ├── guards/                  # JwtAuthGuard, OptionalJwtAuthGuard, RolesGuard
│   │   ├── helpers/                 # otp-generator, pagination, formatters, slug
│   │   ├── i18n/                    # uz-latn, uz-cyrl, ru, en tillar
│   │   ├── interceptors/            # TransformInterceptor (yagona API javob), Logging
│   │   ├── interfaces/              # ApiResponse, Pagination, JwtPayload
│   │   ├── services/                # TokenService, SmsService, DevSmsService
│   │   ├── strategies/              # JwtStrategy (Passport JWT)
│   │   └── common.module.ts         # Global Common moduli (@Global)
│   ├── modules/                     # Biznes domen modullari
│   │   ├── prisma/                  # PrismaService (PrismaPg adapter)
│   │   ├── firebase/                # FirebaseService (FCM push xabarnomalar)
│   │   ├── health/                  # HealthController (/health Terminus monitoring)
│   │   ├── auth/                    # SMS OTP, register, login, refresh token, logout
│   │   ├── user/                    # Foydalanuvchi profili, avatar yuklash, saqlanganlar
│   │   ├── brand/                   # Avtomobil markalari va modellar katalogi
│   │   ├── dealer/                  # Dilerlik profillari va avtosalonlar
│   │   ├── car-listing/             # Avtomobillar savdosi, ko'p rasmli galereya, filtrlar
│   │   ├── inquiry/                 # Test-drayv va mijozlar so'rovlari
│   │   └── review/                  # Dilerlarga sharhlar va baholar
│   ├── app.module.ts                # Asosiy ildiz modul
│   └── main.ts                      # Bootstrap fayli (Helmet, CORS, Prefix, Swagger, Pipes)
├── ecosystem.config.cjs             # PM2 production konfiguratsiyasi
├── nest-cli.json                    # Nest CLI sozlamalari
├── oxlint.json                      # Oxlint linter qoidalari
├── tsconfig.json                    # TypeScript nodenext & ES2023 sozlamalari
└── vitest.config.ts                 # Vitest test sozlamalari
```

---

## 🚀 Ishga Tushirish (Quick Start)

### 1. Bog'liqliklarni o'rnatish
```bash
pnpm install
```

### 2. Muhit parametrlarini sozlash
`.env` faylini yaratish yoki tahrirlash:
```bash
cp .env.example .env
```

### 3. Prisma Client generatsiya va migratsiya
```bash
pnpm run prisma:generate
pnpm run prisma:push
# Boshlang'ich markalar (Chevrolet, BYD, Toyota, Kia, Hyundai) ni yuklash:
pnpm run prisma:seed
```

### 4. Dasturni ishga tushirish
```bash
# Development rejimida
pnpm run start:dev

# Production build
pnpm run build
pnpm run start:prod
```

### 5. API Dokumentatsiyasi va Monitoring
- **Swagger UI:** `http://localhost:4000/api/docs`
- **Health Check:** `http://localhost:4000/health`
- **API Prefix:** `http://localhost:4000/api/v1`
