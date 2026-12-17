import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ValidationPipe } from '@nestjs/common';
import { CategoryRulesController } from './category-rules.controller';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AdminJwtAuthGuard } from '../../admin/guards/admin-jwt.guard';
import { CreateCategoryRuleDto } from '../dto/category-rule.dto';

function guardsOf(method: keyof CategoryRulesController): unknown[] {
  const handler = CategoryRulesController.prototype[method] as object;
  return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
}

describe('CategoryRulesController', () => {
  it('não aplica o guard de usuário comum no controller inteiro', () => {
    const classGuards = (Reflect.getMetadata(GUARDS_METADATA, CategoryRulesController) ??
      []) as unknown[];
    expect(classGuards).not.toContain(JwtAuthGuard);
  });

  it('listar exige usuário autenticado', () => {
    expect(guardsOf('findAll')).toEqual([JwtAuthGuard]);
  });

  it('criar e excluir regras globais exige admin', () => {
    expect(guardsOf('create')).toEqual([AdminJwtAuthGuard]);
    expect(guardsOf('remove')).toEqual([AdminJwtAuthGuard]);
  });

  describe('CreateCategoryRuleDto', () => {
    const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true });
    const validate = (value: unknown) =>
      pipe.transform(value, { type: 'body', metatype: CreateCategoryRuleDto });

    it('recusa categoria inexistente', async () => {
      await expect(validate({ category: 'nao-existe', keyword: 'x' })).rejects.toThrow();
    });

    it('recusa keyword vazia e campos extras', async () => {
      await expect(validate({ category: 'food', keyword: '' })).rejects.toThrow();
      await expect(validate({ category: 'food', keyword: 'ifood', extra: 1 })).rejects.toThrow();
    });
  });
});
