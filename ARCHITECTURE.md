# 🏛️ Avto Diller Backend Arxitekturasi

Ushbu backend arxitekturasi eng so'nggi zamonaviy enterprise standartlar asosida (NestJS 12, Node.js 22/24 Pure ESM, Prisma 7 Driver Adapter, Vitest 4, Oxlint, Firebase FCM, Swagger va CI/CD) ishlab chiqilgan.

---

## 1. Asosiy Texnologiyalar Xaritasi

| Yo'nalish | Texnologiya | Versiya / Standart | Vazifasi va Ahamiyati |
| :--- | :--- | :--- | :--- |
| **Runtime & Til** | Node.js + TypeScript | Node 22 (LTS) / TS 6+ | Pure ES Modules (`"type": "module"`, `"moduleResolution": "nodenext"`). Barcha nisbiy importlarda `.js` kengaytmasi ko'rsatiladi. |
| **Paket boshqaruvchi** | pnpm | v12+ | Monorepo/Workspace qo'llab-quvvatlovchi, tezkor va diskni tejovchi paket boshqaruvchi. |
| **Asosiy Framework** | NestJS | ^12.0.1 | Modulli, Dependency Injection va Clean Architecture asosidagi backend platforma. |
| **Web Server Engine** | Express | ^5.2.1 | NestJS platform adapteri, barqaror va yuqori unumdor HTTP server. |
| **ORM & Ma'lumotlar bazasi** | Prisma ORM + PostgreSQL | Prisma 7.10.1 / pg 8.23 | Driver Adapter (`@prisma/adapter-pg`) orqali connection pool bilan PostgreSQL ga ulanish. |
| **Autentifikatsiya & JWT** | Passport + JWT | passport-jwt 4.0 / jwt 12.0 | Dual-token mexanizmi (Access Token + DB `refresh_tokens` jadvalida saqlanuvchi refresh tokenlar). |
| **Xavfsizlik & Himoya** | Helmet + Bcrypt + Throttler | helmet 8.3 / throttler 6.7 | HTTP header xavfsizligi, parollarni xesh-shifrlash, Brute-force va SMS floodingdan himoya. |
| **Push Bildirishnomalar** | Firebase Admin SDK | ^14.5.0 | FCM (Firebase Cloud Messaging) orqali mijoz va dilerlarga push xabarnoma va mock fallback. |
| **Monitoring & Health** | Terminus | ^12.1.0 | `/health` endpoint orqali DB ping va Memory Heap sarfini doimiy nazorat qilish. |
| **Hujjatlashtirish** | Swagger (OpenAPI) | ^12.0.2 | `/api/docs` orqali interaktiv API dokumentatsiya va Bearer JWT sinovi. |
| **Validatsiya** | class-validator + class-transformer | ^0.15.1 / ^0.5.1 | DTO larni avtomatik tekshirish va ma'lumot turlarini konvertatsiya qilish. |
| **Kesh & Siqish** | Cache Manager + Compression | cache-manager 7.2 / compression 1.8 | In-memory kesh va Gzip orqali javoblarni siqish. |
| **SMS Provayderlar** | Eskiz.uz + DevSMS.uz | Maxsus servis | SMS OTP yuborish, fallback tizimi va lokal dev-mock rejimi. |
| **Test & Linter** | Vitest 4 + Oxlint + Prettier | vitest 4.1 / oxlint 1.88 | Jest'ga nisbatan 10 barobar tezroq testlash va Rust asosidagi ultra-tezkor linter. |
| **DevOps & CI/CD** | PM2 + GitHub Actions | ecosystem.config.cjs / deploy.yml | Avtomatik test, build va SSH orqali serverga zero-downtime deploy. |

---

## 2. API Response va Error Formati Standarti

### Muvaffaqiyatli javob (`TransformInterceptor`):
```json
{
  "success": true,
  "message": "Operatsiya muvaffaqiyatli bajarildi",
  "data": { ... },
  "error": null
}
```

### Xatolik javobi (`HttpExceptionFilter`):
```json
{
  "success": false,
  "message": "Xatolik tavsifi",
  "data": null,
  "error": {
    "code": "ERROR_CODE",
    "details": [{ "field": "phone", "message": "Notoʻgʻri format" }]
  }
}
```

---

## 3. Domen Modullari (Business Modules)

1. **AuthModule**: SMS OTP yuborish/tasdiqlash, login, register, token yangilash, logout, joriy user.
2. **UserModule**: Profilni boshqarish, avatar yuklash, FCM token yangilash, saqlangan avtomobillar (Favorites).
3. **BrandModule**: Avtomobil markalari (Chevrolet, BYD, Toyota, Kia, Hyundai) va modellar katalogi.
4. **DealerModule**: Avtosalonlar va dilerlik markazlari profili, dilerlik shahri, koordinatalar, reyting va verifikatsiya.
5. **CarListingModule**: Avtomobil e'lonlari, ko'p rasmli galereya yuklash, statuslar (ACTIVE, SOLD), ko'rishlar hisoblagichi, 12 xil parametr bo'yicha filter va saralash.
6. **InquiryModule**: Xaridorlarning dilerga so'rovlari va test-drayvga yozilishi, FCM push xabarnomalar.
7. **ReviewModule**: Avtosalonlarga xaridorlar tomonidan qoldirilgan 1-5 yulduzli sharhlar va avtomatik o'rtacha reyting hisoblash.
