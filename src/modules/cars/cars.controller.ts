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
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CarsService } from './cars.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CurrentDealershipId } from '../../common/decorators/current-dealership.decorator.js';

@ApiTags('Cars (mashinalar & xarajatlar)')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth('JWT-auth')
@Controller()
export class CarsController {
  constructor(private readonly carsService: CarsService) {}

  @Get('cars')
  @ApiOperation({ summary: 'Mashinalar roʻyxati va qidiruv' })
  @ApiQuery({
    name: 'status',
    required: false,
    description: 'stock / sold / all',
  })
  @ApiQuery({
    name: 'q',
    required: false,
    description: 'Model, yil yoki davlat raqami',
  })
  async getCars(
    @CurrentDealershipId() dealershipId: number,
    @Query('status') status?: string,
    @Query('q') q?: string,
  ) {
    return this.carsService.getCars(dealershipId, status, q);
  }

  @Get('cars/:id')
  @ApiOperation({ summary: 'Bitta mashina maʼlumotlari' })
  async getCarById(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.carsService.getCarById(dealershipId, id);
  }

  @Post('cars')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Omborga yangi mashina qoʻshish' })
  async createCar(
    @CurrentDealershipId() dealershipId: number,
    @Body() dto: CreateCarDto,
  ) {
    return this.carsService.createCar(dealershipId, dto);
  }

  @Put('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani tahrirlash (faqat stock)' })
  async updateCar(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCarDto,
  ) {
    return this.carsService.updateCar(dealershipId, id, dto);
  }

  @Roles('owner')
  @Delete('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani oʻchirish (faqat stock va owner)' })
  async deleteCar(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.carsService.deleteCar(dealershipId, id);
  }

  @Get('cars/:id/expenses')
  @ApiOperation({ summary: 'Mashina xarajatlari' })
  async getExpenses(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) carId: number,
  ) {
    return this.carsService.getExpenses(dealershipId, carId);
  }

  @Post('cars/:id/expenses')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Mashinaga xarajat qoʻshish' })
  async addExpense(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) carId: number,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.carsService.addExpense(dealershipId, carId, dto);
  }

  @Delete('expenses/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xarajatni oʻchirish' })
  async deleteExpense(
    @CurrentDealershipId() dealershipId: number,
    @Param('id', ParseIntPipe) expenseId: number,
  ) {
    return this.carsService.deleteExpense(dealershipId, expenseId);
  }
}
