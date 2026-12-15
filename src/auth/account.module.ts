import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { UsersModule } from '../users/users.module.js';
import {
  AccountController,
  MeAccountController,
} from './account.controller.js';
import { AccountService } from './account.service.js';
import { AuthModule } from './auth.module.js';
import { PasswordHasher } from './password-hasher.js';

/**
 * Registro y cuenta (fase 5, corte 15): usa las sesiones y el límite de
 * intentos de `AuthModule` (corte 14).
 */
@Module({
  imports: [AuthModule, UsersModule, AchievementsModule],
  controllers: [AccountController, MeAccountController],
  providers: [AccountService, PasswordHasher],
})
export class AccountModule {}
