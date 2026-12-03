import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import { isAbsolute, join } from 'path';
import { NotFoundException } from '@nestjs/common';
import { PassportStorageService } from './passport-storage.service.js';

const jpeg = () => {
  const buffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(64),
  ]);
  return { buffer, mimetype: 'image/jpeg', size: buffer.length };
};

const mockRes = () => ({ setHeader: vi.fn(), sendFile: vi.fn() }) as any;

describe('PassportStorageService', () => {
  const relativeDir = join('storage', 'test-passport-storage');
  let storage: PassportStorageService;

  beforeEach(() => {
    // Serverdagi kabi nisbiy yo'l (UPLOAD_DIR=./storage/passports).
    process.env.UPLOAD_DIR = `./${relativeDir}`;
    storage = new PassportStorageService();
  });

  afterEach(() => {
    fs.rmSync(relativeDir, { recursive: true, force: true });
    delete process.env.UPLOAD_DIR;
  });

  it('nisbiy UPLOAD_DIR da ham sendFile ga absolute yo‘l beradi', async () => {
    await storage.save('d-1', 'car_1', 'front', jpeg());
    const res = mockRes();

    await storage.send('d-1', 'car_1', 'front', res);

    const sent = res.sendFile.mock.calls[0][0] as string;
    expect(isAbsolute(sent)).toBe(true);
    expect(sent.endsWith('car_1.jpg')).toBe(true);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/jpeg');
    // X-2: polyglot fayl brauzerda HTML/skript sifatida talqin qilinmasin
    expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Security-Policy', "default-src 'none'; sandbox");
  });

  it('old va orqa tomonlar bir-birini almashtirmaydi', async () => {
    await storage.save('d-1', 's-1', 'front', jpeg());
    await storage.save('d-1', 's-1', 'back', jpeg());
    await storage.remove('d-1', 's-1', 'front');

    await expect(
      storage.send('d-1', 's-1', 'front', mockRes()),
    ).rejects.toThrow(NotFoundException);
    await expect(
      storage.send('d-1', 's-1', 'back', mockRes()),
    ).resolves.toBeUndefined();
  });

  it('P-8: disk amallari asinxron (Promise), formati almashsa eski fayl o‘chadi', async () => {
    const png = (() => {
      const buffer = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(64),
      ]);
      return { buffer, mimetype: 'image/png', size: buffer.length };
    })();

    const saving = storage.save('d-2', 'car_9', 'front', jpeg());
    expect(saving).toBeInstanceOf(Promise);
    await saving;
    await storage.save('d-2', 'car_9', 'front', png);
    const res = mockRes();
    await storage.send('d-2', 'car_9', 'front', res);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/png');
    expect(fs.existsSync(join(relativeDir, 'd-2', 'car_9.jpg'))).toBe(false);
    // Yo'q faylni o'chirish xato tashlamaydi.
    await expect(storage.remove('d-2', 'yoq', 'both')).resolves.toBeUndefined();
  });
});
