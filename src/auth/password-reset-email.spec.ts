import {
  PASSWORD_RESET_SUBJECT,
  passwordResetEmail,
  passwordResetLink,
} from './password-reset-email.js';

describe('passwordResetLink', () => {
  it('arma el enlace del front con el token', () => {
    expect(passwordResetLink('https://app.example.com', 'abc_-1')).toBe(
      'https://app.example.com/restablecer-contrasena?token=abc_-1',
    );
  });

  it('tolera una barra final en el origen', () => {
    expect(passwordResetLink('http://localhost:5173/', 'x')).toBe(
      'http://localhost:5173/restablecer-contrasena?token=x',
    );
  });
});

describe('passwordResetEmail', () => {
  const link = 'https://app.example.com/restablecer-contrasena?token=abc';
  const message = passwordResetEmail('ana@example.com', link, 30);

  it('va al destinatario con el asunto de Fluento', () => {
    expect(message.to).toBe('ana@example.com');
    expect(message.subject).toBe(PASSWORD_RESET_SUBJECT);
    expect(PASSWORD_RESET_SUBJECT).toBe('Restablece tu contraseña de Fluento');
  });

  it('la versión de texto lleva el enlace, la caducidad y qué hacer si no lo pidió', () => {
    expect(message.text).toContain(link);
    expect(message.text).toContain('caduca en 30 minutos');
    expect(message.text).toContain('Si no lo pediste tú');
  });

  it('el HTML tiene botón y enlace en texto, sin imágenes externas', () => {
    expect(message.html).toContain('<html lang="es">');
    expect(message.html.split(`href="${link}"`)).toHaveLength(3);
    expect(message.html).toContain('Elegir una nueva contraseña');
    expect(message.html).toContain('caduca en 30 minutos');
    expect(message.html).toContain('Si no lo pediste tú');
    expect(message.html).not.toMatch(/<img|url\(/i);
  });

  it('escapa el enlace en el HTML', () => {
    const html = passwordResetEmail(
      'a@b.co',
      'https://x.co/?a=1&b="2"',
      30,
    ).html;
    expect(html).toContain('https://x.co/?a=1&amp;b=&quot;2&quot;');
    expect(html).not.toContain('b="2"');
  });
});
