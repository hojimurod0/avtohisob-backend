import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';

@Injectable()
export class ReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async createReview(userId: string, dto: CreateReviewDto) {
    const dealer = await this.prisma.dealer.findUnique({
      where: { id: dto.dealerId },
    });

    if (!dealer) {
      throw new NotFoundException({
        code: 'DEALER_NOT_FOUND',
        message: 'dealer.not_found',
      });
    }

    if (dealer.userId === userId) {
      throw new ConflictException({
        code: 'CANNOT_REVIEW_SELF',
        message: 'Oʻz dilerlik profilingizga sharh qoldira olmaysiz',
      });
    }

    const review = await this.prisma.review.create({
      data: {
        userId,
        dealerId: dto.dealerId,
        rating: dto.rating,
        comment: dto.comment,
      },
      include: {
        user: {
          select: { id: true, fullName: true, avatar: true },
        },
      },
    });

    // Recalculate dealer average rating
    const aggregates = await this.prisma.review.aggregate({
      where: { dealerId: dto.dealerId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    await this.prisma.dealer.update({
      where: { id: dto.dealerId },
      data: {
        rating: aggregates._avg.rating || 0,
        reviewCount: aggregates._count.rating || 0,
      },
    });

    return review;
  }

  async getDealerReviews(dealerId: string) {
    return this.prisma.review.findMany({
      where: { dealerId },
      include: {
        user: {
          select: { id: true, fullName: true, avatar: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}
