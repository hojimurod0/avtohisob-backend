import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateSaleDto } from '../../modules/sales/dto/create-sale.dto.js';
import { CreateLegacySaleDto } from '../../modules/sales/dto/create-legacy-sale.dto.js';
import { validationExceptionFactory } from './validation-exception.factory.js';

const messagesOf = async (cls: any, body: object) => {
  const errors = await validate(plainToInstance(cls, body) as object);
  return (validationExceptionFactory(errors).getResponse() as any)
    .message as string[];
};

describe('validationExceptionFactory', () => {
  it('jadval qatoriga "N-oy" nomini beradi va har maydonga bitta xabar qoldiradi', async () => {
    const messages = await messagesOf(CreateSaleDto, {
      car_id: 'c-1',
      buyer_name: 'Ali Valiyev',
      type: 'plan',
      sale_date: '2026-10-30',
      price: 1000,
      schedule: [
        { due_date: '2026-11-30', amount: 500 },
        { due_date: '2026-12-30' },
      ],
    });

    expect(messages).toEqual(['2-oy: Summa kiritilishi shart']);
  });

  it('ichki obyekt yo‘li ("car.", "sale.") xabarga qo‘shilmaydi', async () => {
    const messages = await messagesOf(CreateLegacySaleDto, {
      car: { model: 'Labo', year: 2020, plate: '01A123BC', price: 5000 },
      sale: {
        buyer_name: 'Ali',
        buyer_phone: '12345',
        sale_date: '2023-01-01',
        price: 5000,
        down_payment: 5000,
      },
    });

    expect(messages).toEqual([
      'Telefon raqami noto‘g‘ri (+998XXXXXXXXX formatida bo‘lishi kerak)',
    ]);
  });

  it('O-6: noma’lum sotuv turi rad etiladi, "PLAN" kichik harfga o‘tadi', async () => {
    const base = { car_id: 'c-1', buyer_name: 'Ali Valiyev', sale_date: '2026-10-30', price: 1000 };
    const bad = await messagesOf(CreateSaleDto, { ...base, type: 'nasiya' });
    expect(bad).toEqual(['Toʻlov turi cash yoki plan boʻlishi kerak']);
    expect(await messagesOf(CreateSaleDto, { ...base, type: ' PLAN ', schedule: [{ due_date: '2026-11-30', amount: 500 }, { due_date: '2026-12-30', amount: 500 }] })).toEqual([]);
  });
});
