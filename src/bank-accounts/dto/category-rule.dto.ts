import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { BUILTIN_CATEGORIES } from '../../core/utils/categories';

const CATEGORY_KEYS = [...new Set(BUILTIN_CATEGORIES.map((c) => c.key))];

export class CreateCategoryRuleDto {
  @ApiProperty({ enum: CATEGORY_KEYS, example: CATEGORY_KEYS[0] })
  @IsIn(CATEGORY_KEYS)
  category!: string;

  @ApiProperty({ example: 'uber', maxLength: 60 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  keyword!: string;
}
