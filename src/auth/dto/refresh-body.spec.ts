import { ValidationPipe } from '@nestjs/common';
import { RefreshTokenDto } from './auth.dto';

describe('RefreshTokenDto com o ValidationPipe global', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });
  const run = (value: unknown): Promise<unknown> =>
    Promise.resolve(
      pipe.transform(value, { type: 'body', metatype: RefreshTokenDto }),
    );

  it('aceita requisição sem corpo (é assim que a web chama o refresh)', async () => {
    // Passa na validação e chega sem token; o controller então lê o cookie.
    for (const body of [undefined, {}]) {
      const dto = (await run(body)) as RefreshTokenDto | undefined;
      expect(dto?.refresh_token).toBeUndefined();
    }
  });

  it('aceita o token no corpo (app)', async () => {
    await expect(run({ refresh_token: 'abc' })).resolves.toEqual({
      refresh_token: 'abc',
    });
  });

  it('recusa campos extras', async () => {
    await expect(run({ refresh_token: 'abc', x: 1 })).rejects.toThrow();
  });
});
