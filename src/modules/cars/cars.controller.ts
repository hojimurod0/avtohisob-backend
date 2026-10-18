import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CarsService } from './cars.service.js';
import { CreateCarDto } from './dto/create-car.dto.js';
import { UpdateCarDto } from './dto/update-car.dto.js';
import { CreateExpenseDto } from './dto/create-expense.dto.js';
import { GetCarsDto } from './dto/get-cars.dto.js';
import { PaginatedCarsResponseDto } from './dto/cars-response.dto.js';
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
  @ApiOperation({
    summary: 'Mashinalar roʻyxati va qidiruv (sahifalangan)',
    description: 'Barcha mashinalarni page va limit orqali sahifalab olish.',
  })
  @ApiOkResponse({
    type: PaginatedCarsResponseDto,
    description: 'Sahifalangan mashinalar roʻyxati',
  })
  async getCars(
    @CurrentDealershipId() dealershipId: string,
    @Query() query: GetCarsDto,
  ) {
    return this.carsService.getCars(dealershipId, query);
  }

  @Get('cars/:id')
  @ApiOperation({ summary: 'Bitta mashina maʼlumotlari' })
  async getCarById(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.carsService.getCarById(dealershipId, id);
  }

  @Post('cars')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Omborga yangi mashina qoʻshish' })
  async createCar(
    @CurrentDealershipId() dealershipId: string,
    @Body() dto: CreateCarDto,
  ) {
    return this.carsService.createCar(dealershipId, dto);
  }

  @Put('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani tahrirlash (faqat stock)' })
  async updateCar(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCarDto,
  ) {
    return this.carsService.updateCar(dealershipId, id, dto);
  }

  @Roles('owner')
  @Delete('cars/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mashinani oʻchirish (faqat stock va owner)' })
  async deleteCar(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') id: string,
  ) {
    return this.carsService.deleteCar(dealershipId, id);
  }

  @Get('cars/:id/expenses')
  @ApiOperation({ summary: 'Mashina xarajatlari' })
  async getExpenses(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') carId: string,
  ) {
    return this.carsService.getExpenses(dealershipId, carId);
  }

  @Post('cars/:id/expenses')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Mashinaga xarajat qoʻshish' })
  async addExpense(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') carId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.carsService.addExpense(dealershipId, carId, dto);
  }

  @Delete('expenses/:id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Xarajatni oʻchirish' })
  async deleteExpense(
    @CurrentDealershipId() dealershipId: string,
    @Param('id') expenseId: string,
  ) {
    return this.carsService.deleteExpense(dealershipId, expenseId);
  }
}
