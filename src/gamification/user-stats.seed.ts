import type { EntityManager } from 'typeorm';
import { UserStats } from './user-stats.entity.js';

/**
 * Crea la fila de `user_stats` del usuario si no existe (en cero). Si existe
 * no la modifica. Devuelve si la creó.
 */
export async function ensureUserStats(
  manager: EntityManager,
  userId: string,
): Promise<boolean> {
  const result = await manager
    .createQueryBuilder()
    .insert()
    .into(UserStats)
    .values({ userId })
    .orIgnore()
    .returning(['id'])
    .execute();
  return result.raw instanceof Array && result.raw.length > 0;
}
