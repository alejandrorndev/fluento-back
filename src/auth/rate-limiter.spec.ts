import { RateLimiter } from './rate-limiter.js';

const RULE = { max: 3, windowMs: 60_000 };
const T0 = Date.parse('2026-12-15T12:00:00Z');

describe('RateLimiter', () => {
  it('permite hasta max intentos por ventana y luego rechaza', () => {
    const limiter = new RateLimiter();

    expect(limiter.hit('k', RULE, T0)).toEqual({ allowed: true, remaining: 2 });
    expect(limiter.hit('k', RULE, T0 + 1)).toEqual({
      allowed: true,
      remaining: 1,
    });
    expect(limiter.hit('k', RULE, T0 + 2)).toEqual({
      allowed: true,
      remaining: 0,
    });
    expect(limiter.hit('k', RULE, T0 + 3)).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });

  it('calcula Retry-After redondeando hacia arriba y nunca menos de 1', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < RULE.max; i++) limiter.hit('k', RULE, T0);

    expect(limiter.hit('k', RULE, T0 + 30_500)).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
    expect(limiter.hit('k', RULE, T0 + 59_999)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it('los intentos rechazados no alargan la ventana', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < RULE.max + 5; i++) limiter.hit('k', RULE, T0 + i);

    expect(limiter.hit('k', RULE, T0 + RULE.windowMs).allowed).toBe(true);
  });

  it('abre una ventana nueva cuando vence la anterior', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < RULE.max; i++) limiter.hit('k', RULE, T0);

    expect(limiter.hit('k', RULE, T0 + RULE.windowMs)).toEqual({
      allowed: true,
      remaining: 2,
    });
  });

  it('cuenta cada clave por separado', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < RULE.max; i++) limiter.hit('recover:1.1.1.1', RULE, T0);

    expect(limiter.hit('recover:1.1.1.1', RULE, T0).allowed).toBe(false);
    expect(limiter.hit('recover:2.2.2.2', RULE, T0).allowed).toBe(true);
    expect(limiter.hit('guest:1.1.1.1', RULE, T0).allowed).toBe(true);
  });

  it('barre las ventanas vencidas como mucho cada pruneEveryMs', () => {
    const limiter = new RateLimiter({ pruneEveryMs: 10_000 });
    limiter.hit('a', { max: 1, windowMs: 1_000 }, T0);
    limiter.hit('b', { max: 1, windowMs: 1_000 }, T0);
    expect(limiter.size).toBe(2);

    // Ya vencieron, pero aún no toca barrer.
    limiter.hit('c', RULE, T0 + 5_000);
    expect(limiter.size).toBe(3);

    limiter.hit('d', RULE, T0 + 10_000);
    expect(limiter.size).toBe(2);
  });

  it('prune borra solo las ventanas vencidas', () => {
    const limiter = new RateLimiter();
    limiter.hit('corta', { max: 1, windowMs: 1_000 }, T0);
    limiter.hit('larga', RULE, T0);

    limiter.prune(T0 + 1_000);

    expect(limiter.size).toBe(1);
    expect(
      limiter.hit('larga', { max: 1, windowMs: 1_000 }, T0 + 1_000),
    ).toEqual(expect.objectContaining({ allowed: false }));
  });

  it('con la memoria llena rechaza claves nuevas y no reinicia las activas', () => {
    const limiter = new RateLimiter({ maxKeys: 3 });
    const rule = { max: 1, windowMs: 60_000 };
    for (const key of ['a', 'b', 'c']) limiter.hit(key, rule, T0);

    // Clave nueva sin espacio: se rechaza, hasta que venza la ventana más próxima.
    expect(limiter.hit('d', rule, T0 + 1_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 59,
    });
    expect(limiter.size).toBe(3);
    // 'a' sigue contada: no se descartó para hacer lugar.
    expect(limiter.hit('a', rule, T0 + 1_000).allowed).toBe(false);
  });

  it('con la memoria llena barre las vencidas antes de rechazar', () => {
    const limiter = new RateLimiter({ maxKeys: 2, pruneEveryMs: 1e12 });
    limiter.hit('corta', { max: 1, windowMs: 1_000 }, T0);
    limiter.hit('larga', RULE, T0);

    expect(limiter.hit('nueva', RULE, T0 + 1_000).allowed).toBe(true);
    expect(limiter.size).toBe(2);
  });

  it('blockedFor dice si la clave agotó la regla, sin contar', () => {
    const limiter = new RateLimiter();
    const rule = { max: 2, windowMs: 60_000 };

    expect(limiter.blockedFor('k', rule, T0)).toBeNull();
    limiter.hit('k', rule, T0);
    expect(limiter.blockedFor('k', rule, T0)).toBeNull();
    limiter.hit('k', rule, T0);
    expect(limiter.blockedFor('k', rule, T0 + 30_000)).toBe(30);
    expect(limiter.blockedFor('k', rule, T0 + 60_000)).toBeNull();
  });

  it('reset olvida todos los contadores', () => {
    const limiter = new RateLimiter();
    for (let i = 0; i < RULE.max; i++) limiter.hit('k', RULE, T0);

    limiter.reset();

    expect(limiter.size).toBe(0);
    expect(limiter.hit('k', RULE, T0).allowed).toBe(true);
  });
});
