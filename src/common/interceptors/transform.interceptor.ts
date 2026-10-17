import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator.js';
import { ApiResponse } from '../interfaces/common.interface.js';
import { I18nService } from '../i18n/i18n.service.js';

@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, ApiResponse<T>>
{
  constructor(
    private readonly reflector: Reflector,
    private readonly i18nService: I18nService,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiResponse<T>> {
    const req = context.switchToHttp().getRequest();
    const lang = this.i18nService.getLanguageFromRequest(req);

    const messageKey =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || 'common.success';

    const translatedMessage = this.i18nService.t(messageKey, undefined, lang);

    return next.handle().pipe(
      map((data) => ({
        success: true,
        message: translatedMessage,
        data: data ?? null,
        error: null,
      })),
    );
  }
}
