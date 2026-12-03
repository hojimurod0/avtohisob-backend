import { Controller, Get, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  HealthCheckService,
  HealthIndicatorService,
  MemoryHealthIndicator,
  PrismaHealthIndicator,
  type HealthCheckResult,
} from '@nestjs/terminus';
import type { Request, Response } from 'express';
import { statfs } from 'fs/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import { Public } from '../../common/decorators/public.decorator.js';
import { privateUploadDir } from '../../common/helpers/upload-paths.helper.js';
import { isInternalRequest } from './internal-request.js';

const MB = 1024 * 1024;

@ApiTags('Health monitoring')
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly prisma: PrismaService,
    private readonly memory: MemoryHealthIndicator,
    private readonly indicator: HealthIndicatorService,
  ) {}

  /** Rasmlar papkasi joylashgan diskdagi bo'sh joy. HEALTH_DISK_MIN_FREE_MB (standart 1024) dan kam bo'lsa — down. */
  async disk() {
    const session = this.indicator.check('disk');
    const dir = privateUploadDir();
    const minFreeMb = Number(process.env.HEALTH_DISK_MIN_FREE_MB) || 1024;
    try {
      const s = await statfs(dir);
      const freeMb = Math.floor((Number(s.bavail) * Number(s.bsize)) / MB);
      const totalMb = Math.floor((Number(s.blocks) * Number(s.bsize)) / MB);
      const data = {
        free_mb: freeMb,
        total_mb: totalMb,
        used_percent: totalMb
          ? Math.round(((totalMb - freeMb) / totalMb) * 1000) / 10
          : null,
        min_free_mb: minFreeMb,
      };
      return freeMb < minFreeMb ? session.down(data) : session.up(data);
    } catch (err) {
      return session.down({ message: (err as Error).message });
    }
  }

  /** Baza hajmi (ma'lumot uchun). */
  async databaseSize() {
    const session = this.indicator.check('database_size');
    try {
      const rows = await this.prisma.$queryRaw<
        { bytes: bigint }[]
      >`SELECT pg_database_size(current_database()) AS bytes`;
      return session.up({ mb: Math.round(Number(rows[0]?.bytes ?? 0) / MB) });
    } catch (err) {
      return session.down({ message: (err as Error).message });
    }
  }

  @Get()
  @Public()
  @HealthCheck()
  @ApiOperation({
    summary: 'Tizim holatini tekshirish (health check)',
    description:
      'Tashqaridan faqat {status}. Ichkaridan (localhost / xususiy tarmoq yoki X-Health-Token): ' +
      'PostgreSQL ulanishi va hajmi, xotira, rasmlar diskidagi bo‘sh joy.',
  })
  async check(@Req() req: Request, @Res() res: Response) {
    const internal = isInternalRequest(req);
    let result: HealthCheckResult;
    let code = 200;
    try {
      result = await this.health.check([
        () => this.prismaHealth.pingCheck('database', this.prisma),
        () => this.memory.checkHeap('memory_heap', 300 * MB),
        ...(internal
          ? [() => this.disk(), () => this.databaseSize()]
          : []),
      ]);
    } catch (err) {
      code = 503;
      const response = (err as { getResponse?: () => unknown }).getResponse?.();
      result = (response as HealthCheckResult) ?? {
        status: 'error',
        details: {},
      };
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(code).json(internal ? result : { status: result.status });
  }
}
