import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateCarListingDto } from './dto/create-car-listing.dto.js';
import { FilterCarListingDto } from './dto/filter-car-listing.dto.js';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../common/helpers/pagination.helper.js';

@Injectable()
export class CarListingService {
  constructor(private readonly prisma: PrismaService) {}

  async createListing(userId: string, dto: CreateCarListingDto) {
    // Check if user is associated with a dealer profile
    const dealer = await this.prisma.dealer.findUnique({
      where: { userId },
    });

    return this.prisma.carListing.create({
      data: {
        userId,
        dealerId: dealer ? dealer.id : null,
        brandId: dto.brandId,
        modelId: dto.modelId,
        title: dto.title,
        vin: dto.vin,
        year: dto.year,
        mileage: dto.mileage,
        price: dto.price,
        currency: dto.currency || 'USD',
        color: dto.color,
        fuelType: dto.fuelType,
        transmission: dto.transmission,
        driveType: dto.driveType || 'FWD',
        condition: dto.condition,
        city: dto.city,
        description: dto.description,
        features: dto.features || [],
        status: 'ACTIVE',
      },
      include: {
        brand: true,
        model: true,
        dealer: true,
      },
    });
  }

  async getListings(dto: FilterCarListingDto) {
    const { page, limit, skip } = parsePagination(dto);

    const where: any = {
      status: 'ACTIVE',
    };

    if (dto.brandId) where.brandId = dto.brandId;
    if (dto.modelId) where.modelId = dto.modelId;
    if (dto.fuelType) where.fuelType = dto.fuelType;
    if (dto.transmission) where.transmission = dto.transmission;
    if (dto.driveType) where.driveType = dto.driveType;
    if (dto.condition) where.condition = dto.condition;
    if (dto.dealerId) where.dealerId = dto.dealerId;

    if (dto.city) {
      where.city = { contains: dto.city, mode: 'insensitive' };
    }

    if (dto.minPrice !== undefined || dto.maxPrice !== undefined) {
      where.price = {};
      if (dto.minPrice !== undefined) where.price.gte = dto.minPrice;
      if (dto.maxPrice !== undefined) where.price.lte = dto.maxPrice;
    }

    if (dto.minYear !== undefined || dto.maxYear !== undefined) {
      where.year = {};
      if (dto.minYear !== undefined) where.year.gte = dto.minYear;
      if (dto.maxYear !== undefined) where.year.lte = dto.maxYear;
    }

    if (dto.search) {
      where.OR = [
        { title: { contains: dto.search, mode: 'insensitive' } },
        { description: { contains: dto.search, mode: 'insensitive' } },
      ];
    }

    let orderBy: any = { createdAt: 'desc' };
    if (dto.sort === 'price_asc') orderBy = { price: 'asc' };
    if (dto.sort === 'price_desc') orderBy = { price: 'desc' };
    if (dto.sort === 'mileage_asc') orderBy = { mileage: 'asc' };

    const [items, totalItems] = await Promise.all([
      this.prisma.carListing.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        include: {
          brand: true,
          model: true,
          dealer: {
            select: {
              id: true,
              name: true,
              slug: true,
              logo: true,
              verified: true,
              city: true,
            },
          },
          images: {
            orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }],
          },
        },
      }),
      this.prisma.carListing.count({ where }),
    ]);

    return buildPaginatedResult(items, totalItems, page, limit);
  }

  async getListingById(id: string) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id },
      include: {
        brand: true,
        model: true,
        dealer: true,
        user: {
          select: {
            id: true,
            phone: true,
            fullName: true,
            avatar: true,
          },
        },
        images: {
          orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }],
        },
        _count: {
          select: {
            favorites: true,
            inquiries: true,
          },
        },
      },
    });

    if (!listing) {
      throw new NotFoundException({
        code: 'LISTING_NOT_FOUND',
        message: 'car.listing_not_found',
      });
    }

    // Increment views count asynchronously
    await this.prisma.carListing.update({
      where: { id },
      data: { viewCount: { increment: 1 } },
    });

    return listing;
  }

  async addCarImages(
    userId: string,
    listingId: string,
    imageUrls: string[],
  ) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id: listingId },
    });

    if (!listing) {
      throw new NotFoundException({
        code: 'LISTING_NOT_FOUND',
        message: 'car.listing_not_found',
      });
    }

    if (listing.userId !== userId) {
      throw new ForbiddenException({
        code: 'NOT_OWNER',
        message: 'common.forbidden',
      });
    }

    const existingImagesCount = await this.prisma.carImage.count({
      where: { listingId },
    });

    const createData = imageUrls.map((url, idx) => ({
      listingId,
      url,
      isPrimary: existingImagesCount === 0 && idx === 0,
      order: existingImagesCount + idx,
    }));

    await this.prisma.carImage.createMany({
      data: createData,
    });

    return this.prisma.carImage.findMany({
      where: { listingId },
      orderBy: [{ isPrimary: 'desc' }, { order: 'asc' }],
    });
  }

  async deleteListing(userId: string, id: string, userRole?: string) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id },
    });

    if (!listing) {
      throw new NotFoundException({
        code: 'LISTING_NOT_FOUND',
        message: 'car.listing_not_found',
      });
    }

    if (listing.userId !== userId && userRole !== 'ADMIN') {
      throw new ForbiddenException({
        code: 'NOT_OWNER',
        message: 'common.forbidden',
      });
    }

    await this.prisma.carListing.delete({
      where: { id },
    });

    return { success: true };
  }
}
