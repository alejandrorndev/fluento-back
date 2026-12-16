import { Module } from '@nestjs/common';
import { appConfig, type AppConfigType } from '../common/config/app.config.js';
import { BrevoMailer } from './brevo-mailer.js';
import { LogMailer } from './log-mailer.js';
import { MAILER, type Mailer } from './mailer.js';

/**
 * El `Mailer` según `MAIL_PROVIDER`: Brevo, o el log en local y pruebas.
 * `envValidationSchema` ya exige Brevo en producción; esto es la segunda
 * barrera.
 */
export function createMailer(config: AppConfigType): Mailer {
  const { mail } = config;
  if (mail.provider === 'brevo') {
    if (!mail.brevoApiKey || !mail.fromEmail) {
      throw new Error(
        'MAIL_PROVIDER=brevo exige BREVO_API_KEY y MAIL_FROM_EMAIL.',
      );
    }
    return new BrevoMailer({
      apiKey: mail.brevoApiKey,
      fromEmail: mail.fromEmail,
      fromName: mail.fromName,
    });
  }
  if (config.production) {
    throw new Error('En producción MAIL_PROVIDER debe ser brevo.');
  }
  return new LogMailer();
}

/** Envío de correos (fase 6). Exporta `MAILER`. */
@Module({
  providers: [
    { provide: MAILER, useFactory: createMailer, inject: [appConfig.KEY] },
  ],
  exports: [MAILER],
})
export class MailModule {}
