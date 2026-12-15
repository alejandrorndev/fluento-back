import type {
  FindOptionsWhere,
  ObjectLiteral,
  SelectQueryBuilder,
} from 'typeorm';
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
