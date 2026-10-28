import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';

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
    let errors: any = null;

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
        const resp = exceptionResponse as Record<string, any>;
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
      }

      // Multer / express inglizcha xabar beradi — foydalanuvchiga tushunarli qilamiz.
      if (status === HttpStatus.PAYLOAD_TOO_LARGE) {
        errorCode = 'PAYLOAD_TOO_LARGE';
        message =
          'Yuborilgan maʼlumot juda katta (pasport rasmi 8 MB dan kichik boʻlishi kerak)';
      }
    } else {
      this.logger.error(
        `Unhandled Exception on ${request.method} ${request.url}:`,
        (exception as Error)?.stack || exception,
      );
    }

    response.status(status).json({
      success: false,
      message,
      data: null,
      error: {
        code: errorCode,
        details: errors,
      },
      errors,
    });
  }
}
