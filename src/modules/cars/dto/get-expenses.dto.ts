import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import { BULK_EXPENSES_MAX_CARS } from '../cars-expenses.js';

/** GET /expenses?car_ids=a,b,c — bir nechta mashina xarajatlari bitta so'rovda. */
export class GetExpensesDto {
  @ApiProperty({
    example: '1f0c…,9a2b…',
    description: `Vergul bilan ajratilgan mashina id lari (koʻpi bilan ${BULK_EXPENSES_MAX_CARS} ta)`,
  })
  @IsString()
  // UUID 36 belgi + vergul.
  @MaxLength(BULK_EXPENSES_MAX_CARS * 37, {
    message: `Koʻpi bilan ${BULK_EXPENSES_MAX_CARS} ta mashina`,
  })
  car_ids!: string;
}
