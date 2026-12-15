import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { SelectableCefrLevel } from '../common/cefr-level.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { type MeDto, toMeDto, type UpdateMeDto } from './dto/me.dto.js';
import { User } from './user.entity.js';

/** Cambios del perfil del usuario actual. */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * `PATCH /me`: cambia el nombre, el nivel o ambos. El nivel se marca como
   * elegido con la hora del reloj (ver `chooseLevel`).
   */
  async updateProfile(user: User, changes: UpdateMeDto): Promise<MeDto> {
    const update: Partial<Pick<User, 'name' | 'cefrLevel' | 'levelChosenAt'>> =
      {};
    if (changes.name !== undefined) {
      update.name = changes.name;
    }
    if (changes.cefrLevel !== undefined) {
      update.cefrLevel = changes.cefrLevel;
      update.levelChosenAt = this.clock.now();
    }
    if (Object.keys(update).length > 0) {
      await this.users.update({ id: user.id }, update);
    }
    return toMeDto({ ...user, ...update });
  }

  /**
   * Guarda el nivel elegido y marca cuándo se eligió. No toca una sesión
   * abierta: su plan ya está armado, así que el nivel aplica a la siguiente.
   */
  async chooseLevel(
    user: User,
    cefrLevel: SelectableCefrLevel,
  ): Promise<MeDto> {
    const levelChosenAt = this.clock.now();
    await this.users.update({ id: user.id }, { cefrLevel, levelChosenAt });
    return toMeDto({ ...user, cefrLevel, levelChosenAt });
  }
}
