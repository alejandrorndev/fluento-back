import type { Mailer, MailMessage } from './mailer.js';

/** API transaccional de Brevo. */
export const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';
/** Tiempo máximo de espera de una petición a Brevo. */
export const BREVO_TIMEOUT_MS = 10_000;

export interface BrevoMailerOptions {
  apiKey: string;
  fromEmail: string;
  fromName: string;
  timeoutMs?: number;
  /** Para pruebas; por defecto el `fetch` global. */
  fetch?: typeof fetch;
}

/**
 * Error al enviar con Brevo. El mensaje nunca lleva la API key ni el cuerpo
 * del correo (que incluye el enlace con el token).
 */
export class MailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MailDeliveryError';
  }
}

/** Envía con la API transaccional de Brevo (`POST /v3/smtp/email`). */
export class BrevoMailer implements Mailer {
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: BrevoMailerOptions) {
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? BREVO_TIMEOUT_MS;
  }

  async send(message: MailMessage): Promise<void> {
    let response: Response;
    try {
      response = await this.fetchFn(BREVO_SEND_URL, {
        method: 'POST',
        headers: {
          'api-key': this.options.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: {
            email: this.options.fromEmail,
            name: this.options.fromName,
          },
          to: [{ email: message.to }],
          subject: message.subject,
          htmlContent: message.html,
          textContent: message.text,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // `name` y no `instanceof`: el error del timeout es un DOMException.
      const name = errorName(error);
      const reason =
        name === 'TimeoutError'
          ? `no respondió en ${this.timeoutMs} ms`
          : `falló la conexión (${name})`;
      throw new MailDeliveryError(`Brevo: ${reason}.`);
    }
    if (!response.ok) {
      // Solo el código de Brevo (p. ej. `unauthorized`), nunca el cuerpo enviado.
      const code = await brevoErrorCode(response);
      throw new MailDeliveryError(
        `Brevo respondió ${response.status}${code ? ` (${code})` : ''}.`,
      );
    }
  }
}

function errorName(error: unknown): string {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === 'string' && /^\w{1,64}$/.test(name) ? name : 'error';
}

/** El campo `code` del error JSON de Brevo, si lo hay y es corto. */
async function brevoErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown };
    return typeof body.code === 'string' && /^[\w-]{1,64}$/.test(body.code)
      ? body.code
      : null;
  } catch {
    return null;
  }
}
