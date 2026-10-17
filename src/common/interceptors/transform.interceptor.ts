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
import { serializeToSnakeCase } from '../helpers/snake-case.helper.js';
import { ApiResponse } from '../interfaces/common.interface.js';

@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<
  T,
  ApiResponse<T>
> {
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<ApiResponse<T>> {
    const message =
      this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) || 'Muvaffaqiyatli bajarildi';

    return next.handle().pipe(
      map((rawData) => {
        const serializedData = serializeToSnakeCase(rawData);
        return {
          success: true,
          message,
          data: serializedData ?? null,
          error: null,
        };
      }),
    );
  }
}
