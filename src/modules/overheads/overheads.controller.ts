import { OwnerOnly } from '../../common/decorators/staff-access.decorator.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CreateOverheadDto } from './dto/create-overhead.dto.js';
import { OverheadsService } from './overheads.service.js';

@ApiTags('Overheads (umumiy xarajatlar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@OwnerOnly()
@Controller('overheads')
export class OverheadsController {
  constructor(private readonly overheadsService: OverheadsService) {}

  @Get()
  @ApiOperation({
    summary: 'Umumiy xarajatlar roʻyxati (ijara, oylik, reklama...)',
  })
  async list(@CurrentDealershipId() dealershipId: string) {
    return this.overheadsService.list(dealershipId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Umumiy xarajat qoʻshish' })
  async create(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateOverheadDto,
  ) {
    return this.overheadsService.create(dealershipId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Umumiy xarajatni oʻchirish' })
  async remove(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.overheadsService.remove(dealershipId, id);
  }
}
