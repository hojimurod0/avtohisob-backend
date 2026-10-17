import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class PromiseDateDto {
  @ApiPropertyOptional({
    example: '2026-10-25',
    description: 'Vaʼda sanasi (YYYY-MM-DD yoki null)',
  })
  @IsOptional()
  promise_date?: string | null;

  @ApiPropertyOptional({
    example: 'Oylik tushganda toʻlaydi',
    description: 'Vaʼda izohi',
  })
  @IsOptional()
  @IsString()
  promise_note?: string;
}
