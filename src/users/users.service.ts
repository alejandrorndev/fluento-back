import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import type { SelectableCefrLevel } from '../common/cefr-level.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { localDateIn } from '../common/clock/local-date.js';
import { type MeDto, toMeDto, type UpdateMeDto } from './dto/me.dto.js';
import {
  type ReturningWord,
  rescheduleReturningWords,
  unpausedLevels,
} from './level-change.rules.js';
import type { LevelSource } from './level-source.js';
import { User } from './user.entity.js';

type LevelChange = Pick<User, 'cefrLevel' | 'levelSource' | 'levelChosenAt'> &
  Partial<Pick<User, 'levelUpDismissedAt'>>;

/** Cambios del perfil del usuario actual. */
@Injectable()
export class UsersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `PATCH /me`: cambia el nombre, el nivel o ambos. El nivel se guarda como
   * elegido por el usuario (`manual`, ver `setLevel`), en la misma
   * transacción que el nombre.
   */
  async updateProfile(user: User, changes: UpdateMeDto): Promise<MeDto> {
    const { name, cefrLevel } = changes;
    if (cefrLevel === undefined) {
      if (name === undefined) return toMeDto(user);
      await this.users.update({ id: user.id }, { name });
      return toMeDto({ ...user, name });
    }
    const level = await this.dataSource.transaction(async (manager) => {
      if (name !== undefined) {
        await manager.update(User, { id: user.id }, { name });
      }
      return this.applyLevel(manager, user, cefrLevel, 'manual');
    });
    return toMeDto({ ...user, ...(name !== undefined && { name }), ...level });
  }

  /**
   * Cambia el nivel de inglés y su origen (`manual` desde el perfil,
   * `placement` desde el examen) y lo marca como elegido con la hora del reloj.
   * Al subir, reparte las palabras que vuelven de la pausa (D3); al bajar no
   * toca `user_words`: las de niveles superiores solo quedan en pausa. No toca
   * una sesión abierta: su plan ya está armado. Si el nivel cambia, reinicia
   * el "Ahora no" de la sugerencia de subir (`levelUpDismissedAt = null`): la
   * del nivel nuevo se ofrece aunque se hubiera descartado la del anterior.
   * Devuelve el usuario cambiado (sin modificar el recibido).
   *
   * Con `manager`, trabaja dentro de esa transacción (la del llamador, p. ej.
   * el examen, que marca su intento en la misma); sin él, abre una propia.
   */
  async setLevel(
    user: User,
    cefrLevel: SelectableCefrLevel,
    source: LevelSource,
    manager?: EntityManager,
  ): Promise<User> {
    const level = manager
      ? await this.applyLevel(manager, user, cefrLevel, source)
      : await this.dataSource.transaction((tx) =>
          this.applyLevel(tx, user, cefrLevel, source),
        );
    return { ...user, ...level };
  }

  /** "Ahora no" a la sugerencia de subir de nivel: guarda la hora del reloj. */
  async dismissLevelUp(user: User): Promise<void> {
    await this.users.update(
      { id: user.id },
      { levelUpDismissedAt: this.clock.now() },
    );
  }

  private async applyLevel(
    manager: EntityManager,
    user: User,
    cefrLevel: SelectableCefrLevel,
    levelSource: LevelSource,
  ): Promise<LevelChange> {
    const now = this.clock.now();
    const change: LevelChange = {
      cefrLevel,
      levelSource,
      levelChosenAt: now,
      // El "Ahora no" era para la sugerencia del nivel anterior.
      ...(cefrLevel !== user.cefrLevel && { levelUpDismissedAt: null }),
    };
    await manager.update(User, { id: user.id }, change);
    const levels = unpausedLevels(user.cefrLevel, cefrLevel);
    if (levels.length > 0) {
      await this.rescheduleReturning(
        manager,
        user.id,
        levels,
        localDateIn(user.timezone, now),
      );
    }
    return change;
  }

  /**
   * D3: las palabras (no propias) de los niveles que salen de la pausa y que
   * ya vencieron se reparten desde hoy (ver `rescheduleReturningWords`).
   */
  private async rescheduleReturning(
    manager: EntityManager,
    userId: string,
    levels: readonly string[],
    today: string,
  ): Promise<void> {
    const returning = await manager.query<ReturningWord[]>(
      `SELECT uw.id, uw.box, uw.next_review_on::text AS "nextReviewOn"
       FROM user_words uw
       INNER JOIN words w ON w.id = uw.word_id
       WHERE uw.user_id = $1
         AND w.source <> 'user'
         AND w.cefr_level = ANY($2::cefr_level[])
         AND uw.next_review_on <= $3`,
      [userId, levels, today],
    );
    const updates = rescheduleReturningWords(returning, today);
    if (updates.length === 0) return;
    await manager.query(
      `UPDATE user_words AS uw
       SET box = v.box, next_review_on = v.next_review_on, updated_at = now()
       FROM unnest($1::uuid[], $2::int[], $3::date[])
         AS v(id, box, next_review_on)
       WHERE uw.id = v.id`,
      [
        updates.map((u) => u.id),
        updates.map((u) => u.box),
        updates.map((u) => u.nextReviewOn),
      ],
    );
  }
}
