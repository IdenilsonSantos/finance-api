import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminController } from './admin.controller';
import { RateLimitGuard } from '../../core/guards/rate-limit.guard';

describe('AdminController', () => {
  it('login de admin tem limite de tentativas por IP e e-mail', () => {
    const handler = AdminController.prototype.login as object;
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(RateLimitGuard);
    expect(Reflect.getMetadata('rateLimit', handler)).toEqual(
      expect.objectContaining({ limit: 5, perEmail: true }),
    );
  });
});
