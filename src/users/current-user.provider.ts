import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { AppError, ErrorCode } from '../common/errors/app-error.js';
import { User } from './user.entity.js';

export const DEFAULT_USER_MISSING_MESSAGE =
  'No existe el usuario predeterminado. Ejecuta `pnpm seed` para crearlo.';

/**
 * Único punto que resuelve el usuario actual. En las fases 0 y 1 es el
 * usuario cuyo id está en `DEFAULT_USER_ID`; en la fase 6 lo reemplaza uno que
 * lee el token, sin cambiar los controladores.
 */
@Injectable()
export class CurrentUserProvider {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(appConfig.KEY) private readonly config: AppConfigType,
  ) {}

  async getCurrentUser(): Promise<User> {
    const user = await this.users.findOneBy({ id: this.config.defaultUserId });
    if (!user) {
      throw new AppError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        ErrorCode.INTERNAL_ERROR,
        DEFAULT_USER_MISSING_MESSAGE,
      );
    }
    return user;
  }
}
