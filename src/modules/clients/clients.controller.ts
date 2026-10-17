import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ClientsService } from './clients.service.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

@ApiTags('Clients & Debtors (Mijozlar & Qarzdorlar)')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get('clients')
  @ApiOperation({
    summary: 'Barcha mijozlar roʻyxati (oxirgi faollik boʻyicha tartiblangan)',
  })
  async getClients(@CurrentDealershipId() dealershipId: number) {
    return this.clientsService.getClients(dealershipId);
  }

  @Get('debtors')
  @ApiOperation({
    summary: 'Qarzdorlar (kechikkanlar va bugun toʻlov kuni boʻlganlar)',
  })
  async getDebtors(@CurrentDealershipId() dealershipId: number) {
    return this.clientsService.getDebtors(dealershipId);
  }
}
