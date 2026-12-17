import {
  type FindOptionsWhere,
  In,
  type ObjectLiteral,
  type SelectQueryBuilder,
} from 'typeorm';
import type { CefrLevel } from '../common/cefr-level.js';
import { availableLevels } from '../common/level-window.js';
import type { Word } from './word.entity.js';

/**
 * Qué palabras ve un usuario: las del seed y sus palabras propias, nunca las
 * de otro usuario. Toda consulta de contenido (temas, palabras, distractores,
 * selección de nuevas, Supervivencia, conteos del panel) pasa por aquí.
 */
export function visibleWordsWhere(userId: string): FindOptionsWhere<Word>[] {
  return [{ source: 'seed' }, { source: 'user', createdById: userId }];
}

/**
 * Condición SQL equivalente a `visibleWordsWhere` para un query builder, con
 * el alias de `words`. Usa el parámetro `:visibleToUserId`.
 */
export function visibleWordsCondition(alias: string): string {
  return `(${alias}.source = 'seed' OR (${alias}.source = 'user' AND ${alias}.createdById = :visibleToUserId))`;
}

/** Agrega al query builder el filtro de `visibleWordsCondition`. */
export function whereVisibleTo<T extends ObjectLiteral>(
  builder: SelectQueryBuilder<T>,
  alias: string,
  userId: string,
): SelectQueryBuilder<T> {
  return builder.andWhere(visibleWordsCondition(alias), {
    visibleToUserId: userId,
  });
}

/**
 * Qué palabras puede estudiar un usuario según su nivel (fase 7): las del seed
 * de su nivel o inferiores y todas sus palabras propias, de cualquier nivel.
 * Es un subconjunto de `visibleWordsWhere`.
 */
export function availableWordsWhere(
  userId: string,
  userLevel: CefrLevel,
): FindOptionsWhere<Word>[] {
  return [
    { source: 'seed', cefrLevel: In(availableLevels(userLevel)) },
    { source: 'user', createdById: userId },
  ];
}

/**
 * Condición SQL equivalente a `availableWordsWhere` para un query builder, con
 * el alias de `words`. Usa los parámetros `:availableToUserId` y
 * `:availableLevels` (ver `availableWordsParams`).
 */
export function availableWordsCondition(alias: string): string {
  return `((${alias}.source = 'seed' AND ${alias}.cefrLevel IN (:...availableLevels)) OR (${alias}.source = 'user' AND ${alias}.createdById = :availableToUserId))`;
}

/** Parámetros que necesita `availableWordsCondition`. */
export function availableWordsParams(
  userId: string,
  userLevel: CefrLevel,
): { availableToUserId: string; availableLevels: CefrLevel[] } {
  return {
    availableToUserId: userId,
    availableLevels: availableLevels(userLevel),
  };
}

/** Agrega al query builder el filtro de `availableWordsCondition`. */
export function whereAvailableTo<T extends ObjectLiteral>(
  builder: SelectQueryBuilder<T>,
  alias: string,
  userId: string,
  userLevel: CefrLevel,
): SelectQueryBuilder<T> {
  return builder.andWhere(
    availableWordsCondition(alias),
    availableWordsParams(userId, userLevel),
  );
}
