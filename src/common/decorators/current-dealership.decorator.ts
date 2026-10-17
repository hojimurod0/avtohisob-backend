import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export const CurrentDealershipId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): number => {
    const request = ctx.switchToHttp().getRequest();
    return request.user?.dealershipId ?? request.user?.dealership_id;
  },
);

export const CurrentDealership = CurrentDealershipId;
