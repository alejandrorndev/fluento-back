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
  MAIL_PROVIDER: 'brevo' | 'log';
  BREVO_API_KEY?: string;
  MAIL_FROM_EMAIL?: string;
  MAIL_FROM_NAME: string;
}

const postgresUrl = Joi.string().uri({ scheme: ['postgres', 'postgresql'] });

const inProduction = { is: 'production' } as const;

/** Hosts locales que en producción pueden ir sin TLS (el CI usa uno). */
const LOCAL_DB_HOSTS = new Set(['localhost', '127.0.0.1']);
const SECURE_SSL_MODES = new Set(['require', 'verify-ca', 'verify-full']);

/**
 * En producción la conexión a la base exige TLS (`sslmode`), salvo contra un
 * Postgres local. Los mensajes nunca incluyen el valor: la URL lleva la
 * contraseña.
 */
const productionDatabaseUrl = postgresUrl
  .required()
  .custom((value: string, helpers) => {
    const url = new URL(value);
    if (LOCAL_DB_HOSTS.has(url.hostname)) {
      return value;
    }
    const sslMode = url.searchParams.get('sslmode');
    return sslMode && SECURE_SSL_MODES.has(sslMode)
      ? value
      : helpers.error('database.sslmode');
  })
  .messages({
    'database.sslmode':
      '{{#label}} en producción debe incluir sslmode=require, sslmode=verify-ca o sslmode=verify-full en la query (solo se exime un host localhost o 127.0.0.1)',
  });

/**
 * En producción `CORS_ORIGIN` es el origen exacto del front: `https://`, sin
 * ruta, query ni barra final (el guard de `Origin` compara el header literal).
 */
const productionCorsOrigin = Joi.string()
  .required()
  .custom((value: string, helpers) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return helpers.error('cors.origin');
    }
    return url.protocol === 'https:' && url.origin === value
      ? value
      : helpers.error('cors.origin');
  })
  .messages({
    'cors.origin':
      '{{#label}} en producción debe ser solo el origen https del front, sin ruta ni barra final (p. ej. https://fluento-front-app.vercel.app); no se admiten "*" ni http',
  });

/** Variables de entorno que la app necesita para arrancar. */
export const envValidationSchema = Joi.object<EnvVars>({
  NODE_ENV: Joi.string()
    .valid('development', 'test', 'production')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: postgresUrl.required().when('NODE_ENV', {
    ...inProduction,
    then: productionDatabaseUrl,
  }),
  DATABASE_URL_TEST: postgresUrl.optional(),
  CORS_ORIGIN: Joi.string()
    .required()
    .when('NODE_ENV', {
      ...inProduction,
      then: productionCorsOrigin,
    }),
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
  // un entero: `true` confiaría en cualquier X-Forwarded-For. Obligatoria en
  // producción (Render detrás de Vercel: 2), para no limitar por la IP del proxy.
  TRUST_PROXY_HOPS: Joi.number()
    .integer()
    .min(0)
    .max(10)
    .when('NODE_ENV', {
      ...inProduction,
      then: Joi.required(),
      otherwise: Joi.optional(),
    })
    .messages({
      'any.required':
        '{{#label}} es obligatoria en producción: número entero de saltos de proxy de confianza (2 en Render detrás de Vercel)',
    }),
  // Correo (restablecer la contraseña). `log` solo escribe el enlace en el
  // log: sirve en local y en pruebas, y está prohibido en producción.
  MAIL_PROVIDER: Joi.when('NODE_ENV', {
    ...inProduction,
    then: Joi.string().valid('brevo').required().messages({
      'any.required':
        '{{#label}} es obligatoria en producción y debe ser brevo (MAIL_PROVIDER=log solo sirve en desarrollo y pruebas)',
      'any.only':
        '{{#label}} en producción debe ser brevo (MAIL_PROVIDER=log solo sirve en desarrollo y pruebas)',
    }),
    otherwise: Joi.string().valid('brevo', 'log').default('log'),
  }),
  // Obligatorias con MAIL_PROVIDER=brevo. Los mensajes nunca muestran la clave.
  BREVO_API_KEY: Joi.string()
    .when('MAIL_PROVIDER', {
      is: 'brevo',
      then: Joi.required(),
      otherwise: Joi.optional(),
    })
    .messages({
      'any.required':
        '{{#label}} es obligatoria con MAIL_PROVIDER=brevo: la API key de Brevo (SMTP & API → API Keys)',
    }),
  MAIL_FROM_EMAIL: Joi.string()
    .email({ tlds: { allow: false } })
    .when('MAIL_PROVIDER', {
      is: 'brevo',
      then: Joi.required(),
      otherwise: Joi.optional(),
    })
    .messages({
      'any.required':
        '{{#label}} es obligatoria con MAIL_PROVIDER=brevo: el correo remitente verificado en Brevo',
    }),
  MAIL_FROM_NAME: Joi.string().max(70).default('Fluento'),
});
