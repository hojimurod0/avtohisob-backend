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
import { AppModule } from './app.module.js';
import { AppConfigService } from './config/app-config.service.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';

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
  const defaultAllowedOrigins = [
    'https://avto-diler-frontend.vercel.app',
    'https://api.avtodiller.uz',
    'http://localhost:3000',
    'http://localhost:5173',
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

      if (
        defaultAllowedOrigins.includes(origin) ||
        origin.endsWith('.vercel.app')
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

  // Swagger dokumentatsiyasini xavfsiz HTTP Basic Auth orqali himoyalash
  const swaggerUser = process.env.SWAGGER_USER || 'admin';
  const swaggerPassword = process.env.SWAGGER_PASSWORD || 'avtodiler2026';

  app.use((req: any, res: any, next: () => void) => {
    const rawPath = req.originalUrl || req.url || '';
    if (rawPath.startsWith('/api/docs')) {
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

      const credentials = Buffer.from(authHeader.split(' ')[1] || '', 'base64')
        .toString('utf-8')
        .split(':');

      const user = credentials[0];
      const pass = credentials[1];

      if (user === swaggerUser && pass === swaggerPassword) {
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

  logger.log(`Swagger API dokumentatsiyasi: ${baseUrl}/api/docs`);

  logger.log(`Health check monitoring endpointi: ${baseUrl}/health`);
}

await bootstrap();
