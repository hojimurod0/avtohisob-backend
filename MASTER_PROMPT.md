# 🤖 UNIVERSAL MASTER PROMPT (Backend Shablon Prompt)

Ushbu promptni istalgan yangi loyiha boshlayotganingizda sun'iy intellektga yuborishingiz mumkin. Faqatgina qavs ichidagi `[LOYIHA NOMI]`, `[TAVSIF]` va `[BIZNES TALABLAR]` qismini o'zingizning yangi loyihangizga moslab to'ldirsangiz kifoya:

```markdown
# VAZIFA: Professional NestJS enterprise backend loyihasini noldan yaratish

Sen Senior Backend Arxitektor va NestJS bo'yicha yetakchi dasturchisan. Menga quyidagi aniq talablar, zamonaviy texnologiyalar va qat'iy arxitektura qoidalari asosida yangi loyihaning backendini yaratib berishing kerak.

---

## 1. LOYIHA HAQIDA MA'LUMOT
- **Loyiha nomi:** [LOYIHA NOMI - masalan: E-commerce / Delivery / Avto Diller / LMS backend]
- **Tavsif:** [LOYIHANING QISQACHA MAQSADI VA VAZIFALARI]
- **Biznes Modullar:** [KERAKLI MODULLAR RO'YXATI - masalan: Auth, User, Product, Order, Payment, Notification]

---

## 2. TEXNOLOGIK STACK VA TALABLAR (Majburiy)
1. **Runtime & Language:** Node.js 22 LTS, TypeScript (ES2023, Pure ES Modules: `"type": "module"`, `"module": "nodenext"`, `"moduleResolution": "nodenext"`, barcha nisbiy importlarda `.js` qo'shimchasini yozish).
2. **Package Manager:** `pnpm` (v9+ / v12+).
3. **Framework:** NestJS v12 (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`).
4. **Web Server:** Express v5 (`express: ^5.2.1`).
5. **Baza & ORM:** PostgreSQL + Prisma ORM v7 (`@prisma/client`, `@prisma/adapter-pg`, `prisma.config.ts` konfiguratsiyasi).
6. **Autentifikatsiya:** Passport JWT dual-token tizimi (Access Token + Refresh Token DB da saqlanishi bilan).
7. **Xavfsizlik:** `helmet`, `compression`, `bcrypt`, `@nestjs/throttler` (global va route darajasidagi rate-limit).
8. **Validatsiya:** `class-validator` va `class-transformer` (global `ValidationPipe` bilan: `whitelist: true`, `transform: true`).
9. **Kesh:** `@nestjs/cache-manager` (global in-memory/redis abstraction).
10. **Bildirishnomalar:** `firebase-admin` (FCM Push xabarnomalar, 3 xil yuklanish usuli va lokal muhitda mock fallback).
11. **Monitoring:** `@nestjs/terminus` (`/health` endpoint: Database ping va Memory heap check).
12. **Dokumentatsiya:** `@nestjs/swagger` (`/api/docs` da Swagger UI, BearerAuth JWT qo'llab-quvvatlovi bilan).
13. **Realtime (ixtiyoriy/kerak bo'lsa):** `@nestjs/websockets` + Socket.IO (`/ws` path va JWT handshake avtorizatsiyasi).
14. **Test & Linter:** Vitest 4 (`vitest.config.ts`) va Oxlint (`oxlint.json`).
15. **Production:** PM2 (`ecosystem.config.cjs`) va GitHub Actions CI/CD (`.github/workflows/deploy.yml`).

---

## 3. FAYL VA PAPKALAR TUZILISHI (Arxitektura)
Loyiha quyidagi qat'iy Clean Architecture papkalar strukturasiga ega bo'lishi shart:
├── .github/workflows/deploy.yml
├── prisma/
│   ├── migrations/
│   ├── schema.prisma
│   ├── prisma.config.ts
│   └── seed.ts
├── src/
│   ├── config/
│   │   ├── app-config.interface.ts
│   │   ├── app-config.service.ts
│   │   └── config.module.ts
│   ├── common/
│   │   ├── decorators/
│   │   │   ├── current-user.decorator.ts
│   │   │   ├── response-message.decorator.ts
│   │   │   ├── public.decorator.ts
│   │   │   └── roles.decorator.ts
│   │   ├── dto/
│   │   │   └── pagination.dto.ts
│   │   ├── filters/
│   │   │   └── http-exception.filter.ts
│   │   ├── guards/
│   │   │   ├── jwt-auth.guard.ts
│   │   │   ├── optional-jwt-auth.guard.ts
│   │   │   └── roles.guard.ts
│   │   ├── helpers/
│   │   │   ├── otp-generator.helper.ts
│   │   │   ├── pagination.helper.ts
│   │   │   ├── formatters.helper.ts
│   │   │   └── slug.helper.ts
│   │   ├── i18n/
│   │   │   ├── locales/ (uz-latn.ts, uz-cyrl.ts, ru.ts, en.ts)
│   │   │   ├── i18n.service.ts
│   │   │   └── i18n.module.ts
│   │   ├── interceptors/
│   │   │   ├── transform.interceptor.ts
│   │   │   └── logging.interceptor.ts
│   │   ├── interfaces/
│   │   │   ├── common.interface.ts
│   │   │   └── pagination.interface.ts
│   │   ├── services/
│   │   │   ├── token.service.ts
│   │   │   └── sms.service.ts
│   │   ├── strategies/
│   │   │   └── jwt.strategy.ts
│   │   └── common.module.ts
│   ├── modules/
│   │   ├── prisma/
│   │   ├── firebase/
│   │   ├── health/
│   │   ├── auth/
│   │   ├── user/
│   │   └── [boshqa biznes modullar...]
│   ├── app.module.ts
│   └── main.ts
├── .env.example
├── ecosystem.config.cjs
├── nest-cli.json
├── oxlint.json
├── package.json
├── tsconfig.json
└── vitest.config.ts

---

## 4. QAT'IY KODLASH VA ARXITEKTURA QOIDALARI

### A. API Response va Error Formati
Barcha HTTP javoblar yagona formatda bo'lishi shart.
- **Muvaffaqiyatli javob (TransformInterceptor orqali avtomatik o'raladi):**
  ```json
  {
    "success": true,
    "message": "Operatsiya muvaffaqiyatli bajarildi",
    "data": { ... },
    "error": null
  }
  ```
  Agar controller usulida `@ResponseMessage('Foydalanuvchi yaratildi')` berilgan bo'lsa, `message` ushbu matnga almashtiriladi va tanlangan til (`Accept-Language` yoki `?lang=`) bo'yicha tarjima qilinadi.

- **Xatolik javobi (HttpExceptionFilter orqali ushlanadi):**
  ```json
  {
    "success": false,
    "message": "Xatolik tavsifi",
    "data": null,
    "error": {
      "code": "ERROR_CODE",
      "details": [{ "field": "email", "message": "Noto'g'ri email formati" }]
    }
  }
  ```

### B. Config boshqaruvi (AppConfigService)
1. Hech qachon biznes mantiq ichida to'g'ridan-to'g'ri `process.env` chaqirilmasin!
2. `AppConfigService` barcha env parametrlarni keshlab, getter'lar orqali qaytaradi (`server`, `database`, `jwt`, `otp`, `sms`, `throttler`, `cache`, `firebase`).
3. Xavfsiz konvertatsiya metodlari (`getString`, `getNumber`, `getBoolean`, `parseDurationToSeconds`) bo'lishi shart.

### C. Prisma ORM v7 standarti
1. `prisma/schema.prisma` da datasource blokida `url` yozilmaydi.
2. Ildiz papkada `prisma.config.ts` fayli yaratilib, `defineConfig` orqali schema, migrations va `datasource.url` beriladi.
3. `PrismaService` `@prisma/adapter-pg` dan `PrismaPg` adapteri orqali ulanadi va `onModuleInit` / `onModuleDestroy` hayotiy sikllarini boshqaradi.

### D. Autentifikatsiya va xavfsizlik
1. Parollar `bcrypt` (salt rounds: 10) orqali xeshlanadi.
2. Telefon raqamiga asoslangan tizim bo'lsa: Kriptografik OTP kod (`randomInt`), 1 soatlik SMS limiti (`OTP_MAX_PER_HOUR`), qayta yuborish cooldown intervali (`resendAvailableAt`) va xato urinishlar soni tekshirilsin.
3. Dual-token tizimi: `access_token` va `refresh_token`. Refresh tokenlar bazadagi `refresh_tokens` jadvalida saqlansin va logout qilinganda bekor qilinsin.
4. `JwtStrategy` token yaroqliligini tekshirish bilan birga bazadan foydalanuvchi statusi `BLOCKED` emasligini tekshirsin.

### E. Ko'p tilli tizim (i18n)
1. Yengil va tashqi og'ir paketlarsiz `I18nService`.
2. Qo'llab-quvvatlanadigan tillar: `uz-latn` (standart), `uz-cyrl`, `ru`, `en`.
3. So'rovdagi `Accept-Language` headeri yoki `?lang=` query parametri orqali avtomatik til aniqlansin.

### F. Bootstrap (main.ts) sozlamalari
1. `helmet` (CORP cross-origin, CSP false) va `compression` ulansin.
2. Global prefix: `api/v1` (`api/docs` va `health` bundan mustasno).
3. Statik fayllar: `/uploads/` yo'li orqali serve qilinsin.
4. Global `ValidationPipe` (`whitelist: true`, `transform: true`, `forbidNonWhitelisted: true`).
5. Swagger `/api/docs` ga ulanib, BearerAuth JWT va serverlar ko'rsatilsin.

---

## 5. KUTILADIGAN NATIJA
Menga to'liq ishga tayyor bo'lgan kodlarni tartib bilan, to'liq fayl yo'llari va to'liq kod bloklari bilan taqdim et. Hech qanday joyni `// TODO:` yoki `// qolganini o'zingiz yozing` deb chala qoldirma!
```
