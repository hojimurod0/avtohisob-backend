import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateDealerDto } from './dto/create-dealer.dto.js';
import { generateSlug } from '../../common/helpers/slug.helper.js';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../common/helpers/pagination.helper.js';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

@Injectable()
export class DealerService {
  constructor(private readonly prisma: PrismaService) {}

  async createProfile(userId: string, dto: CreateDealerDto) {
    const existing = await this.prisma.dealer.findUnique({
      where: { userId },
    });

    if (existing) {
      throw new ConflictException({
        code: 'DEALER_EXISTS',
        message: 'Ushbu akkauntda allaqachon diler profili mavjud',
      });
    }

    let slug = generateSlug(dto.name);
    const slugExists = await this.prisma.dealer.findUnique({
      where: { slug },
    });

    if (slugExists) {
      slug = `${slug}-${Date.now().toString().slice(-4)}`;
    }

    // Ensure user role is updated to DEALER
    await this.prisma.user.update({
      where: { id: userId },
      data: { role: 'DEALER' },
    });

    return this.prisma.dealer.create({
      data: {
        userId,
        name: dto.name,
        slug,
        description: dto.description,
        phone: dto.phone,
        email: dto.email,
        website: dto.website,
        city: dto.city,
        address: dto.address,
        latitude: dto.latitude,
        longitude: dto.longitude,
        logo: dto.logo,
        banner: dto.banner,
      },
    });
  }

  async getMyProfile(userId: string) {
    const dealer = await this.prisma.dealer.findUnique({
      where: { userId },
      include: {
        _count: {
          select: {
            listings: true,
            reviews: true,
          },
        },
      },
    });

    if (!dealer) {
      throw new NotFoundException({
        code: 'DEALER_NOT_FOUND',
        message: 'dealer.not_found',
      });
    }

    return dealer;
  }

  async getAllDealers(query?: PaginationQueryDto & { city?: string }) {
    const { page, limit, skip } = parsePagination(query);

    const where: any = {};
    if (query?.city) {
      where.city = { contains: query.city, mode: 'insensitive' };
    }

    const [items, totalItems] = await Promise.all([
      this.prisma.dealer.findMany({
        where,
        skip,
        take: limit,
        include: {
          _count: {
            select: {
              listings: { where: { status: 'ACTIVE' } },
              reviews: true,
            },
          },
        },
        orderBy: [{ verified: 'desc' }, { rating: 'desc' }],
      }),
      this.prisma.dealer.count({ where }),
    ]);

    return buildPaginatedResult(items, totalItems, page, limit);
  }

  async getDealerBySlug(slug: string) {
    const dealer = await this.prisma.dealer.findFirst({
      where: {
        OR: [{ slug }, { id: slug }],
      },
      include: {
        listings: {
          where: { status: 'ACTIVE' },
          include: {
            brand: true,
            model: true,
            images: { where: { isPrimary: true }, take: 1 },
          },
          orderBy: { createdAt: 'desc' },
          take: 12,
        },
        reviews: {
          include: {
            user: { select: { id: true, fullName: true, avatar: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        _count: {
          select: { listings: true, reviews: true },
        },
      },
    });

    if (!dealer) {
      throw new NotFoundException({
        code: 'DEALER_NOT_FOUND',
        message: 'dealer.not_found',
      });
    }

    return dealer;
  }

  async verifyDealer(dealerId: string, verified: boolean) {
    return this.prisma.dealer.update({
      where: { id: dealerId },
      data: { verified },
    });
  }
}
