import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateReviewDto {
  @ApiProperty({ example: 'dealer-uuid', description: 'Diler ID si' })
  @IsNotEmpty({ message: 'Diler koʻrsatilishi shart' })
  @IsString()
  dealerId!: string;

  @ApiProperty({
    example: 5,
    minimum: 1,
    maximum: 5,
    description: 'Baho (1 dan 5 gacha)',
  })
  @IsNotEmpty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiProperty({
    example: 'Xizmat koʻrsatish aʼlo darajada, mashinani tez rasmiylashtirib berishdi.',
    description: 'Sharh matni',
  })
  @IsNotEmpty({ message: 'Sharh matni kiritilishi shart' })
  @IsString()
  comment!: string;
}
