import type { MailMessage } from '../mail/mailer.js';

export const PASSWORD_RESET_SUBJECT = 'Restablece tu contraseña de Fluento';

/** Ruta del front que recibe el token (`?token=`). */
export const PASSWORD_RESET_PATH = '/restablecer-contrasena';

/** Enlace del correo: `${CORS_ORIGIN}/restablecer-contrasena?token=<token>`. */
export function passwordResetLink(frontOrigin: string, token: string): string {
  const base = frontOrigin.replace(/\/+$/, '');
  return `${base}${PASSWORD_RESET_PATH}?token=${encodeURIComponent(token)}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Correo para restablecer la contraseña: HTML simple (botón y el enlace en
 * texto, sin imágenes externas) y versión de texto.
 */
export function passwordResetEmail(
  to: string,
  link: string,
  minutes: number,
): MailMessage {
  const href = escapeHtml(link);
  const text = [
    '¡Hola!',
    '',
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de Fluento.',
    'Abre este enlace para elegir una nueva:',
    '',
    link,
    '',
    `El enlace caduca en ${minutes} minutos y solo sirve una vez.`,
    'Si no lo pediste tú, puedes ignorar este correo: tu contraseña no cambiará.',
    '',
    '— Fluento',
  ].join('\n');
  const html = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(PASSWORD_RESET_SUBJECT)}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#1f2933;">
    <div role="article" aria-label="${escapeHtml(PASSWORD_RESET_SUBJECT)}" style="max-width:480px;margin:0 auto;padding:32px 24px;background-color:#ffffff;border-radius:12px;">
      <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;">Restablece tu contraseña</h1>
      <p style="margin:0 0 16px;font-size:16px;line-height:1.5;">¡Hola! Recibimos una solicitud para restablecer la contraseña de tu cuenta de Fluento.</p>
      <p style="margin:0 0 24px;">
        <a href="${href}" style="display:inline-block;padding:12px 24px;background-color:#1d4ed8;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;border-radius:8px;">Elegir una nueva contraseña</a>
      </p>
      <p style="margin:0 0 8px;font-size:14px;line-height:1.5;">Si el botón no funciona, copia este enlace en tu navegador:</p>
      <p style="margin:0 0 24px;font-size:14px;line-height:1.5;word-break:break-all;"><a href="${href}" style="color:#1d4ed8;">${href}</a></p>
      <p style="margin:0 0 8px;font-size:14px;line-height:1.5;">El enlace caduca en ${minutes} minutos y solo sirve una vez.</p>
      <p style="margin:0;font-size:14px;line-height:1.5;">Si no lo pediste tú, puedes ignorar este correo: tu contraseña no cambiará.</p>
    </div>
  </body>
</html>
`;
  return { to, subject: PASSWORD_RESET_SUBJECT, html, text };
}
