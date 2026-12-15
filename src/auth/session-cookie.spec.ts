import type { Request } from 'express';
import {
  parseCookies,
  readSessionToken,
  sessionCookieOptions,
} from './session-cookie.js';

describe('parseCookies', () => {
  it('lee varios pares, recorta y decodifica', () => {
    const cookies = parseCookies('a=1; fluento_session=abc%2Dd ; b="x y"');

    expect(Object.fromEntries(cookies)).toEqual({
      a: '1',
      fluento_session: 'abc-d',
      b: 'x y',
    });
  });

  it('ignora pares mal formados y deja el primero si se repite', () => {
    const cookies = parseCookies('=x; sinvalor; a=1; a=2; c=%E0%A4%A');

    expect(Object.fromEntries(cookies)).toEqual({ a: '1', c: '%E0%A4%A' });
  });

  it('sin header no hay cookies', () => {
    expect(parseCookies(undefined).size).toBe(0);
  });
});

describe('readSessionToken', () => {
  const req = (cookie?: string) => ({ headers: { cookie } }) as Request;

  it('devuelve el token de fluento_session o null', () => {
    expect(readSessionToken(req('x=1; fluento_session=tok'))).toBe('tok');
    expect(readSessionToken(req('x=1'))).toBeNull();
    expect(readSessionToken(req('fluento_session='))).toBeNull();
    expect(readSessionToken(req())).toBeNull();
  });
});

describe('sessionCookieOptions', () => {
  it('httpOnly, SameSite=Lax, Path=/ y Secure según el entorno', () => {
    expect(sessionCookieOptions(false)).toEqual({
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: false,
    });
    expect(sessionCookieOptions(true).secure).toBe(true);
  });
});
