import { existsSync } from 'node:fs';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { setupApp } from '../src/app.setup.js';
import {
  AUTH_RATE_LIMITS,
  type RateLimitRules,
} from '../src/auth/auth.config.js';
import { SESSION_COOKIE } from '../src/auth/session-cookie.js';
import {
  SESSION_RESOLVER,
  type SessionResolver,
} from '../src/auth/session-resolver.js';
import {
  appConfig,
  type AppConfigType,
} from '../src/common/config/app.config.js';
import { AppError, ErrorCode } from '../src/common/errors/app-error.js';
import { DEFAULT_USER_MISSING_MESSAGE } from '../src/users/default-user.js';
import { User } from '../src/users/user.entity.js';

/**
 * Apunta la app a la base de pruebas: `DATABASE_URL_TEST` (del entorno o del
 * `.env`) reemplaza a `DATABASE_URL` antes de que Nest lea la configuración.
 */
function useTestDatabase(): void {
  if (existsSync('.env.test')) {
    // Ajustes solo de pruebas (p. ej. AUTH_RATE_LIMIT_ENABLED=false).
    process.loadEnvFile('.env.test');
  }
  if (existsSync('.env')) {
    // No sobrescribe variables que ya estén definidas en el proceso.
    process.loadEnvFile('.env');
  }
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error('Falta la variable de entorno DATABASE_URL_TEST');
  }
  // Una segunda app en el mismo archivo encuentra DATABASE_URL ya cambiada.
  if (testUrl === process.env.DATABASE_URL && !switchedToTestDatabase) {
    throw new Error('DATABASE_URL_TEST no puede ser la base de desarrollo');
  }
  process.env.DATABASE_URL = testUrl;
  switchedToTestDatabase = true;
}

let switchedToTestDatabase = false;

/** Cómo resuelve el usuario la app de prueba. */
export type TestAuthMode = 'fixed' | 'real';

export interface TestAppOptions {
  /**
   * `fixed` (por defecto): todo request entra como el usuario fijo
   * (`DEFAULT_USER_ID`), sin cookie, como en las fases 0 a 4. `real`: la
   * autenticación de la app, con la cookie `fluento_session`.
   */
  auth?: TestAuthMode;
  /**
   * Límites de intentos de `/auth/*`. Por defecto están desactivados; `real`
   * usa los de `authConfig`, o se pasan reglas propias.
   */
  rateLimits?: 'off' | 'real' | Exclude<RateLimitRules, null>;
  /** Reemplaza proveedores (p. ej. `CLOCK` o `RANDOM`) antes de compilar. */
  configure?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

type Configure = NonNullable<TestAppOptions['configure']>;

/**
 * Resolvedor del modo `fixed`: el usuario fijo, releído de la base en cada
 * request (las pruebas lo truncan y lo vuelven a crear con el seed). Sin la
 * fila, 500 como antes de la fase 5.
 */
function fixedUserResolver(
  dataSource: DataSource,
  config: AppConfigType,
): SessionResolver {
  return {
    async resolve() {
      const user = await dataSource
        .getRepository(User)
        .findOneBy({ id: config.defaultUserId });
      if (!user) {
        throw new AppError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          ErrorCode.INTERNAL_ERROR,
          DEFAULT_USER_MISSING_MESSAGE,
        );
      }
      return { user, session: null };
    },
  };
}

/**
 * Levanta la app completa contra `fluento-db-test`, con la misma
 * configuración HTTP que `main.ts`, y aplica las migraciones pendientes.
 *
 * Las migraciones se registran por clase (`src/database/migrations.ts`), así
 * que Jest las transforma como cualquier otro módulo.
 *
 * Acepta la función `configure` de antes (`createTestApp((b) => ...)`) o las
 * opciones `{ auth, rateLimits, configure }`. Por defecto entra como el
 * usuario fijo y sin límites de intentos.
 */
export async function createTestApp(
  configureOrOptions: Configure | TestAppOptions = {},
): Promise<INestApplication<App>> {
  const options: TestAppOptions =
    typeof configureOrOptions === 'function'
      ? { configure: configureOrOptions }
      : configureOrOptions;
  const { auth = 'fixed', rateLimits = 'off', configure = (b) => b } = options;
  useTestDatabase();
  if (rateLimits !== 'off') {
    // `.env.test` puede apagarlos; esta app los pide explícitamente.
    process.env.AUTH_RATE_LIMIT_ENABLED = 'true';
  }

  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (auth === 'fixed') {
    builder = builder.overrideProvider(SESSION_RESOLVER).useFactory({
      factory: fixedUserResolver,
      inject: [DataSource, appConfig.KEY],
    });
  }
  if (rateLimits === 'off') {
    builder = builder.overrideProvider(AUTH_RATE_LIMITS).useValue(null);
  } else if (rateLimits !== 'real') {
    builder = builder.overrideProvider(AUTH_RATE_LIMITS).useValue(rateLimits);
  }
  const moduleRef = await configure(builder).compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>({
    logger: ['error', 'warn'],
  });
  setupApp(app);
  await app.init();
  await app.get(DataSource).runMigrations();
  return app;
}

/**
 * El par `fluento_session=<token>` del `Set-Cookie` de una respuesta, listo
 * para `.set('Cookie', ...)`. Falla si la respuesta no puso la cookie.
 */
export function sessionCookie(response: {
  headers: Record<string, unknown>;
}): string {
  const header = response.headers['set-cookie'];
  const cookies: string[] = Array.isArray(header)
    ? header.map(String)
    : typeof header === 'string'
      ? [header]
      : [];
  const cookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE}=`));
  if (!cookie) {
    throw new Error(`La respuesta no puso la cookie ${SESSION_COOKIE}`);
  }
  return cookie.split(';')[0];
}
