import type { DataSource } from 'typeorm';
import type { CefrLevel } from '../src/common/cefr-level.js';

/**
 * Fija el nivel de inglés de un usuario en las e2e (fase 7). Con `chosen`
 * (por defecto) lo marca como elegido por el usuario (`level_chosen_at =
 * now()`, `level_source = 'manual'`); sin él, como nunca elegido
 * (`level_chosen_at = NULL`, `level_source = 'default'`).
 *
 * El usuario fijo de las e2e empieza en A1 y los fixtures de palabras no
 * tienen ninguna A1: las suites que necesitan ver todas las palabras fijan B2.
 */
export async function setUserLevel(
  dataSource: DataSource,
  userId: string,
  level: CefrLevel,
  chosen = true,
): Promise<void> {
  await dataSource.query(
    `UPDATE users SET cefr_level = $2,
       level_chosen_at = CASE WHEN $3 THEN now() ELSE NULL END,
       level_source = CASE WHEN $3 THEN 'manual' ELSE 'default' END::level_source
     WHERE id = $1`,
    [userId, level, chosen],
  );
}
