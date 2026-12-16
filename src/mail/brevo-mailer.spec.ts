import { jest } from '@jest/globals';
import {
  BREVO_SEND_URL,
  BrevoMailer,
  MailDeliveryError,
} from './brevo-mailer.js';
import type { MailMessage } from './mailer.js';

const API_KEY = 'xkeysib-secreta';
const MESSAGE: MailMessage = {
  to: 'ana@example.com',
  subject: 'Restablece tu contraseña de Fluento',
  html: '<p>token=secreto-del-enlace</p>',
  text: 'token=secreto-del-enlace',
};

function mailer(fetchImpl: (...args: unknown[]) => Promise<Response>) {
  const fetchMock = jest.fn(fetchImpl);
  const instance = new BrevoMailer({
    apiKey: API_KEY,
    fromEmail: 'hola@fluento.app',
    fromName: 'Fluento',
    timeoutMs: 50,
    fetch: fetchMock,
  });
  return { instance, fetchMock };
}

/** El error no debe llevar la clave ni nada del cuerpo del correo. */
function expectNoSecrets(error: unknown): void {
  const text = `${String(error)} ${(error as Error).message}`;
  expect(text).not.toContain(API_KEY);
  expect(text).not.toContain('secreto-del-enlace');
}

describe('BrevoMailer', () => {
  it('hace POST a la API transaccional con la clave, el remitente y ambas versiones', async () => {
    const { instance, fetchMock } = mailer(() =>
      Promise.resolve(
        new Response('{"messageId":"<1@brevo>"}', { status: 201 }),
      ),
    );

    await instance.send(MESSAGE);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(BREVO_SEND_URL);
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'api-key': API_KEY,
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { email: 'hola@fluento.app', name: 'Fluento' },
      to: [{ email: 'ana@example.com' }],
      subject: MESSAGE.subject,
      htmlContent: MESSAGE.html,
      textContent: MESSAGE.text,
    });
  });

  it('falla si Brevo no responde 2xx, con su código y sin secretos', async () => {
    const { instance } = mailer(() =>
      Promise.resolve(
        new Response(
          '{"code":"unauthorized","message":"Key not found: xkeysib-secreta"}',
          { status: 401 },
        ),
      ),
    );

    const error = await instance.send(MESSAGE).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailDeliveryError);
    expect((error as Error).message).toBe(
      'Brevo respondió 401 (unauthorized).',
    );
    expectNoSecrets(error);
  });

  it('falla si la respuesta de error no es JSON', async () => {
    const { instance } = mailer(() =>
      Promise.resolve(new Response('Bad gateway', { status: 502 })),
    );

    await expect(instance.send(MESSAGE)).rejects.toThrow(
      'Brevo respondió 502.',
    );
  });

  it('falla si la conexión se cae, sin secretos', async () => {
    const { instance } = mailer(() =>
      Promise.reject(new TypeError(`fetch failed ${API_KEY}`)),
    );

    const error = await instance.send(MESSAGE).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(MailDeliveryError);
    expect((error as Error).message).toBe(
      'Brevo: falló la conexión (TypeError).',
    );
    expectNoSecrets(error);
  });

  it('corta la petición al pasar el timeout', async () => {
    const { instance } = mailer(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = (init as RequestInit).signal!;
          signal.addEventListener('abort', () =>
            reject(signal.reason as Error),
          );
        }),
    );

    await expect(instance.send(MESSAGE)).rejects.toThrow(
      'Brevo: no respondió en 50 ms.',
    );
  });
});
