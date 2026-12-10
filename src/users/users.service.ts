import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { SelectableCefrLevel } from '../common/cefr-level.js';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import { type MeDto, toMeDto } from './dto/me.dto.js';
import { User } from './user.entity.js';

/** Cambios del perfil del usuario actual. */
@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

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
