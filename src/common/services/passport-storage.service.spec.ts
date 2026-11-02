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

  it('nisbiy UPLOAD_DIR da ham sendFile ga absolute yo‘l beradi', () => {
    storage.save('d-1', 'car_1', 'front', jpeg());
    const res = mockRes();

    storage.send('d-1', 'car_1', 'front', res);

    const sent = res.sendFile.mock.calls[0][0] as string;
    expect(isAbsolute(sent)).toBe(true);
    expect(sent.endsWith('car_1.jpg')).toBe(true);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'image/jpeg');
  });

  it('old va orqa tomonlar bir-birini almashtirmaydi', () => {
    storage.save('d-1', 's-1', 'front', jpeg());
    storage.save('d-1', 's-1', 'back', jpeg());
    storage.remove('d-1', 's-1', 'front');

    expect(() => storage.send('d-1', 's-1', 'front', mockRes())).toThrow(
      NotFoundException,
    );
    expect(() => storage.send('d-1', 's-1', 'back', mockRes())).not.toThrow();
  });
});
