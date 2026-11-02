import 'dotenv/config';
import { Logger, ValidationPipe } from '@nestjs/common';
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
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { validationExceptionFactory } from './common/pipes/validation-exception.factory.js';

/** Parolni solishtirish vaqtiga qarab taxmin qilib bo'lmasin. */
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(AppConfigService);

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

  // Proxy trust for HTTPS behind reverse proxy (Nginx / Cloudflare)
  app.set('trust proxy', 1);

  // CORS
  const configuredOrigins = configService.server.allowedOrigins;
  // Lokal ishlab chiqish manzillari faqat development rejimida ruxsat etiladi.
  const defaultAllowedOrigins = [
    'https://avto-diler-frontend.vercel.app',
    ...(configService.server.isProd
      ? []
      : [
          'http://localhost:3000',
          'http://localhost:5173',
          'http://localhost:5190',
        ]),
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

      // Vercel: faqat shu loyihaning domeni va uning preview'lari (istalgan *.vercel.app emas).
      if (
        defaultAllowedOrigins.includes(origin) ||
        /^https:\/\/avto-diler-frontend(-[a-z0-9-]+)?\.vercel\.app$/.test(
          origin,
        )
      ) {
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

  // Static files serving (/uploads/)
  const uploadsDir = join(process.cwd(), 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  app.useStaticAssets(uploadsDir, {
    prefix: '/uploads/',
  });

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

  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformInterceptor(reflector),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  // Swagger Documentation
  const port = configService.server.port;
  const isProd = configService.server.isProd;
  const appUrl = configService.server.appUrl;
  const localUrl = `http://localhost:${port}`;
  const baseUrl = isProd ? appUrl : localUrl;

  const config = new DocumentBuilder()
    .setTitle('Avto Diller API (v1)')
    .setDescription(
      'Avto Diller / Avtomobil savdosi va dilerlik markazlari uchun professional enterprise backend API hujjati.',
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
          'Basic realm="Avto Diller API Documentation"',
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
        'Basic realm="Avto Diller API Documentation"',
      );

      return res.status(401).send('Login yoki parol noto‘g‘ri');
    }

    return next();
  });

  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Avto Diller API Dokumentatsiyasi',
    swaggerOptions: {
      persistAuthorization: true,
      filter: true,
    },
  });

  await app.listen(port);

  logger.log(
    `Avto Diller backend muvaffaqiyatli ishga tushdi: ${baseUrl}/api/v1`,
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
