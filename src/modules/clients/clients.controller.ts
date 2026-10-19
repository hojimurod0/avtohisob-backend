import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ClientsService } from './clients.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import {
  ClientItemResponseDto,
  DebtorsResponseDto,
} from './dto/clients-response.dto.js';

@ApiTags('Clients & Debtors (mijozlar & qarzdorlar)')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get('clients')
  @ApiOperation({
    summary: 'Barcha mijozlar roʻyxati (oxirgi faollik boʻyicha tartiblangan)',
    description:
      'Dilerning barcha faol va yopilgan shartnomalari boʻyicha mijozlar roʻyxati.',
  })
  @ApiOkResponse({
    type: [ClientItemResponseDto],
    description: 'Mijozlar roʻyxati',
  })
  async getClients(@CurrentDealershipId() dealershipId: string) {
    return this.clientsService.getClients(dealershipId);
  }

  @Get('debtors')
  @ApiOperation({
    summary: 'Qarzdorlar (kechikkanlar va bugun toʻlov kuni boʻlganlar)',
    description:
      'Kechikkan toʻlovlar (overdue) va bugun toʻlashi kerak boʻlgan mijozlar (due_today).',
  })
  @ApiOkResponse({
    type: DebtorsResponseDto,
    description: 'Qarzdorlar maʼlumoti va hisob-kitobi',
  })
  async getDebtors(@CurrentDealershipId() dealershipId: string) {
    return this.clientsService.getDebtors(dealershipId);
  }
}
