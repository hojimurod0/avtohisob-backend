import { describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service.js';

function make() {
  const config: any = {
    jwt: {
      accessTokenSecret: 'a',
      accessTokenExpiresIn: '1d',
      refreshTokenSecret: 'b',
      refreshTokenExpiresIn: '30d',
    },
    parseDurationToSeconds: () => 86400,
  };
  return new TokenService(new JwtService({}), config);
}

describe('TokenService', () => {
  it('bir soniyada berilgan ikki refresh token bir-biridan farq qiladi', async () => {
    const svc = make();
    const payload = { sub: 'u1', phone: '+998901234567', role: 'owner', dealership_id: 'd1' };
    const [a, b] = await Promise.all([
      svc.generateRefreshToken(payload),
      svc.generateRefreshToken(payload),
    ]);
    expect(a).not.toBe(b);
  });
});
