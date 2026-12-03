import 'dotenv/config';
import { ConsoleLogger, Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import * as fs from 'fs';
import { timingSafeEqual } from 'crypto';
import { AppModule } from './app.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { createRequestLogger } from './common/middleware/request-logger.middleware.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { validationExceptionFactory } from './common/pipes/validation-exception.factory.js';
import { parseTrustProxy } from './common/helpers/trust-proxy.helper.js';
import {
  overlapsPrivateUploads,
  privateUploadDir,
} from './common/helpers/upload-paths.helper.js';

/** Parolni solishtirish vaqtiga qarab taxmin qilib bo'lmasin. */
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function bootstrap() {
  // Loglar: production'da bir qatorli JSON (pm2/journald/Loki uchun qulay), aks holda oddiy matn.
  // LOG_FORMAT=json|text bilan majburlash mumkin.
  const logFormat = (
    process.env.LOG_FORMAT ||
    ((process.env.NODE_ENV || '').trim() === 'production' ? 'json' : 'text')
  )
    .trim()
    .toLowerCase();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger:
      logFormat === 'json'
        ? new ConsoleLogger({ json: true, colors: false })
        : undefined,
  });
  const logger = new Logger('Bootstrap');
  const configService = app.get(AppConfigService);

  // So'rov logi eng birinchi: id beriladi va javob (xato, 401/403/429 ham) yozilgach loglanadi.
  app.use(createRequestLogger());

  // Security & compression
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
    }),
  );

  app.use(compression());
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.enableShutdownHooks();

  // nginx orqasida mijozning haqiqiy IP'si (req.ip) X-Forwarded-For dan olinadi.
  // TRUST_PROXY — ishonchli proksilar soni (nginx: 1; Cloudflare + nginx: 2) yoki 'loopback' kabi ro'yxat.
  // Aks holda hamma so'rov 127.0.0.1 bo'lib, bir IP chegarasi hamma dilerlarga birdan ta'sir qiladi.
  app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

  // CORS
  const configuredOrigins = configService.server.allowedOrigins;
  // Lokal ishlab chiqish manzillari faqat development rejimida ruxsat etiladi.
  const defaultAllowedOrigins = configService.server.isProd
    ? []
    : [
        'http://localhost:3000',
        'http://localhost:5173',
        'http://localhost:5190',
      ];

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || configuredOrigins === '*') {
        return callback(null, true);
      }

      if (
        Array.isArray(configuredOrigins) &&
        configuredOrigins.includes(origin)
      ) {
        return callback(null, true);
      }

      // Boshqa domenlar ALLOWED_ORIGINS (vergul bilan) orqali beriladi.
      if (defaultAllowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(null, false);
    },

    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Accept-Language',
      'accept-language',
      'X-Requested-With',
      'Idempotency-Key',
      'idempotency-key',
      'X-Device-Token',
      'x-device-token',
    ],
  });

  // Static files serving (/uploads/) — maxfiy rasmlar papkasi bilan ustma-ust tushsa, ochiq tarqatilmaydi.
  const uploadsDir = join(process.cwd(), 'uploads');
  if (overlapsPrivateUploads(uploadsDir, privateUploadDir())) {
    logger.warn(
      "/uploads/ ochiq tarqatilmaydi: UPLOAD_DIR shu papkaga to'g'ri keladi (pasport rasmlari faqat API orqali beriladi)",
    );
  } else {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }

    app.useStaticAssets(uploadsDir, {
      prefix: '/uploads/',
      index: false,
      dotfiles: 'deny',
    });
  }

  // Global prefix with exclusions
  app.setGlobalPrefix('api/v1', {
    exclude: ['health', 'api/docs'],
  });

  // Validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      exceptionFactory: validationExceptionFactory,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Global Interceptors and Filters
  const reflector = app.get(Reflector);

  app.useGlobalInterceptors(new TransformInterceptor(reflector));

  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger Documentation
  const port = configService.server.port;
  const isProd = configService.server.isProd;
  const appUrl = configService.server.appUrl;
  const localUrl = `http://localhost:${port}`;
  const baseUrl = isProd ? appUrl : localUrl;

  const config = new DocumentBuilder()
    .setTitle('AvtoHisob API (v1)')
    .setDescription(
      'AvtoHisob / Avtomobil savdosi va dilerlik markazlari uchun professional enterprise backend API hujjati.',
    )
    .setVersion('1.0.0')
    .addServer(appUrl, 'Production server (HTTPS)')
    .addServer(localUrl, 'Local development server')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description:
          "JWT access tokenni kiriting (Bearer prefiksi avtomatik qo'shiladi)",
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

  const swaggerUser = process.env.SWAGGER_USER?.trim() || 'admin';
  const swaggerPassword = process.env.SWAGGER_PASSWORD?.trim() || '';
  const swaggerEnabled = !isProd || swaggerPassword.length >= 12;

  app.use((req: any, res: any, next: () => void) => {
    const rawPath = req.originalUrl || req.url || '';
    if (rawPath.startsWith('/api/docs')) {
      if (!swaggerEnabled) {
        return res.status(404).send('Not Found');
      }

      const authHeader = req.headers?.authorization;
      if (!authHeader || !authHeader.startsWith('Basic ')) {
        res.setHeader(
          'WWW-Authenticate',
          'Basic realm="AvtoHisob API Documentation"',
        );

        return res
          .status(401)
          .send('Swagger kirish uchun autentifikatsiya talab qilinadi');
      }

      const decoded = Buffer.from(
        authHeader.split(' ')[1] || '',
        'base64',
      ).toString('utf-8');
      const sep = decoded.indexOf(':');
      const user = sep >= 0 ? decoded.slice(0, sep) : decoded;
      const pass = sep >= 0 ? decoded.slice(sep + 1) : '';

      if (
        swaggerPassword &&
        safeEqual(user, swaggerUser) &&
        safeEqual(pass, swaggerPassword)
      ) {
        return next();
      }

      res.setHeader(
        'WWW-Authenticate',
        'Basic realm="AvtoHisob API Documentation"',
      );

      return res.status(401).send('Login yoki parol noto‘g‘ri');
    }

    return next();
  });

  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'AvtoHisob API Dokumentatsiyasi',
    swaggerOptions: {
      persistAuthorization: true,
      filter: true,
    },
  });

  // Production'da standart faqat 127.0.0.1 (nginx shu manzilga proxy qiladi): 4000 port tashqaridan ochiq bo'lsa
  // X-Forwarded-For soxtalashtirib IP bloklarini chetlab o'tish mumkin edi (S-4). `HOST` bilan o'zgartiriladi.
  await app.listen(port, configService.server.host);

  logger.log(
    `AvtoHisob backend muvaffaqiyatli ishga tushdi: ${baseUrl}/api/v1`,
  );

  if (swaggerEnabled) {
    logger.log(`Swagger API dokumentatsiyasi: ${baseUrl}/api/docs`);
  } else {
    logger.warn(
      'Swagger o‘chirilgan: SWAGGER_PASSWORD berilmagan (kamida 12 belgi)',
    );
  }

  logger.log(`Health check monitoring endpointi: ${baseUrl}/health`);
}

await bootstrap();
