import { jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { buildAppConfig } from '../common/config/app.config.js';
import { BrevoMailer } from './brevo-mailer.js';
import { LogMailer } from './log-mailer.js';
import { createMailer } from './mail.module.js';

const config = (env: Record<string, string>) => buildAppConfig(env);

describe('createMailer', () => {
  it('por defecto (fuera de producción) usa LogMailer', () => {
    expect(createMailer(config({}))).toBeInstanceOf(LogMailer);
  });

  it('con MAIL_PROVIDER=brevo usa BrevoMailer', () => {
    expect(
      createMailer(
        config({
          NODE_ENV: 'production',
          MAIL_PROVIDER: 'brevo',
          BREVO_API_KEY: 'k',
          MAIL_FROM_EMAIL: 'hola@fluento.app',
        }),
      ),
    ).toBeInstanceOf(BrevoMailer);
  });

  it('en producción rechaza LogMailer', () => {
    expect(() => createMailer(config({ NODE_ENV: 'production' }))).toThrow(
      'En producción MAIL_PROVIDER debe ser brevo.',
    );
  });

  it('Brevo sin clave o sin remitente no arranca', () => {
    expect(() => createMailer(config({ MAIL_PROVIDER: 'brevo' }))).toThrow(
      'MAIL_PROVIDER=brevo exige BREVO_API_KEY y MAIL_FROM_EMAIL.',
    );
  });
});

describe('LogMailer', () => {
  it('escribe en el log el destinatario y el enlace', async () => {
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    await new LogMailer().send({
      to: 'ana@example.com',
      subject: 'Asunto',
      html: '<p>x</p>',
      text: 'Abre http://localhost:5173/restablecer-contrasena?token=abc',
    });

    expect(log).toHaveBeenCalledTimes(1);
    const [message] = log.mock.calls[0] as [string];
    expect(message).toContain('ana@example.com');
    expect(message).toContain(
      'http://localhost:5173/restablecer-contrasena?token=abc',
    );
    log.mockRestore();
  });
});
