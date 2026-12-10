import Joi from 'joi';

export interface EnvVars {
  PORT: number;
  DATABASE_URL: string;
  DATABASE_URL_TEST?: string;
  CORS_ORIGIN: string;
  DEFAULT_USER_ID: string;
  DB_MIGRATIONS_RUN: boolean;
}

const postgresUrl = Joi.string().uri({ scheme: ['postgres', 'postgresql'] });

/** Variables de entorno que la app necesita para arrancar. */
export const envValidationSchema = Joi.object<EnvVars>({
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: postgresUrl.required(),
  DATABASE_URL_TEST: postgresUrl.optional(),
  CORS_ORIGIN: Joi.string().required(),
  DEFAULT_USER_ID: Joi.string().guid().required(),
  // En desarrollo, `true` aplica las migraciones pendientes al arrancar (y en
  // cada recarga de `pnpm start:dev`).
  DB_MIGRATIONS_RUN: Joi.boolean().default(false),
});
