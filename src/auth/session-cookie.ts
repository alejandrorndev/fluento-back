import type { CookieOptions, Request } from 'express';

/** Nombre de la cookie de sesión. */
export const SESSION_COOKIE = 'fluento_session';

/**
 * Lee las cookies del header `Cookie` (sin dependencias). Ignora los pares
 * mal formados; si un nombre se repite, gana el primero.
 */
export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const pair of header.split(';')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    if (!name || cookies.has(name)) continue;
    let value = pair.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1);
    }
    try {
      cookies.set(name, decodeURIComponent(value));
    } catch {
      cookies.set(name, value);
    }
  }
  return cookies;
}

/** El token de la cookie de sesión del request, o null. */
export function readSessionToken(request: Request): string | null {
  const token = parseCookies(request.headers.cookie).get(SESSION_COOKIE);
  return token ? token : null;
}

/** Opciones de la cookie: `httpOnly`, `SameSite=Lax`, `Path=/`. */
export function sessionCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure };
}
