import type { EntityManager } from 'typeorm';
import { User } from './user.entity.js';

export const DEFAULT_USER_MISSING_MESSAGE =
  'No existe el usuario predeterminado. Ejecuta `pnpm seed` para crearlo.';

/** Datos iniciales del usuario fijo (`DEFAULT_USER_ID`) que crea el seed. */
export const DEFAULT_USER_PROFILE = {
  name: 'Estudiante',
  timezone: 'America/Bogota',
  cefrLevel: 'A1',
  levelSource: 'default',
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
