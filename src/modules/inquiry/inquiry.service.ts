import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { CreateInquiryDto } from './dto/create-inquiry.dto.js';
import { UpdateInquiryStatusDto } from './dto/update-inquiry-status.dto.js';

@Injectable()
export class InquiryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly firebase: FirebaseService,
  ) {}

  async createInquiry(userId: string | null, dto: CreateInquiryDto) {
    const listing = await this.prisma.carListing.findUnique({
      where: { id: dto.listingId },
      include: {
        user: true,
        dealer: true,
      },
    });

    if (!listing) {
      throw new NotFoundException({
        code: 'LISTING_NOT_FOUND',
        message: 'car.listing_not_found',
      });
    }

    const inquiry = await this.prisma.inquiry.create({
      data: {
        listingId: dto.listingId,
        userId: userId || null,
        name: dto.name,
        phone: dto.phone,
        message: dto.message,
        type: dto.type || 'GENERAL',
        testDriveDate: dto.testDriveDate ? new Date(dto.testDriveDate) : null,
      },
    });

    // Notify dealer / seller via FCM push notification if available
    const sellerFcmToken = listing.user.fcmToken;
    if (sellerFcmToken) {
      await this.firebase.sendPushNotification(
        sellerFcmToken,
        'Yangi xaridor soʻrovi!',
        `${dto.name} sizning "${listing.title}" avtomobilingizga qiziqish bildirdi.`,
        { listingId: listing.id, inquiryId: inquiry.id },
      );
    }

    return inquiry;
  }

  async getMyInquiries(userId: string) {
    // Return inquiries for cars owned by this user/dealer
    return this.prisma.inquiry.findMany({
      where: {
        listing: {
          userId,
        },
      },
      include: {
        listing: {
          select: {
            id: true,
            title: true,
            price: true,
            currency: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateStatus(
    userId: string,
    inquiryId: string,
    dto: UpdateInquiryStatusDto,
  ) {
    const inquiry = await this.prisma.inquiry.findUnique({
      where: { id: inquiryId },
      include: {
        listing: true,
      },
    });

    if (!inquiry) {
      throw new NotFoundException({
        code: 'INQUIRY_NOT_FOUND',
        message: 'Soʻrov topilmadi',
      });
    }

    if (inquiry.listing.userId !== userId) {
      throw new ForbiddenException({
        code: 'NOT_OWNER',
        message: 'common.forbidden',
      });
    }

    return this.prisma.inquiry.update({
      where: { id: inquiryId },
      data: { status: dto.status },
    });
  }
}
