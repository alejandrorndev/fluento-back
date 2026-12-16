import { Module } from '@nestjs/common';
import { AchievementsModule } from '../achievements/achievements.module.js';
import { MailModule } from '../mail/mail.module.js';
import { UsersModule } from '../users/users.module.js';
import {
  AccountController,
  MeAccountController,
} from './account.controller.js';
import { AccountService } from './account.service.js';
import { AuthModule } from './auth.module.js';
import { PasswordHasher } from './password-hasher.js';
import { PasswordResetController } from './password-reset.controller.js';
import { PasswordResetService } from './password-reset.service.js';

/**
 * Registro y cuenta (fase 5, corte 15): usa las sesiones y el límite de
 * intentos de `AuthModule` (corte 14). Fase 6: restablecer la contraseña
 * por correo (`MailModule`).
 */
@Module({
  imports: [AuthModule, UsersModule, AchievementsModule, MailModule],
  controllers: [
    AccountController,
    MeAccountController,
    PasswordResetController,
  ],
  providers: [AccountService, PasswordHasher, PasswordResetService],
})
export class AccountModule {}
