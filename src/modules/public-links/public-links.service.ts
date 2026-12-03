import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { SaleSummaryService } from '../../common/services/sale-summary.service.js';
import { getTashkentToday } from '../../common/helpers/tashkent-date.helper.js';
import { dealershipAccessError } from '../auth/dealership-access.js';
import {
  formatPublicSale,
  generatePublicToken,
  isWellFormedPublicToken,
} from './public-sale.format.js';

function saleNotFound() {
  return new NotFoundException({
    code: 'SALE_NOT_FOUND',
    message: 'Maʼlumot topilmadi',
  });
}

function linkNotFound() {
  return new NotFoundException({
    code: 'PUBLIC_LINK_NOT_FOUND',
    message: 'Havola topilmadi yoki bekor qilingan',
  });
}

/** F3: mijozga ochiq (login'siz) qarz havolasi — yaratish, bekor qilish, ko'rish. */
@Injectable()
export class PublicLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly summaryService: SaleSummaryService,
  ) {}

  private linkOf(token: string, at: Date | null) {
    return { token, created_at: at ? at.toISOString() : null };
  }

  /** Bor bo'lsa — o'sha token, yo'q bo'lsa — yangisi (parallel so'rovlarda ham bitta token). */
  async createOrGet(dealershipId: string, saleId: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
      select: { id: true, status: true, publicToken: true, publicTokenAt: true },
    });
    if (!sale) throw saleNotFound();
    if (sale.status === 'CANCELLED') {
      throw new ConflictException({
        code: 'SALE_CANCELLED',
        message: 'Bekor qilingan sotuv uchun havola yaratib boʻlmaydi',
      });
    }
    if (sale.publicToken) return this.linkOf(sale.publicToken, sale.publicTokenAt);

    await this.prisma.sale.updateMany({
      where: {
        id: saleId,
        dealershipId,
        publicToken: null,
        status: { not: 'CANCELLED' },
      },
      data: { publicToken: generatePublicToken(), publicTokenAt: new Date() },
    });
    const fresh = await this.prisma.sale.findFirst({
      where: { id: saleId, dealershipId },
      select: { publicToken: true, publicTokenAt: true },
    });
    if (!fresh?.publicToken) throw saleNotFound();
    return this.linkOf(fresh.publicToken, fresh.publicTokenAt);
  }

  /** Havolani bekor qilish: eski token darhol 404. Qayta yaratilsa — yangi token. */
  async revoke(dealershipId: string, saleId: string) {
    const res = await this.prisma.sale.updateMany({
      where: { id: saleId, dealershipId },
      data: { publicToken: null, publicTokenAt: null },
    });
    if (res.count === 0) throw saleNotFound();
    return { ok: true };
  }

  /** Ochiq ko'rinish: noma'lum/bekor qilingan token, bekor qilingan sotuv, bloklangan salon → 404. */
  async getPublic(token: string) {
    if (!isWellFormedPublicToken(token)) throw linkNotFound();
    const sale = await this.prisma.sale.findUnique({
      where: { publicToken: token },
      include: {
        car: { select: { model: true, year: true } },
        dealership: {
          select: { name: true, isActive: true, status: true, paidUntil: true },
        },
        schedules: { orderBy: { number: 'asc' } },
        payments: true,
      },
    });
    if (
      !sale ||
      sale.status === 'CANCELLED' ||
      !sale.dealership.isActive ||
      dealershipAccessError(sale.dealership)
    ) {
      throw linkNotFound();
    }
    const summary = this.summaryService.calculateSaleSummary(
      sale,
      sale.payments,
      getTashkentToday(),
    );
    return formatPublicSale(sale, summary);
  }
}
