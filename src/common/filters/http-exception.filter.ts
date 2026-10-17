import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { I18nService } from '../i18n/i18n.service.js';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(private readonly i18nService: I18nService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest();
    const lang = this.i18nService.getLanguageFromRequest(request);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let errorCode = 'INTERNAL_SERVER_ERROR';
    let message = this.i18nService.t('common.internal_error', undefined, lang);
    let details: any = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = this.i18nService.t(exceptionResponse, undefined, lang);
        errorCode = exception.name.toUpperCase();
      } else if (
        typeof exceptionResponse === 'object' &&
        exceptionResponse !== null
      ) {
        const resp = exceptionResponse as Record<string, any>;
        errorCode = resp.code || exception.name.toUpperCase();

        if (Array.isArray(resp.message)) {
          // Class-validator errors array
          message = this.i18nService.t(
            'common.validation_failed',
            undefined,
            lang,
          );
          details = resp.message.map((msg: string) => ({
            message: msg,
          }));
        } else if (typeof resp.message === 'string') {
          message = this.i18nService.t(resp.message, undefined, lang);
        }

        if (resp.details) {
          details = resp.details;
        }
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
        details,
      },
    });
  }
}
