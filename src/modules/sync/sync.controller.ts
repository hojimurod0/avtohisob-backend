import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { SyncImportDto } from './dto/sync-import.dto.js';
import { SyncService } from './sync.service.js';

@ApiTags('Sync')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post('import')
  @ApiOperation({
    summary: 'Lokal SQLite bazadan serverga maʼlumotlarni koʻchirish (import)',
  })
  @ApiResponse({
    status: 201,
    description: 'Server ID xaritasi (id_map) qaytarildi',
  })
  async importData(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: SyncImportDto,
  ) {
    return this.syncService.importLocalData(dealershipId, dto);
  }
}
