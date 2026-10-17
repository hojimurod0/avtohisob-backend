import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UsersService } from './users.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';

@ApiTags('Users (Xodimlar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('owner')
@ApiBearerAuth('JWT-auth')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Diler xodimlari roʻyxati (Faqat owner)' })
  async getUsers(@CurrentDealershipId() dealershipId: number) {
    return this.usersService.getUsers(dealershipId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Yangi xodim qoʻshish (Faqat owner)' })
  async createUser(
    @CurrentDealershipId() dealershipId: number,
    @Body() dto: CreateUserDto,
  ) {
    return this.usersService.createUser(dealershipId, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xodimni oʻchirish (Faqat owner)' })
  async deleteUser(
    @CurrentDealershipId() dealershipId: number,
    @CurrentUser('id') currentUserId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.usersService.deleteUser(dealershipId, id, currentUserId);
  }
}
