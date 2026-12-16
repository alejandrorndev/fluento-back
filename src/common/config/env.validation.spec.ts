import { envValidationSchema } from './env.validation.js';

const validEnv = {
  DATABASE_URL: 'postgres://postgres:secret@localhost:5440/fluento-db',
  CORS_ORIGIN: 'http://localhost:5173',
  DEFAULT_USER_ID: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
};

/** Un entorno de producción válido (Render detrás de Vercel, base en Neon). */
const productionEnv = {
  NODE_ENV: 'production',
  DATABASE_URL:
    'postgres://fluento:s3cr3t-pass@ep-x.us-east-2.aws.neon.tech/fluento?sslmode=verify-full',
  CORS_ORIGIN: 'https://fluento-front-app.vercel.app',
  TRUST_PROXY_HOPS: '2',
  MAIL_PROVIDER: 'brevo',
  BREVO_API_KEY: 'xkeysib-s3cr3t-key',
  MAIL_FROM_EMAIL: 'hola@fluento.app',
};

/** Valida como lo hace `ConfigModule` (todos los errores juntos). */
function validateAll(env: Record<string, string>) {
  return envValidationSchema.validate(env, {
    abortEarly: false,
    allowUnknown: true,
  });
}

describe('envValidationSchema', () => {
  it('acepta un entorno válido y da valor por defecto a PORT', () => {
    const result = envValidationSchema.validate(validEnv);

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      ...validEnv,
      PORT: 3000,
      DB_MIGRATIONS_RUN: false,
      AUTH_RATE_LIMIT_ENABLED: true,
      MAIL_PROVIDER: 'log',
      MAIL_FROM_NAME: 'Fluento',
    });
  });

  it('convierte DB_MIGRATIONS_RUN a booleano y rechaza otros valores', () => {
    const ok = envValidationSchema.validate({
      ...validEnv,
      DB_MIGRATIONS_RUN: 'true',
    });
    expect(ok.error).toBeUndefined();
    expect(ok.value).toMatchObject({ DB_MIGRATIONS_RUN: true });

    const { error } = envValidationSchema.validate({
      ...validEnv,
      DB_MIGRATIONS_RUN: 'quizas',
    });
    expect(error).toBeDefined();
  });

  it('AUTH_RATE_LIMIT_ENABLED es booleano y por defecto true', () => {
    expect(envValidationSchema.validate(validEnv).value).toMatchObject({
      AUTH_RATE_LIMIT_ENABLED: true,
    });
    const off = envValidationSchema.validate({
      ...validEnv,
      AUTH_RATE_LIMIT_ENABLED: 'false',
    });
    expect(off.error).toBeUndefined();
    expect(off.value).toMatchObject({ AUTH_RATE_LIMIT_ENABLED: false });
    expect(
      envValidationSchema.validate({
        ...validEnv,
        AUTH_RATE_LIMIT_ENABLED: 'quizas',
      }).error,
    ).toBeDefined();
  });

  it('convierte PORT a número', () => {
    const result = envValidationSchema.validate({
      ...validEnv,
      PORT: '4000',
    });

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({ PORT: 4000 });
  });

  it('rechaza la falta de DATABASE_URL', () => {
    const { DATABASE_URL: _omitted, ...env } = validEnv;

    const { error } = envValidationSchema.validate(env);

    expect(error?.message).toContain('"DATABASE_URL" is required');
  });

  it('NODE_ENV solo acepta development, test o production', () => {
    for (const NODE_ENV of ['development', 'test']) {
      expect(
        envValidationSchema.validate({ ...validEnv, NODE_ENV }).error,
      ).toBeUndefined();
    }
    expect(envValidationSchema.validate(productionEnv).error).toBeUndefined();
    expect(
      envValidationSchema.validate({ ...validEnv, NODE_ENV: 'prod' }).error,
    ).toBeDefined();
  });

  it('en producción prohíbe DEFAULT_USER_ID', () => {
    const { error } = envValidationSchema.validate({
      ...productionEnv,
      DEFAULT_USER_ID: validEnv.DEFAULT_USER_ID,
    });

    expect(error?.message).toContain('"DEFAULT_USER_ID" is not allowed');
  });

  it('en producción no se pueden apagar los límites de intentos', () => {
    const { DEFAULT_USER_ID: _omitted, ...env } = validEnv;

    expect(
      envValidationSchema.validate({
        ...productionEnv,
        AUTH_RATE_LIMIT_ENABLED: 'false',
      }).error,
    ).toBeDefined();
    expect(
      envValidationSchema.validate({
        ...env,
        NODE_ENV: 'development',
        AUTH_RATE_LIMIT_ENABLED: 'false',
      }).error,
    ).toBeUndefined();
  });

  it('TRUST_PROXY_HOPS es un entero (nunca true)', () => {
    expect(
      envValidationSchema.validate({ ...validEnv, TRUST_PROXY_HOPS: '1' })
        .value,
    ).toMatchObject({ TRUST_PROXY_HOPS: 1 });
    for (const TRUST_PROXY_HOPS of ['true', '1.5', '-1']) {
      expect(
        envValidationSchema.validate({ ...validEnv, TRUST_PROXY_HOPS }).error,
      ).toBeDefined();
    }
  });

  it('DEFAULT_USER_ID es opcional', () => {
    const { DEFAULT_USER_ID: _omitted, ...env } = validEnv;

    expect(envValidationSchema.validate(env).error).toBeUndefined();
  });

  it('rechaza un DEFAULT_USER_ID que no es UUID', () => {
    const { error } = envValidationSchema.validate({
      ...validEnv,
      DEFAULT_USER_ID: 'usuario-1',
    });

    expect(error?.message).toContain('"DEFAULT_USER_ID" must be a valid GUID');
  });

  describe('correo', () => {
    it('MAIL_PROVIDER es log por defecto y no exige Brevo', () => {
      const result = validateAll(validEnv);
      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({
        MAIL_PROVIDER: 'log',
        MAIL_FROM_NAME: 'Fluento',
      });
    });

    it('MAIL_PROVIDER solo acepta brevo o log', () => {
      expect(
        validateAll({ ...validEnv, MAIL_PROVIDER: 'smtp' }).error,
      ).toBeDefined();
    });

    it('con brevo exige BREVO_API_KEY y MAIL_FROM_EMAIL', () => {
      const { error } = validateAll({ ...validEnv, MAIL_PROVIDER: 'brevo' });

      expect(error?.details.map((d) => d.path.join('.'))).toEqual([
        'BREVO_API_KEY',
        'MAIL_FROM_EMAIL',
      ]);
      expect(error?.message).toContain(
        '"BREVO_API_KEY" es obligatoria con MAIL_PROVIDER=brevo',
      );
      expect(error?.message).toContain(
        '"MAIL_FROM_EMAIL" es obligatoria con MAIL_PROVIDER=brevo',
      );
    });

    it('MAIL_FROM_EMAIL debe ser un correo', () => {
      expect(
        validateAll({
          ...validEnv,
          MAIL_PROVIDER: 'brevo',
          BREVO_API_KEY: 'k',
          MAIL_FROM_EMAIL: 'no-es-correo',
        }).error,
      ).toBeDefined();
    });

    it('acepta brevo completo con un nombre de remitente propio', () => {
      const result = validateAll({
        ...validEnv,
        MAIL_PROVIDER: 'brevo',
        BREVO_API_KEY: 'k',
        MAIL_FROM_EMAIL: 'hola@fluento.app',
        MAIL_FROM_NAME: 'Fluento App',
      });
      expect(result.error).toBeUndefined();
      expect(result.value).toMatchObject({ MAIL_FROM_NAME: 'Fluento App' });
    });
  });

  describe('en producción', () => {
    it('acepta Neon con sslmode seguro, CORS https y TRUST_PROXY_HOPS', () => {
      for (const sslmode of ['require', 'verify-ca', 'verify-full']) {
        const result = validateAll({
          ...productionEnv,
          DATABASE_URL: `postgres://u:p@db.example.com:5432/app?sslmode=${sslmode}`,
        });
        expect(result.error).toBeUndefined();
      }
      expect(validateAll(productionEnv).value).toMatchObject({
        TRUST_PROXY_HOPS: 2,
      });
    });

    it('acepta un Postgres local sin sslmode (CI)', () => {
      for (const host of ['localhost', '127.0.0.1']) {
        expect(
          validateAll({
            ...productionEnv,
            DATABASE_URL: `postgres://postgres:postgres@${host}:5432/fluento`,
          }).error,
        ).toBeUndefined();
      }
    });

    it.each([
      ['*'],
      ['http://fluento-front-app.vercel.app'],
      ['https://fluento-front-app.vercel.app/'],
      ['https://fluento-front-app.vercel.app/app'],
      ['https://fluento-front-app.vercel.app?x=1'],
      ['fluento-front-app.vercel.app'],
    ])('rechaza CORS_ORIGIN=%s', (CORS_ORIGIN) => {
      const { error } = validateAll({ ...productionEnv, CORS_ORIGIN });

      expect(error?.message).toContain(
        '"CORS_ORIGIN" en producción debe ser solo el origen https del front',
      );
    });

    it('exige MAIL_PROVIDER=brevo', () => {
      const { MAIL_PROVIDER: _omitted, ...env } = productionEnv;

      expect(validateAll(env).error?.message).toContain(
        '"MAIL_PROVIDER" es obligatoria en producción y debe ser brevo',
      );
      expect(
        validateAll({ ...productionEnv, MAIL_PROVIDER: 'log' }).error?.message,
      ).toContain('"MAIL_PROVIDER" en producción debe ser brevo');
    });

    it('exige BREVO_API_KEY sin mostrar su valor en otros errores', () => {
      const { BREVO_API_KEY: _omitted, ...env } = productionEnv;

      expect(validateAll(env).error?.message).toContain(
        '"BREVO_API_KEY" es obligatoria con MAIL_PROVIDER=brevo',
      );
      const { error } = validateAll({ ...productionEnv, CORS_ORIGIN: '*' });
      expect(error?.message).not.toContain(productionEnv.BREVO_API_KEY);
    });

    it('exige TRUST_PROXY_HOPS', () => {
      const { TRUST_PROXY_HOPS: _omitted, ...env } = productionEnv;

      expect(validateAll(env).error?.message).toContain(
        '"TRUST_PROXY_HOPS" es obligatoria en producción',
      );
    });

    it.each([
      ['sin sslmode', ''],
      ['con sslmode=disable', '?sslmode=disable'],
      ['con sslmode=prefer', '?sslmode=prefer'],
    ])('rechaza DATABASE_URL remota %s', (_case, query) => {
      const { error } = validateAll({
        ...productionEnv,
        DATABASE_URL: `postgres://fluento:s3cr3t-pass@ep-x.neon.tech/fluento${query}`,
      });

      expect(error?.message).toContain(
        '"DATABASE_URL" en producción debe incluir sslmode=require',
      );
    });

    it('el error de DATABASE_URL no muestra la URL ni la contraseña', () => {
      const { error } = validateAll({
        ...productionEnv,
        DATABASE_URL: 'postgres://fluento:s3cr3t-pass@ep-x.neon.tech/fluento',
      });

      expect(error).toBeDefined();
      expect(error?.message).not.toContain('s3cr3t-pass');
      expect(error?.message).not.toContain('ep-x.neon.tech');
      for (const detail of error?.details ?? []) {
        expect(detail.message).not.toContain('s3cr3t-pass');
      }
    });

    it('reporta todos los errores juntos', () => {
      const { TRUST_PROXY_HOPS: _omitted, ...env } = productionEnv;
      const { error } = validateAll({
        ...env,
        DATABASE_URL: 'postgres://fluento:s3cr3t-pass@ep-x.neon.tech/fluento',
        CORS_ORIGIN: '*',
      });

      expect(error?.details.map((d) => d.path.join('.'))).toEqual([
        'DATABASE_URL',
        'CORS_ORIGIN',
        'TRUST_PROXY_HOPS',
      ]);
    });

    it('fuera de producción no cambia nada', () => {
      for (const NODE_ENV of ['development', 'test']) {
        expect(
          validateAll({
            NODE_ENV,
            DATABASE_URL: 'postgres://u:p@db.example.com/app',
            CORS_ORIGIN: 'http://localhost:5173',
          }).error,
        ).toBeUndefined();
      }
    });
  });
});
