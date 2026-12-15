import Joi from 'joi';

export interface EnvVars {
  NODE_ENV: 'development' | 'test' | 'production';
  PORT: number;
  DATABASE_URL: string;
  DATABASE_URL_TEST?: string;
  CORS_ORIGIN: string;
  DEFAULT_USER_ID?: string;
  DB_MIGRATIONS_RUN: boolean;
  AUTH_RATE_LIMIT_ENABLED: boolean;
  TRUST_PROXY_HOPS?: number;
}

const postgresUrl = Joi.string().uri({ scheme: ['postgres', 'postgresql'] });

/** Variables de entorno que la app necesita para arrancar. */
export const envValidationSchema = Joi.object<EnvVars>({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: postgresUrl.required(),
  DATABASE_URL_TEST: postgresUrl.optional(),
  CORS_ORIGIN: Joi.string().required(),
  // Opcional (fase 5): solo habilita "Continuar como …" con el usuario fijo.
  // Es solo para desarrollo local: en producción está prohibido.
  DEFAULT_USER_ID: Joi.string().guid().when('NODE_ENV', {
    is: 'production',
    then: Joi.forbidden(),
    otherwise: Joi.optional(),
  }),
  // En desarrollo, `true` aplica las migraciones pendientes al arrancar (y en
  // cada recarga de `pnpm start:dev`).
  DB_MIGRATIONS_RUN: Joi.boolean().default(false),
  // `false` desactiva los límites de intentos (lo usa `.env.test`).
  // En producción no se pueden apagar.
  AUTH_RATE_LIMIT_ENABLED: Joi.boolean()
    .default(true)
    .when('NODE_ENV', { is: 'production', then: Joi.valid(true) }),
  // Saltos de proxy de confianza para `req.ip` (Express `trust proxy`). Solo
  // un entero: `true` confiaría en cualquier X-Forwarded-For.
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).max(10).optional(),
});
