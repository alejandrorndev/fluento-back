import { type ConfigType, registerAs } from '@nestjs/config';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  databaseUrlTest?: string;
  corsOrigin: string;
  defaultUserId: string;
  /** Aplica las migraciones pendientes al arrancar la app. */
  migrationsRun: boolean;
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
    migrationsRun: env.DB_MIGRATIONS_RUN === 'true',
  };
}

/**
 * Único punto que lee `process.env`. El resto del código inyecta esta
 * configuración con `@Inject(appConfig.KEY)` o la obtiene con
 * `app.get(appConfig.KEY)`.
 */
export const appConfig = registerAs('app', () => buildAppConfig(process.env));

export type AppConfigType = ConfigType<typeof appConfig>;
