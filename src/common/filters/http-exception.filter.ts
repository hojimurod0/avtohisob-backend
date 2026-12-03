import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { mapPrismaError } from './prisma-error.mapper.js';
import {
  safeErrorStack,
  safeLogPath,
} from '../helpers/log-redact.helper.js';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode = 'INTERNAL_SERVER_ERROR';
    let message = 'Serverda ichki xatolik yuz berdi';
    let errors: unknown = null;
    let retryAfter: number | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        errorCode = exception.name.toUpperCase();
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const resp = exceptionResponse as {
          code?: string;
          message?: unknown;
          errors?: unknown;
          retry_after?: unknown;
        };
        errorCode = resp.code || exception.name.toUpperCase();

        if (Array.isArray(resp.message)) {
          message = 'Validatsiya xatoligi';
          errors = resp.message;
        } else if (typeof resp.message === 'string') {
          message = resp.message;
        }

        if (resp.errors) {
          errors = resp.errors;
        }

        if (typeof resp.retry_after === 'number' && resp.retry_after > 0) {
          retryAfter = Math.ceil(resp.retry_after);
        }
      }

      // Multer / express inglizcha xabar beradi — foydalanuvchiga tushunarli qilamiz.
      if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
        errorCode = 'PAYLOAD_TOO_LARGE';
        message =
          'Yuborilgan maʼlumot juda katta (pasport rasmi 8 MB dan kichik boʻlishi kerak)';
      }
    } else if (mapPrismaError(exception)) {
      const mapped = mapPrismaError(exception)!;
      status = mapped.status;
      errorCode = mapped.code;
      message = mapped.message;
      this.logger.warn(
        `[${request.id ?? '-'}] Prisma ${(exception as { code?: string }).code} on ${request.method} ${safeLogPath(request.originalUrl || request.url)}`,
      );
    } else {
      // Xato matni va stack tozalanadi: Prisma xatolarida so'rov argumentlari (pasport, telefon) bo'ladi.
      this.logger.error(
        `[${request.id ?? '-'}] Unhandled Exception on ${request.method} ${safeLogPath(request.originalUrl || request.url)}`,
        safeErrorStack(exception) ?? 'unknown error',
      );
    }

    // 429 blok: klient shuncha soniya kutib qayta urinadi (throttler o'zi ham shu sarlavhani qo'yadi).
    if (retryAfter) response.setHeader('Retry-After', String(retryAfter));

    response.status(status).json({
      success: false,
      message,
      data: null,
      error: {
        code: errorCode,
        details: errors,
        ...(retryAfter ? { retry_after: retryAfter } : {}),
        ...(request.id ? { request_id: request.id } : {}),
      },
      errors,
    });
  }
}
