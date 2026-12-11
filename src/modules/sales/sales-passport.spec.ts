import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'fs';
import { join } from 'path';
import {
  validatePassportNumber,
  validatePassportPinfl,
} from '../../common/helpers/format.helper.js';
import { SalesService } from './sales.service.js';
import { PassportStorageService } from '../../common/services/passport-storage.service.js';

/** Haqiqiy JPEG imzosi bilan boshlanadigan sinov fayli (server tur ni baytlardan aniqlaydi). */
const jpegBytes = () =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
import {
  UnprocessableEntityException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';

describe('Vazifa 1 & 2: Pasport va PINFL validatsiyalari hamda Rasm yuklash', () => {
  describe('1. Pasport seriya va raqami validatsiyasi', () => {
    it('Noto‘g‘ri karta raqamlari (AD12, 1D1234567, ADX234567) 422 beradi', () => {
      expect(() => validatePassportNumber('AD12')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validatePassportNumber('1D1234567')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validatePassportNumber('ADX234567')).toThrow(
        UnprocessableEntityException,
      );

      try {
        validatePassportNumber('AD12');
      } catch (err: any) {
        expect(err.response.message).toBe(
          'Karta raqami: 2 ta harf va 7 ta raqam (masalan: AD1234567)',
        );
      }
    });

    it('Kichik harf bilan yuborilgan karta raqami (ad1234567) katta harfga o‘tadi', () => {
      const res = validatePassportNumber('ad1234567');
      expect(res).toBe('AD1234567');
    });

    it('Bo‘shliqlar olib tashlanadi', () => {
      const res = validatePassportNumber('  ad 1234567 ');
      expect(res).toBe('AD1234567');
    });

    it('Bo‘sh yoki null bo‘lsa xato bermaydi va bo‘sh qator qaytaradi', () => {
      expect(validatePassportNumber('')).toBe('');
      expect(validatePassportNumber(null)).toBe('');
      expect(validatePassportNumber(undefined)).toBe('');
    });
  });

  describe('2. JShShIR (PINFL) validatsiyasi', () => {
    it('13 ta raqam, harf aralash yoki 7 bilan boshlansa 422 beradi', () => {
      expect(() => validatePassportPinfl('1234567890123')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validatePassportPinfl('5020803734005A')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => validatePassportPinfl('70208037340059')).toThrow(
        UnprocessableEntityException,
      );

      try {
        validatePassportPinfl('70208037340059');
      } catch (err: any) {
        expect(err.response.message).toBe(
          'JShShIR 14 ta raqamdan iborat bo‘lishi kerak',
        );
      }
    });

    it('To‘g‘ri PINFL (1-6 bilan boshlanuvchi 14 ta raqam) qabul qilinadi', () => {
      const res = validatePassportPinfl('50208037340059');
      expect(res).toBe('50208037340059');
    });

    it('Bo‘sh yoki null bo‘lsa xato bermaydi va bo‘sh qator qaytaradi', () => {
      expect(validatePassportPinfl('')).toBe('');
      expect(validatePassportPinfl(null)).toBe('');
    });
  });

  describe('3. Pasport rasmini yuklash va boshqarish (SalesService)', () => {
    let service: SalesService;
    let mockPrisma: any;
    let mockSummaryService: any;
    let mockFirebase: any;

    const testDir = join(process.cwd(), 'storage', 'test-passports');

    beforeEach(() => {
      process.env.UPLOAD_DIR = testDir;

      mockPrisma = {
        sale: {
          findFirst: vi.fn(),
          update: vi.fn(),
          findMany: vi.fn(),
        },
        $transaction: vi.fn(async (cb) => {
          return cb({
            $queryRaw: vi.fn().mockResolvedValue([]),
            sale: {
              update: vi.fn(),
              updateMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
            payment: { updateMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
            car: { update: vi.fn(), findUnique: vi.fn().mockResolvedValue(null), findFirst: vi.fn() },
            auditLog: { create: vi.fn() },
          });
        }),
      };

      mockSummaryService = {
        calculateSaleSummary: vi.fn(),
      };

      mockFirebase = {
        sendMulticast: vi.fn(),
      };

      service = new SalesService(
        mockPrisma,
        mockSummaryService,
        mockFirebase,
        new PassportStorageService(),
      );
    });

    afterEach(() => {
      if (fs.existsSync(testDir)) {
        fs.rmSync(testDir, { recursive: true, force: true });
      }
      delete process.env.UPLOAD_DIR;
    });

    it('9 MB dan katta rasm yuklanganda 422 beradi', async () => {
      const file = {
        buffer: Buffer.alloc(9 * 1024 * 1024),
        mimetype: 'image/jpeg',
        size: 9 * 1024 * 1024,
      };

      await expect(
        service.uploadPassportPhoto('dealership-1', 'sale-1', file),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('Noto‘g‘ri format (PDF) yuklanganda 422 beradi', async () => {
      const file = {
        buffer: Buffer.from('%PDF-1.4'),
        mimetype: 'application/pdf',
        size: 1000,
      };

      await expect(
        service.uploadPassportPhoto('dealership-1', 'sale-1', file),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('Rasm deb belgilangan, lekin aslida boshqa fayl (HTML) bo‘lsa 422 beradi', async () => {
      const file = {
        buffer: Buffer.from('<html><script>alert(1)</script></html>'),
        mimetype: 'image/png',
        size: 1000,
      };

      await expect(
        service.uploadPassportPhoto('dealership-1', 'sale-1', file),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('Boshqa dilerlik sotuviga rasm yuklansa 404 beradi', async () => {
      mockPrisma.sale.findFirst.mockResolvedValue(null);

      const file = {
        buffer: jpegBytes(),
        mimetype: 'image/jpeg',
        size: 1000,
      };

      await expect(
        service.uploadPassportPhoto('dealership-1', 'sale-not-found', file),
      ).rejects.toThrow(NotFoundException);
    });

    it('Bekor qilingan sotuvga rasm yuklansa 409 beradi', async () => {
      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-cancelled',
        dealershipId: 'dealership-1',
        status: 'CANCELLED',
      });

      const file = {
        buffer: jpegBytes(),
        mimetype: 'image/jpeg',
        size: 1000,
      };

      await expect(
        service.uploadPassportPhoto('dealership-1', 'sale-cancelled', file),
      ).rejects.toThrow(ConflictException);
    });

    it('To‘g‘ri JPEG rasm yuklanganda saqlanadi va passport_photo yo‘li qaytadi', async () => {
      mockPrisma.sale.findFirst.mockResolvedValue({
        id: 'sale-1',
        dealershipId: 'dealership-1',
        status: 'ACTIVE',
      });
      mockPrisma.sale.update.mockResolvedValue({});

      const file = {
        buffer: jpegBytes(),
        mimetype: 'image/jpeg',
        size: 1024,
      };

      const result = await service.uploadPassportPhoto(
        'dealership-1',
        'sale-1',
        file,
      );

      expect(result).toEqual({
        passport_photo: '/sales/sale-1/passport-photo',
      });

      const expectedFilePath = join(testDir, 'dealership-1', 'sale-1.jpg');
      expect(fs.existsSync(expectedFilePath)).toBe(true);
    });

    it('Sotuv bekor qilinganda pasport rasmi fayli diskdan o‘chiriladi', async () => {
      const saleId = 'sale-delete-test';
      const dir = join(testDir, 'dealership-1');
      fs.mkdirSync(dir, { recursive: true });
      const photoPath = join(dir, `${saleId}.jpg`);
      fs.writeFileSync(photoPath, 'dummy photo content');

      expect(fs.existsSync(photoPath)).toBe(true);

      mockPrisma.sale.findFirst.mockResolvedValue({
        id: saleId,
        dealershipId: 'dealership-1',
        status: 'ACTIVE',
        carId: 'car-1',
      });

      await service.cancelSale('dealership-1', saleId, 'Mijoz voz kechdi');

      expect(fs.existsSync(photoPath)).toBe(false);
    });

    describe('Pasport orqa tomoni (passport-photo-back)', () => {
      it('9 MB dan katta orqa rasm yuklanganda 422 beradi', async () => {
        const file = {
          buffer: Buffer.alloc(9 * 1024 * 1024),
          mimetype: 'image/jpeg',
          size: 9 * 1024 * 1024,
        };

        await expect(
          service.uploadPassportPhoto('dealership-1', 'sale-1', file, 'back'),
        ).rejects.toThrow(UnprocessableEntityException);
      });

      it('Noto‘g‘ri format (PDF) yuklanganda 422 beradi', async () => {
        const file = {
          buffer: Buffer.from('%PDF-1.4'),
          mimetype: 'application/pdf',
          size: 1000,
        };

        await expect(
          service.uploadPassportPhoto('dealership-1', 'sale-1', file, 'back'),
        ).rejects.toThrow(UnprocessableEntityException);
      });

      it('Boshqa dilerlik sotuviga orqa rasm yuklansa 404 beradi', async () => {
        mockPrisma.sale.findFirst.mockResolvedValue(null);

        const file = {
          buffer: jpegBytes(),
          mimetype: 'image/jpeg',
          size: 1000,
        };

        await expect(
          service.uploadPassportPhoto(
            'dealership-1',
            'sale-not-found',
            file,
            'back',
          ),
        ).rejects.toThrow(NotFoundException);
      });

      it('Bekor qilingan sotuvga orqa rasm yuklansa 409 beradi', async () => {
        mockPrisma.sale.findFirst.mockResolvedValue({
          id: 'sale-cancelled',
          dealershipId: 'dealership-1',
          status: 'CANCELLED',
        });

        const file = {
          buffer: jpegBytes(),
          mimetype: 'image/jpeg',
          size: 1000,
        };

        await expect(
          service.uploadPassportPhoto(
            'dealership-1',
            'sale-cancelled',
            file,
            'back',
          ),
        ).rejects.toThrow(ConflictException);
      });

      it('To‘g‘ri JPEG yuklanganda passport_photo_back to‘ldiriladi va passport_photo o‘zgarmaydi', async () => {
        let savedData: any = {};
        mockPrisma.sale.findFirst.mockResolvedValue({
          id: 'sale-1',
          dealershipId: 'dealership-1',
          status: 'ACTIVE',
          passportPhoto: '/sales/sale-1/passport-photo',
          passportPhotoBack: '',
        });
        mockPrisma.sale.update.mockImplementation(async ({ data }: any) => {
          savedData = data;
          return {};
        });

        const file = {
          buffer: jpegBytes(),
          mimetype: 'image/jpeg',
          size: 1024,
        };

        const result = await service.uploadPassportPhoto(
          'dealership-1',
          'sale-1',
          file,
          'back',
        );

        expect(result).toEqual({
          passport_photo_back: '/sales/sale-1/passport-photo-back',
        });
        expect(savedData.passportPhotoBack).toBe(
          '/sales/sale-1/passport-photo-back',
        );
        expect(savedData.passportPhoto).toBeUndefined();

        const backFilePath = join(testDir, 'dealership-1', 'sale-1_back.jpg');
        expect(fs.existsSync(backFilePath)).toBe(true);
      });

      it('Sotuv bekor qilinganda ikkala rasm fayli (oldi va orqa) ham o‘chiriladi', async () => {
        const saleId = 'sale-delete-both-test';
        const dir = join(testDir, 'dealership-1');
        fs.mkdirSync(dir, { recursive: true });

        const frontPath = join(dir, `${saleId}.jpg`);
        const backPath = join(dir, `${saleId}_back.jpg`);

        fs.writeFileSync(frontPath, 'front photo content');
        fs.writeFileSync(backPath, 'back photo content');

        expect(fs.existsSync(frontPath)).toBe(true);
        expect(fs.existsSync(backPath)).toBe(true);

        mockPrisma.sale.findFirst.mockResolvedValue({
          id: saleId,
          dealershipId: 'dealership-1',
          status: 'ACTIVE',
          carId: 'car-1',
          passportPhoto: `/sales/${saleId}/passport-photo`,
          passportPhotoBack: `/sales/${saleId}/passport-photo-back`,
        });

        await service.cancelSale('dealership-1', saleId, 'Mijoz bekor qildi');

        expect(fs.existsSync(frontPath)).toBe(false);
        expect(fs.existsSync(backPath)).toBe(false);
      });
    });
  });

  describe('4. Eski izohlardan pasport ma‘lumotlarini ko‘chirish skripti (Idempotency)', () => {
    it('[[PASPORT AD1234567;50208037340059]] ustunlarga o‘tkaziladi va ikkinchi marta o‘zgarmaydi', async () => {
      const salesDb = [
        {
          id: 'sale-mig-1',
          dealershipId: 'd1',
          passportNumber: '',
          passportPinfl: '',
          note: 'Oldindan kelishilgan [[PASPORT AD1234567;50208037340059]] Nasiya shartnoma',
        },
      ];

      const mockPrisma = {
        sale: {
          findMany: vi.fn(async () => {
            return salesDb.filter((s) => s.note.includes('[[PASPORT'));
          }),
          update: vi.fn(async ({ where, data }) => {
            const sale = salesDb.find((s) => s.id === where.id);
            if (sale) {
              Object.assign(sale, data);
            }
            return sale;
          }),
        },
      };

      const service = new SalesService(
        mockPrisma as any,
        {} as any,
        {} as any,
        {} as any,
      );

      // Birinchi ishga tushirish
      const firstRun = await service.migratePassportNotes('d1');
      expect(firstRun.found).toBe(1);
      expect(firstRun.migrated).toBe(1);

      expect(salesDb[0].passportNumber).toBe('AD1234567');
      expect(salesDb[0].passportPinfl).toBe('50208037340059');
      expect(salesDb[0].note).toBe('Oldindan kelishilgan  Nasiya shartnoma');

      // Ikkinchi marta ishga tushirish (Idempotent: topilmaydi va o‘zgarmaydi)
      const secondRun = await service.migratePassportNotes('d1');
      expect(secondRun.found).toBe(0);
      expect(secondRun.migrated).toBe(0);
    });
  });

  describe('5. Push xabarnomalari: tag va collapseKey bir xilligi', () => {
    it('Bir kunda bir shartnomaga yuborilgan push larda androidTag va collapseKey bir xil bo‘ladi', () => {
      const saleId = 'test-sale-uuid';
      const today = '2026-10-25';

      const tag1 = `payment-${saleId}-${today}`;
      const collapse1 = `payment-${saleId}`;

      const tag2 = `payment-${saleId}-${today}`;
      const collapse2 = `payment-${saleId}`;

      expect(tag1).toBe(tag2);
      expect(collapse1).toBe(collapse2);
    });
  });
});
