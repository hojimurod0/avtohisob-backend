import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { OwnerOnly } from '../../common/decorators/staff-access.decorator.js';
import { StaffService } from './staff.service.js';
import {
  CreateStaffDto,
  ResetStaffPinDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';

/** Profil → "Xodimlar": faqat salon egasi (xodim tokeni bilan 403 FORBIDDEN_FOR_STAFF). */
@ApiTags('Staff')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@OwnerOnly()
@Controller('staff')
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get()
  @ApiOperation({ summary: 'Xodimlar roʻyxati (faqat egasi)' })
  list(@CurrentDealershipId() dealershipId: string) {
    return this.staffService.list(dealershipId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Xodim qoʻshish: ism, telefon, 4 xonali PIN, lavozim' })
  create(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateStaffDto,
  ) {
    return this.staffService.create(dealershipId, dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Ism / lavozim / bloklash (is_active)' })
  update(
    @CurrentDealershipId() dealershipId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateStaffDto,
  ) {
    return this.staffService.update(dealershipId, id, dto);
  }

  @Post(':id/reset-pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xodim PIN’ini tiklash (sessiyalari yopiladi)' })
  resetPin(
    @CurrentDealershipId() dealershipId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetStaffPinDto,
  ) {
    return this.staffService.resetPin(dealershipId, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Xodimni oʻchirish (tarixdagi ismi saqlanadi)' })
  remove(
    @CurrentDealershipId() dealershipId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.staffService.remove(dealershipId, id);
  }
}
