import { Logger } from '@nestjs/common';
import type { Mailer, MailMessage } from './mailer.js';

/**
 * No envía nada: escribe en el log el destinatario, el asunto y la versión de
 * texto (con el enlace). Sirve para probar en local y en pruebas; en
 * producción está prohibido (`MAIL_PROVIDER` debe ser `brevo`).
 */
export class LogMailer implements Mailer {
  private readonly logger = new Logger('Mail');

  send(message: MailMessage): Promise<void> {
    this.logger.log(
      `Correo (MAIL_PROVIDER=log) para ${message.to}: "${message.subject}"\n${message.text}`,
    );
    return Promise.resolve();
  }
}
