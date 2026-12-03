import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { AppConfigService } from '../../config/app-config.service.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(configService: AppConfigService) {
    const { url, poolMax, statementTimeoutMs } = configService.database;
    const adapter = new PrismaPg({
      connectionString: url,
      max: poolMax,
      idleTimeoutMillis: 30_000,
      // Pul to'la bo'lsa so'rov cheksiz kutmasin: 10 soniyada xato (503 o'rniga 500) — logda ko'rinadi.
      connectionTimeoutMillis: 10_000,
      ...(statementTimeoutMs > 0 ? { statement_timeout: statementTimeoutMs } : {}),
    });

    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
