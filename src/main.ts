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
        description: 'JWT access tokenni kiriting (Bearer prefiksi avtomatik qo\'shiladi)',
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

        return res.status(401).send('Swagger kirish uchun autentifikatsiya talab qilinadi');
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
    customCss: `
      .swagger-ui .try-out {
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
      }
      .swagger-ui .btn-swagger-reset {
        border: 1px solid #4990e2 !important;
        color: #4990e2 !important;
        background-color: transparent !important;
        font-family: sans-serif !important;
        font-weight: 700 !important;
        font-size: 13px !important;
        padding: 4px 18px !important;
        border-radius: 4px !important;
        transition: all 0.2s ease-in-out !important;
        cursor: pointer !important;
        line-height: normal !important;
        box-shadow: none !important;
      }
      .swagger-ui .btn-swagger-reset:hover {
        background-color: #4990e2 !important;
        color: #ffffff !important;
        box-shadow: 0 2px 5px rgba(73, 144, 226, 0.3) !important;
      }
      .swagger-ui .btn-swagger-reset:active {
        transform: scale(0.96) !important;
      }
    `,
    customJsStr: `
      (function() {
        function attachResetButtons() {
          var tryOuts = document.querySelectorAll('.swagger-ui .try-out');
          tryOuts.forEach(function(container) {
            var cancelBtn = container.querySelector('button.cancel, .try-out__btn.cancel');
            if (!cancelBtn) {
              var btns = container.querySelectorAll('button');
              btns.forEach(function(b) {
                if (b.textContent && b.textContent.trim().toLowerCase() === 'cancel') {
                  cancelBtn = b;
                }
              });
            }

            if (cancelBtn) {
              if (!container.querySelector('.btn-swagger-reset')) {
                var resetBtn = document.createElement('button');
                resetBtn.type = 'button';
                resetBtn.className = 'btn btn-swagger-reset';
                resetBtn.textContent = 'Reset';
                resetBtn.title = 'Parametrlarni va natijani tozalash (Reset)';
                cancelBtn.insertAdjacentElement('afterend', resetBtn);
              }
            } else {
              var existingReset = container.querySelector('.btn-swagger-reset');
              if (existingReset) {
                existingReset.remove();
              }
            }
          });
        }

        document.addEventListener('click', function(e) {
          var resetBtn = e.target.closest('.btn-swagger-reset');
          if (!resetBtn) return;
          e.preventDefault();
          e.stopPropagation();

          var opblock = resetBtn.closest('.opblock');
          if (!opblock) return;

          // 1. Javob maydoni (Responses, Curl, Server response) ni tozalash
          var clearBtn = opblock.querySelector('.responses-wrapper .btn-clear, .btn.btn-clear');
          if (clearBtn) {
            clearBtn.click();
          }

          // 2. Kiritilgan input va textarea maydonlarini tozalash / boshlang'ich qiymatga qaytarish
          var inputs = opblock.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]), textarea');
          inputs.forEach(function(input) {
            var defVal = input.getAttribute('data-default-value') || input.defaultValue || '';
            var setter = Object.getOwnPropertyDescriptor(
              input.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype,
              'value'
            );
            if (setter && setter.set) {
              setter.set.call(input, defVal);
            } else {
              input.value = defVal;
            }
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
          });

          // 3. Select maydonlarini boshlang'ich tanlovga qaytarish
          var selects = opblock.querySelectorAll('select');
          selects.forEach(function(select) {
            if (select.options.length > 0) {
              select.selectedIndex = 0;
              select.dispatchEvent(new Event('change', { bubbles: true }));
            }
          });

          // 4. Cancel bosib, 60ms dan so'ng Try it out ni qayta yoqish orqali Swagger UI holatini to'liq yangilash
          var cancelBtn = opblock.querySelector('button.cancel, .try-out__btn.cancel');
          if (cancelBtn) {
            cancelBtn.click();
            setTimeout(function() {
              var tryOutBtn = opblock.querySelector('.try-out button, .try-out__btn');
              if (tryOutBtn && !tryOutBtn.classList.contains('cancel')) {
                tryOutBtn.click();
              }
            }, 60);
          }
        });

        // Swagger UI DOM o'zgarishlarini kuzatuvchi MutationObserver
        var observer = new MutationObserver(function() {
          attachResetButtons();
        });

        function initObserver() {
          var target = document.getElementById('swagger-ui');
          if (target) {
            observer.observe(target, { childList: true, subtree: true });
            attachResetButtons();
          } else {
            setTimeout(initObserver, 200);
          }
        }

        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', initObserver);
        } else {
          initObserver();
        }
      })();
    `,
  });

  await app.listen(port);

  logger.log(
    `Avto Diller backend muvaffaqiyatli ishga tushdi: ${baseUrl}/api/v1`,
  );

  logger.log(`Swagger API dokumentatsiyasi: ${baseUrl}/api/docs`);

  logger.log(`Health check monitoring endpointi: ${baseUrl}/health`);
}

await bootstrap();
