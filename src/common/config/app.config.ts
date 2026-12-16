import { type ConfigType, registerAs } from '@nestjs/config';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  databaseUrlTest?: string;
  corsOrigin: string;
  /**
   * Usuario fijo de las fases 0 a 4 (`DEFAULT_USER_ID`), o `''`. Es opcional:
   * solo habilita "Continuar como …" (`GET /auth/default-user`).
   */
  defaultUserId: string;
  /** Cookie de sesión con `Secure` (solo con `NODE_ENV=production`). */
  cookieSecure: boolean;
  /** `trust proxy` de Express (`TRUST_PROXY_HOPS`), o null si no hay proxy. */
  trustProxyHops: number | null;
  /** Aplica las migraciones pendientes al arrancar la app. */
  migrationsRun: boolean;
  /** Límites de intentos activos (`AUTH_RATE_LIMIT_ENABLED`, por defecto sí). */
  rateLimitEnabled: boolean;
  /**
   * Commit desplegado: los 7 primeros caracteres de `RENDER_GIT_COMMIT` (la
   * inyecta Render), o null si no existe (local, CI).
   */
  gitCommit: string | null;
}

type Env = Record<string, string | undefined>;

/**
 * Traduce las variables de entorno (ya validadas por `envValidationSchema`)
 * a la configuración tipada de la app.
 */
export function buildAppConfig(env: Env): AppConfig {
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl: env.DATABASE_URL ?? '',
    databaseUrlTest: env.DATABASE_URL_TEST || undefined,
    corsOrigin: env.CORS_ORIGIN ?? '',
    defaultUserId: env.DEFAULT_USER_ID ?? '',
    cookieSecure: env.NODE_ENV === 'production',
    trustProxyHops: env.TRUST_PROXY_HOPS ? Number(env.TRUST_PROXY_HOPS) : null,
    migrationsRun: env.DB_MIGRATIONS_RUN === 'true',
    rateLimitEnabled: env.AUTH_RATE_LIMIT_ENABLED !== 'false',
    gitCommit: env.RENDER_GIT_COMMIT ? env.RENDER_GIT_COMMIT.slice(0, 7) : null,
  };
}

/**
 * Único punto que lee `process.env`. El resto del código inyecta esta
 * configuración con `@Inject(appConfig.KEY)` o la obtiene con
 * `app.get(appConfig.KEY)`.
 */
export const appConfig = registerAs('app', () => buildAppConfig(process.env));

export type AppConfigType = ConfigType<typeof appConfig>;
