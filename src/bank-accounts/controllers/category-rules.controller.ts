import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  ParseUUIDPipe,
  UseGuards,
  Inject,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
  ApiCookieAuth,
  ApiParam,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { AdminJwtAuthGuard } from '../../admin/guards/admin-jwt.guard';
import { CreateCategoryRuleDto } from '../dto/category-rule.dto';
import { DRIZZLE } from '../../db/database.module';
import * as schema from '../../db/schema';

/**
 * Regras de palavra-chave são globais: valem para a categorização automática
 * de todos os workspaces. Qualquer usuário pode lê-las; só o admin da
 * plataforma pode criar ou excluir.
 */
@ApiTags('Bank Accounts')
@Controller('category-rules')
export class CategoryRulesController {
  constructor(
    @Inject(DRIZZLE) private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'List all category rules grouped by category' })
  @ApiResponse({ status: 200, description: 'Category rules returned' })
  async findAll(): Promise<Record<string, { id: string; keyword: string }[]>> {
    const rows = await this.db.select().from(schema.categoryRule);

    const grouped: Record<string, { id: string; keyword: string }[]> = {};
    for (const row of rows) {
      if (!grouped[row.category]) grouped[row.category] = [];
      grouped[row.category].push({ id: row.id, keyword: row.keyword });
    }

    return grouped;
  }

  @Post()
  @UseGuards(AdminJwtAuthGuard)
  @ApiCookieAuth('admin_token')
  @ApiOperation({ summary: 'Create a category rule keyword (platform admin only)' })
  @ApiResponse({ status: 201, description: 'Rule created' })
  create(@Body() dto: CreateCategoryRuleDto) {
    return this.db
      .insert(schema.categoryRule)
      .values({ category: dto.category, keyword: dto.keyword.trim().toLowerCase() })
      .returning()
      .then((rows) => rows[0]);
  }

  @Delete(':id')
  @UseGuards(AdminJwtAuthGuard)
  @ApiCookieAuth('admin_token')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a category rule (platform admin only)' })
  @ApiParam({ name: 'id', type: 'string', format: 'uuid' })
  @ApiResponse({ status: 204, description: 'Rule deleted' })
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    await this.db
      .delete(schema.categoryRule)
      .where(eq(schema.categoryRule.id, id));
  }
}
