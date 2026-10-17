import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UpdateFcmTokenDto } from './dto/update-fcm-token.dto.js';

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfile(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        phone: true,
        email: true,
        fullName: true,
        avatar: true,
        role: true,
        status: true,
        createdAt: true,
        dealerProfile: true,
        _count: {
          select: {
            listings: true,
            favorites: true,
            inquiries: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'auth.user_not_found',
      });
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    return this.prisma.user.update({
      where: { id: userId },
      data: dto,
      select: {
        id: true,
        phone: true,
        email: true,
        fullName: true,
        avatar: true,
        role: true,
        status: true,
      },
    });
  }

  async updateAvatar(userId: string, avatarUrl: string) {
    return this.prisma.user.update({
      where: { id: userId },
      data: { avatar: avatarUrl },
      select: {
        id: true,
        avatar: true,
      },
    });
  }

  async updateFcmToken(userId: string, dto: UpdateFcmTokenDto) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { fcmToken: dto.fcmToken },
    });
    return { success: true };
  }

  async getFavorites(userId: string) {
    const favorites = await this.prisma.favoriteCar.findMany({
      where: { userId },
      include: {
        listing: {
          include: {
            brand: true,
            model: true,
            images: {
              where: { isPrimary: true },
              take: 1,
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return favorites.map((f) => f.listing);
  }

  async addFavorite(userId: string, listingId: string) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id: listingId },
    });

    if (!listing) {
      throw new NotFoundException({
        code: 'LISTING_NOT_FOUND',
        message: 'car.listing_not_found',
      });
    }

    try {
      await this.prisma.favoriteCar.create({
        data: {
          userId,
          listingId,
        },
      });
    } catch {
      // Already favorited
    }

    return { success: true };
  }

  async removeFavorite(userId: string, listingId: string) {
    await this.prisma.favoriteCar.deleteMany({
      where: {
        userId,
        listingId,
      },
    });

    return { success: true };
  }

  async deleteAccount(userId: string) {
    await this.prisma.user.delete({
      where: { id: userId },
    });

    return { success: true };
  }
}
