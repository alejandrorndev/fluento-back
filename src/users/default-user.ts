import type { EntityManager } from 'typeorm';
import { User } from './user.entity.js';

/** Datos iniciales del usuario fijo (`DEFAULT_USER_ID`) que crea el seed. */
export const DEFAULT_USER_PROFILE = {
  name: 'Estudiante',
  timezone: 'America/Bogota',
  cefrLevel: 'B1',
  newWordsPerDay: 10,
} as const satisfies Partial<User>;

/**
 * Crea el usuario fijo si no existe. Si ya existe no lo modifica: su nivel o
 * su zona pueden haber cambiado desde la app. Devuelve si lo creó.
 */
export async function ensureDefaultUser(
  manager: EntityManager,
  id: string,
): Promise<boolean> {
  const result = await manager
    .createQueryBuilder()
    .insert()
    .into(User)
    .values({ id, ...DEFAULT_USER_PROFILE })
    .orIgnore()
    .returning(['id'])
    .execute();
  return result.raw instanceof Array && result.raw.length > 0;
}
