import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { CEFR_LEVELS, type CefrLevel } from '../../common/cefr-level.js';

export const DEFAULT_PAGE_SIZE = 20;

/** Filtro por estado: una caja (`1`–`5`) o `new` (nunca estudiada). */
export const WORD_BOX_FILTERS = ['1', '2', '3', '4', '5', 'new'] as const;
export type WordBoxFilter = (typeof WORD_BOX_FILTERS)[number];
export const MAX_PAGE_SIZE = 100;

/**
 * Alcance del listado según el nivel del usuario (fase 7):
 *
 * - `mine`: las que puede estudiar (seed de su nivel o inferior y sus propias);
 * - `paused`: las que empezó y están dos o más niveles por encima (no las
 *   repasa; las empezadas del nivel reto sí entran en el repaso);
 * - `all`: todas las que ve, de cualquier nivel (por defecto).
 */
export const WORD_SCOPES = ['mine', 'all', 'paused'] as const;
export type WordScope = (typeof WORD_SCOPES)[number];

/** Filtros y paginación de `GET /words`. */
export class ListWordsQueryDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Solo palabras de este tema.',
  })
  @IsOptional()
  @IsUUID()
  topicId?: string;

  @ApiPropertyOptional({
    enum: CEFR_LEVELS,
    description: 'Solo palabras de este nivel.',
  })
  @IsOptional()
  @IsIn(CEFR_LEVELS)
  cefrLevel?: CefrLevel;

  @ApiPropertyOptional({
    enum: WORD_BOX_FILTERS,
    description:
      'Solo palabras en esta caja (`1`–`5`) o `new`: las que el usuario nunca estudió.',
  })
  @IsOptional()
  @IsIn(WORD_BOX_FILTERS)
  box?: WordBoxFilter;

  @ApiPropertyOptional({
    enum: WORD_SCOPES,
    default: 'all',
    description:
      'Alcance según el nivel del usuario: `mine` (las de su nivel o inferior y sus propias), `paused` (las que empezó y quedaron dos o más niveles por encima del suyo; las del nivel reto siguen en el repaso; coincide con `today.pausedWords` del panel) o `all` (todas). Se combina con los demás filtros.',
  })
  @IsOptional()
  @IsIn(WORD_SCOPES)
  scope?: WordScope;

  @ApiPropertyOptional({
    minimum: 1,
    default: 1,
    description: 'Página, desde 1.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: MAX_PAGE_SIZE,
    default: DEFAULT_PAGE_SIZE,
    description: 'Palabras por página.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  pageSize: number = DEFAULT_PAGE_SIZE;
}
