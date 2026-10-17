import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BrandService } from './brand.service.js';
import { CreateBrandDto } from './dto/create-brand.dto.js';
import { CreateModelDto } from './dto/create-model.dto.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { ResponseMessage } from '../../common/decorators/response-message.decorator.js';

@ApiTags('Car Brands & Models (Katalog)')
@Controller('brands')
export class BrandController {
  constructor(private readonly brandService: BrandService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Barcha avtomobil markalari roʻyxati',
    description: 'Chevrolet, BYD, Toyota, Kia, Hyundai va boshqalar.',
  })
  async getAllBrands() {
    return this.brandService.getAllBrands();
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Bitta marka maʼlumotlari va modellari',
  })
  async getBrandById(@Param('id') id: string) {
    return this.brandService.getBrandById(id);
  }

  @Public()
  @Get(':brandId/models')
  @ApiOperation({
    summary: 'Tanlangan markaning modellari roʻyxati',
  })
  async getModelsByBrand(@Param('brandId') brandId: string) {
    return this.brandService.getModelsByBrand(brandId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth('JWT-auth')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Yangi marka qoʻshish (Faqat ADMIN)',
  })
  @ResponseMessage('common.created_success')
  async createBrand(@Body() dto: CreateBrandDto) {
    return this.brandService.createBrand(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @ApiBearerAuth('JWT-auth')
  @Post(':brandId/models')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Markaga yangi model qoʻshish (Faqat ADMIN)',
  })
  @ResponseMessage('common.created_success')
  async createModel(
    @Param('brandId') brandId: string,
    @Body() dto: CreateModelDto,
  ) {
    return this.brandService.createModel(brandId, dto);
  }
}
