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

  // CORS
  const allowedOrigins = configService.server.allowedOrigins;

  app.enableCors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: allowedOrigins !== '*',
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Accept',
      'Accept-Language',
      'accept-language',
      'X-Requested-With',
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
        description: 'JWT tokenni kiriting (masalan: Bearer <access_token>)',
        in: 'header',
      },
      'JWT-auth',
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'Authorization',
        description: 'JWT tokenni kiriting (masalan: Bearer <access_token>)',
        in: 'header',
      },
      'JWT',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);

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
