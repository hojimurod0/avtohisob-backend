import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { normalizePhone } from '../../../common/helpers/format.helper.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class AdminLoginDto {
  @ApiProperty({ example: 'admin' })
  @IsString({ message: 'Login kiritilishi shart' })
  @IsNotEmpty({ message: 'Login kiritilishi shart' })
  @MaxLength(100, { message: 'Login juda uzun' })
  login!: string;

  @ApiProperty()
  @IsString({ message: 'Parol kiritilishi shart' })
  @IsNotEmpty({ message: 'Parol kiritilishi shart' })
  @MaxLength(200, { message: 'Parol juda uzun' })
  password!: string;
}

export const ADMIN_STATUS_FILTERS = ['active', 'blocked', 'expired'] as const;
export type AdminStatusFilter = (typeof ADMIN_STATUS_FILTERS)[number];

export class AdminListDealershipsDto {
  @ApiPropertyOptional({ description: 'Salon nomi, egasi yoki telefon bo\'yicha' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100, { message: 'Qidiruv matni 100 belgidan oshmasin' })
  search?: string;

  @ApiPropertyOptional({ enum: ADMIN_STATUS_FILTERS })
  @IsOptional()
  @Transform(({ value }) => (value === '' ? undefined : value))
  @IsIn(ADMIN_STATUS_FILTERS, { message: 'status: active, blocked yoki expired' })
  status?: AdminStatusFilter;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'page butun son boʻlishi kerak' })
  @Min(1, { message: 'page kamida 1' })
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit butun son boʻlishi kerak' })
  @Min(1, { message: 'limit kamida 1' })
  @Max(100, { message: 'limit 100 dan oshmasin' })
  limit?: number;
}

const PHONE_MESSAGE =
  'Telefon raqami +998 bilan boshlanishi va 9 ta raqamdan iborat boʻlishi kerak';
const PIN_MESSAGE = 'Parol aynan 4 xonali raqam (PIN) boʻlishi kerak';
const NAME_MESSAGE = 'Salon nomi 2 dan 120 gacha belgidan iborat boʻlishi kerak';
const OWNER_MESSAGE = 'Egasining ismi 120 belgidan oshmasin';
const MONTHS_MESSAGE = 'Oylar soni 1 dan 120 gacha butun son boʻlishi kerak';
const PRICE_MESSAGE = 'Narx 0 yoki undan katta butun son (dollar) boʻlishi kerak';

/** A-1: obuna muddati (oy) va shu muddat uchun kelishilgan umumiy narx ($, butun). */
export const SUBSCRIPTION_MAX_MONTHS = 120;
export const SUBSCRIPTION_MAX_PRICE = 10_000_000;

const DAYS_MESSAGE = 'Kunlar soni 1 dan 366 gacha butun son boʻlishi kerak';
const UNTIL_MESSAGE = 'until YYYY-MM-DD koʻrinishida boʻlishi kerak';

/**
 * Obuna muddati: aynan bittasi — `months` (1–120), `days` (sinov, 1–366) yoki `until` (qo'lda tugash sanasi).
 * "Aynan bittasi" qoidasi va sana tekshiruvi serviceda (`resolveSubscription`) — 400 VALIDATION_ERROR.
 */
class SubscriptionFields {
  @ApiPropertyOptional({ example: 12, minimum: 1, maximum: SUBSCRIPTION_MAX_MONTHS, description: 'Necha oy' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: MONTHS_MESSAGE })
  @Min(1, { message: MONTHS_MESSAGE })
  @Max(SUBSCRIPTION_MAX_MONTHS, { message: MONTHS_MESSAGE })
  months?: number;

  @ApiPropertyOptional({ example: 7, minimum: 1, maximum: 366, description: 'Sinov: necha kun (bepul 1 hafta = 7)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: DAYS_MESSAGE })
  @Min(1, { message: DAYS_MESSAGE })
  @Max(366, { message: DAYS_MESSAGE })
  days?: number;

  @ApiPropertyOptional({ example: '2027-03-31', description: 'Qo\'lda: obuna shu kun oxirigacha (Toshkent), bugundan keyin' })
  @IsOptional()
  @IsString({ message: UNTIL_MESSAGE })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: UNTIL_MESSAGE })
  until?: string;

  @ApiProperty({ example: 300, minimum: 0, description: 'Shu muddat uchun umumiy narx ($, butun son)' })
  @Type(() => Number)
  @IsInt({ message: PRICE_MESSAGE })
  @Min(0, { message: PRICE_MESSAGE })
  @Max(SUBSCRIPTION_MAX_PRICE, { message: 'Narx juda katta' })
  price!: number;
}

/** POST /admin/dealerships/:id/subscription — obunani uzaytirish. */
export class AdminExtendSubscriptionDto extends SubscriptionFields {}

export class AdminCreateDealershipDto extends SubscriptionFields {
  @ApiProperty({ example: 'Avto Lux' })
  @Transform(trim)
  @IsString({ message: 'Salon nomi kiritilishi shart' })
  @IsNotEmpty({ message: 'Salon nomi kiritilishi shart' })
  @Length(2, 120, { message: NAME_MESSAGE })
  dealership_name!: string;

  @ApiPropertyOptional({ example: 'Hojimurod' })
  @IsOptional()
  @Transform(trim)
  @IsString({ message: OWNER_MESSAGE })
  @MaxLength(120, { message: OWNER_MESSAGE })
  owner_name?: string;

  @ApiProperty({ example: '+998901234567' })
  @Transform(({ value }) =>
    typeof value === 'string' ? normalizePhone(value.trim()) : value,
  )
  @IsString({ message: 'Telefon raqam kiritilishi shart' })
  @IsNotEmpty({ message: 'Telefon raqam kiritilishi shart' })
  @Matches(/^\+998\d{9}$/, { message: PHONE_MESSAGE })
  phone!: string;

  @ApiProperty({ example: '4821', description: '4 xonali PIN' })
  @IsString({ message: PIN_MESSAGE })
  @Matches(/^\d{4}$/, { message: PIN_MESSAGE })
  password!: string;
}

export class AdminUpdateDealershipDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString({ message: NAME_MESSAGE })
  @Length(2, 120, { message: NAME_MESSAGE })
  dealership_name?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString({ message: OWNER_MESSAGE })
  @MaxLength(120, { message: OWNER_MESSAGE })
  owner_name?: string | null;

  @ApiPropertyOptional({ enum: ['active', 'blocked'] })
  @IsOptional()
  @IsIn(['active', 'blocked'], { message: 'status: active yoki blocked' })
  status?: 'active' | 'blocked';

  @ApiPropertyOptional({
    nullable: true,
    example: '2027-01-31',
    description: 'Obuna shu kun oxirigacha (Toshkent). null — cheklovsiz',
  })
  @ValidateIf((o: AdminUpdateDealershipDto) => o.paid_until !== null && o.paid_until !== undefined)
  @IsString({ message: 'paid_until YYYY-MM-DD koʻrinishida boʻlishi kerak' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'paid_until YYYY-MM-DD koʻrinishida boʻlishi kerak',
  })
  paid_until?: string | null;
}

export class AdminResetPasswordDto {
  @ApiProperty({ example: '1234' })
  @IsString({ message: PIN_MESSAGE })
  @Matches(/^\d{4}$/, { message: PIN_MESSAGE })
  password!: string;
}
