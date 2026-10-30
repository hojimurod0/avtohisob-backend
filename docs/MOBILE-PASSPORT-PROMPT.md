# Mobil ilova (Android) uchun vazifa: pasport ma'lumotlari va rasmlari

> Ushbu matnni mobil dasturchiga (yoki uning AI yordamchisiga) to'liq bering.
> Backend: NestJS, bazaviy manzil — `https://api.avtodiler.uz/api/v1` (domen tayyor bo'lguncha: `http://45.151.122.12:4000/api/v1`).
> Swagger: `https://api.avtodiler.uz/api/docs` (login/parol backend jamoasida).

---

## Vazifa
AvtoDiler mobil ilovasiga **xaridor** va **sotuvchi** pasport ma'lumotlarini to'liq qo'shing — xuddi veb-ilovadagidek:

1. **Mashina olishda (sotuvchi):** ism, telefon, pasport/ID-karta raqami, JShShIR, pasportning **old** va **orqa** tomoni rasmi.
2. **Mashina sotishda (xaridor):** ism, telefon, pasport/ID-karta raqami, JShShIR, old va orqa rasm.
3. **Avvalgi mashina qo'shishda** (ilovadan oldin sotilgan): xaridor va sotuvchi pasporti.
4. **Ko'rish va tahrirlash:** mijoz (shartnoma) sahifasida va mashina sahifasida pasport bloki **doim** ko'rinsin — ma'lumot bo'lmasa ham "Rasm yo'q · Yuklash" tugmasi bilan, keyin qo'shish mumkin bo'lsin. Raqamlarni tahrirlash, rasmni qayta yuklash (almashtirish) mumkin bo'lsin.
5. Rasm bosilganda to'liq ekranda kattalashtirib ko'rsatilsin.

---

## Umumiy qoidalar (barcha so'rovlar)
- Har so'rovda: `Authorization: Bearer <access_token>`. 401 bo'lsa — `POST /auth/refresh` `{ "refresh_token": "..." }` bilan yangilang, so'ng so'rovni qaytaring.
- Javob formati **doim bir xil**:
  ```json
  { "success": true, "message": "Muvaffaqiyatli bajarildi", "data": { ... }, "error": null }
  { "success": false, "message": "Validatsiya xatoligi", "data": null,
    "error": { "code": "VALIDATION_ERROR", "details": ["Telefon raqami noto‘g‘ri ..."] },
    "errors": ["Telefon raqami noto‘g‘ri ..."] }
  ```
  Foydalanuvchiga `errors[]` bo'lsa — ro'yxatni (ko'pi bilan 3 ta), bo'lmasa `message` ni ko'rsating. Ular allaqachon o'zbekcha va tushunarli ("8-oy: Summa kiritilishi shart").
- Sana formati: `YYYY-MM-DD` (Toshkent vaqti). Summalar: butun son, AQSh dollari.
- Telefon: `+998XXXXXXXXX` yoki bo'sh satr.

## Pasport maydonlari qoidalari (ilovada ham shunday tekshiring)
| Maydon | Qoida | Misol |
|---|---|---|
| Pasport / ID-karta raqami | 2 ta lotin harf + 7 ta raqam. Ixtiyoriy. Server bo'shliqni olib tashlaydi, katta harfga o'tkazadi | `AD1234567` |
| JShShIR (PINFL) | 14 ta raqam, 1–6 bilan boshlanadi. Ixtiyoriy | `50208037340059` |
| Rasm | JPEG / PNG / WebP, **8 MB gacha**. Turi fayl baytlaridan aniqlanadi (soxta .jpg rad etiladi) | — |

Kiritishda: kirillcha `А, В, С, Е, К, М, Н, О, Р, Т, Х` ni lotinchaga o'giring; ko'rsatishda `AD 1234567` ko'rinishida.
Xato bo'lsa server **422** qaytaradi: `INVALID_PASSPORT_NUMBER`, `INVALID_PASSPORT_PINFL`, `INVALID_PASSPORT_PHOTO`.

**Rasmni yuborishdan oldin siqing:** uzun tomoni 1600 px, JPEG sifati ~85% (natija ~200–500 KB). Telefon kamerasi 4–12 MB rasm beradi — siqmasangiz sekin yuklanadi va 8 MB chegaradan o'tib ketadi. EXIF orientatsiyasini hisobga oling (rasm yonboshlab qolmasin).

---

## 1. Mashina olish — sotuvchi pasporti
**Yaratish:** `POST /cars`
```json
{
  "model": "Chevrolet Cobalt", "year": 2022, "plate": "01A123BC", "price": 10000,
  "seller_name": "Akmal Zokirov", "seller_phone": "+998901234567",
  "seller_passport": "AB1234567", "seller_pinfl": "31234567890123"
}
```
**Tahrirlash:** `PUT /cars/{carId}` — xuddi shu maydonlar (faqat o'zgarganlarini yuborish mumkin; bo'sh satr — o'chirish). Sotilgan mashinada ham `seller_*` maydonlarini tahrirlash mumkin.

**Rasm yuklash** (yaratilgandan keyin, `carId` bilan) — `multipart/form-data`, fayl maydoni nomi **`photo`**:
- `POST /cars/{carId}/passport-photo` — old tomoni → `{ "seller_passport_photo": "/cars/{carId}/passport-photo" }`
- `POST /cars/{carId}/passport-photo-back` — orqa tomoni → `{ "seller_passport_photo_back": "..." }`

Qayta yuklansa eski rasm almashtiriladi.

**Javobdagi maydonlar** (`GET /cars`, `GET /cars/{id}`): `seller_name`, `seller_phone`, `seller_passport`, `seller_pinfl`, `seller_passport_photo`, `seller_passport_photo_back` (bo'sh satr — rasm yo'q).

## 2. Mashina sotish — xaridor pasporti
**Yaratish:** `POST /sales`
```json
{
  "car_id": "...", "buyer_name": "Otabek Rustamov", "buyer_phone": "+998903334455",
  "passport_number": "AD1234567", "passport_pinfl": "50208037340059",
  "type": "plan", "sale_date": "2026-10-30", "price": 12000,
  "down_payment": 2000, "actual_down_payment": 2000, "months": 10, "first_due_date": "2026-11-30"
}
```
Naqd sotuvda `type: "cash"` va `down_payment/months/first_due_date` yuborilmaydi. Javobda `data.sale.id` (yoki `data.id`).

**Raqamlarni keyin tahrirlash:** `PUT /sales/{saleId}/passport` → `{ "passport_number": "AD1234567", "passport_pinfl": "50208037340059" }`. Javob — yangilangan shartnoma.

**Rasm yuklash** (`multipart/form-data`, maydon **`photo`**):
- `POST /sales/{saleId}/passport-photo` — old tomoni
- `POST /sales/{saleId}/passport-photo-back` — orqa tomoni

Bekor qilingan shartnomaga rasm yuklab bo'lmaydi (409 `SALE_ALREADY_CANCELLED`); bekor qilinganda rasmlar serverdan o'chiriladi.

**Javobdagi maydonlar** (`GET /sales`, `GET /sales/{id}`): `passport_number`, `passport_pinfl`, `passport_photo`, `passport_photo_back`.

## 3. Avvalgi mashina (arxiv sotuv) — bitta so'rovda
`POST /sales/legacy`
```json
{
  "car": {
    "model": "Labo", "year": 2020, "plate": "01A123BC", "price": 5000,
    "seller_name": "Anvar", "seller_phone": "+998901112233",
    "seller_passport": "AA1112233", "seller_pinfl": "31234567890124"
  },
  "sale": {
    "buyer_name": "Azizbek", "buyer_phone": "+998901234567",
    "passport_number": "AD1234567", "passport_pinfl": "50208037340059",
    "sale_date": "2023-01-15", "price": 5000, "down_payment": 4000,
    "months": 4, "first_due_date": "2023-02-15"
  },
  "schedule": [
    { "due_date": "2023-02-15", "amount": 400, "paid": true },
    { "due_date": "2023-03-15", "paid": true },
    { "due_date": "2023-04-15" },
    { "due_date": "2023-05-15" }
  ]
}
```
- `amount` **ixtiyoriy**: bo'sh oylarga qoldiqning taqsimlanmagan qismi teng bo'linadi (misolda: 400, 200, 200, 200). Yig'indi qoldiqqa teng bo'lishi shart emas (daftardagi summa).
- Kelajakdagi oyni `paid: true` qilib bo'lmaydi; `sale_date` — 2023-01-01 dan bugungacha.
- Javobda `data.id` (sotuv) va `data.car_id` (mashina). Rasmlarni shundan keyin yuklang: xaridor rasmlari → `/sales/{id}/passport-photo(-back)`, sotuvchi rasmlari → `/cars/{car_id}/passport-photo(-back)`.

## 4. Rasmni ko'rsatish (muhim!)
Rasm manzillari **ochiq emas** — faqat token bilan beriladi:
```
GET {BASE}/sales/{saleId}/passport-photo        (Authorization: Bearer ...)
GET {BASE}/sales/{saleId}/passport-photo-back
GET {BASE}/cars/{carId}/passport-photo
GET {BASE}/cars/{carId}/passport-photo-back
```
Javob — rasm baytlari (`image/jpeg|png|webp`), rasm yo'q bo'lsa 404 `PASSPORT_PHOTO_NOT_FOUND`.
Glide/Coil'da `Authorization` sarlavhasini qo'shing (masalan Coil: `ImageRequest.Builder(...).addHeader("Authorization", "Bearer $token")`).
Javobdagi `passport_photo` qiymati — `/sales/{id}/passport-photo` ko'rinishidagi **nisbiy yo'l**: oldiga `{BASE}` qo'shing. Bo'sh satr bo'lsa so'rov yubormang, "Rasm yo'q" ko'rsating.
Server `Cache-Control: no-cache` + ETag beradi — rasm qayta yuklangandan keyin keshni yangilang (yoki URL ga `?v=<vaqt>` qo'shing).

## 5. Ekranlar bo'yicha talablar
- Mashina olish / sotish / avvalgi mashina formalarida: "Pasport / ID-karta raqami", "JShShIR", "Old tomoni", "Orqa tomoni" (kamera yoki galereya), tanlangan rasmning kichik ko'rinishi va "×" bilan olib tashlash.
- Maydon xatosi shu maydonning ostida qizil matn bilan; saqlash tugmasi bosilganda tekshirilsin.
- Saqlash tartibi: **avval** ma'lumot (`POST /cars` / `POST /sales` / `POST /sales/legacy`), **keyin** rasmlar. Rasm yuklanmasa ham yozuv saqlangan bo'ladi — foydalanuvchiga "Ma’lumot saqlandi, lekin pasport rasmi yuklanmadi" deb ko'rsating va shartnoma/mashina sahifasiga o'tkazing (u yerdan qayta yuklaydi).
- Mijoz sahifasi va mashina sahifasida "Pasport" bloki: rasmlar (bosilsa kattalashadi), raqam (`AD 1234567`), JShShIR, "Tahrirlash" va har bir rasm ostida "Yuklash".
- Internet sekin bo'lsa yuklash jarayoni (progress/spinner) ko'rinsin, tugma qayta bosilmasin.

## 6. Qabul qilish mezonlari (QA)
1. To'liq pasportli mashina olinadi → mashina sahifasida 2 ta rasm va raqamlar ko'rinadi.
2. `AB12` kabi chala raqam → maydon ostida xato, so'rov yuborilmaydi.
3. 10 MB kamera rasmi → siqilib yuklanadi, 8 MB xatosi chiqmaydi.
4. Sotuvda pasport kiritilmasa ham sotuv saqlanadi; keyin mijoz sahifasidan qo'shiladi.
5. Rasm almashtirilgandan keyin yangisi darhol ko'rinadi (eski kesh qolmaydi).
6. Token muddati tugaganda rasm ham refresh'dan keyin ochiladi.
7. Avvalgi mashinada bo'sh oylar avtomatik teng hisoblanadi; xaridor va sotuvchi rasmlari tegishli joyga tushadi.
8. Veb-ilovada kiritilgan pasport mobil ilovada ko'rinadi va aksincha.
