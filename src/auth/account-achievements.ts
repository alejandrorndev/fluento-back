import type { EntityManager } from 'typeorm';
import type { AchievementDto } from '../achievements/dto/achievement.dto.js';

/**
 * Stub para el corte 15: evalúa el logro `account-created` tras registrarse y
 * devuelve los recién desbloqueados. Por ahora no desbloquea nada; el corte 15
 * lo implementa con `AchievementsService.evaluate(manager, userId)`.
 */
export function evaluateAccountAchievements(
  _manager: EntityManager,
  _userId: string,
): Promise<AchievementDto[]> {
  return Promise.resolve([]);
}
