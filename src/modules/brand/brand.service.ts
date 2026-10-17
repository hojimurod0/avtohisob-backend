import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBrandDto } from './dto/create-brand.dto.js';
import { CreateModelDto } from './dto/create-model.dto.js';
import { generateSlug } from '../../common/helpers/slug.helper.js';

@Injectable()
export class BrandService {
  constructor(private readonly prisma: PrismaService) {}

  async getAllBrands() {
    return this.prisma.carBrand.findMany({
      include: {
        _count: {
          select: {
            models: true,
            listings: { where: { status: 'ACTIVE' } },
          },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async getBrandById(id: string) {
    const brand = await this.prisma.carBrand.findUnique({
      where: { id },
      include: {
        models: {
          include: {
            _count: {
              select: { listings: { where: { status: 'ACTIVE' } } },
            },
          },
          orderBy: { name: 'asc' },
        },
      },
    });

    if (!brand) {
      throw new NotFoundException({
        code: 'BRAND_NOT_FOUND',
        message: 'Marka topilmadi',
      });
    }

    return brand;
  }

  async getModelsByBrand(brandId: string) {
    return this.prisma.carModel.findMany({
      where: { brandId },
      include: {
        _count: {
          select: { listings: { where: { status: 'ACTIVE' } } },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createBrand(dto: CreateBrandDto) {
    const slug = generateSlug(dto.name);

    const exists = await this.prisma.carBrand.findFirst({
      where: {
        OR: [{ name: dto.name }, { slug }],
      },
    });

    if (exists) {
      throw new ConflictException({
        code: 'BRAND_ALREADY_EXISTS',
        message: 'Bu marka nomi allaqachon mavjud',
      });
    }

    return this.prisma.carBrand.create({
      data: {
        name: dto.name,
        slug,
        logo: dto.logo,
      },
    });
  }

  async createModel(brandId: string, dto: CreateModelDto) {
    await this.getBrandById(brandId);

    const slug = generateSlug(dto.name);

    const exists = await this.prisma.carModel.findUnique({
      where: {
        brandId_slug: { brandId, slug },
      },
    });

    if (exists) {
      throw new ConflictException({
        code: 'MODEL_ALREADY_EXISTS',
        message: 'Bu model allaqachon ushbu markada mavjud',
      });
    }

    return this.prisma.carModel.create({
      data: {
        brandId,
        name: dto.name,
        slug,
        bodyType: dto.bodyType || 'SEDAN',
      },
    });
  }
}
