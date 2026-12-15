import { envValidationSchema } from './env.validation.js';

const validEnv = {
  DATABASE_URL: 'postgres://postgres:secret@localhost:5440/fluento-db',
  CORS_ORIGIN: 'http://localhost:5173',
  DEFAULT_USER_ID: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
};

describe('envValidationSchema', () => {
  it('acepta un entorno válido y da valor por defecto a PORT', () => {
    const result = envValidationSchema.validate(validEnv);

    expect(result.error).toBeUndefined();
    expect(result.value).toMatchObject({
      ...validEnv,
      PORT: 3000,
      DB_MIGRATIONS_RUN: false,
      AUTH_RATE_LIMIT_ENABLED: true,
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
    for (const NODE_ENV of ['development', 'test', 'production']) {
      const { DEFAULT_USER_ID: _omitted, ...env } = validEnv;
      expect(
        envValidationSchema.validate({ ...env, NODE_ENV }).error,
      ).toBeUndefined();
    }
    expect(
      envValidationSchema.validate({ ...validEnv, NODE_ENV: 'prod' }).error,
    ).toBeDefined();
  });

  it('en producción prohíbe DEFAULT_USER_ID', () => {
    const { error } = envValidationSchema.validate({
      ...validEnv,
      NODE_ENV: 'production',
    });

    expect(error?.message).toContain('"DEFAULT_USER_ID" is not allowed');
  });

  it('en producción no se pueden apagar los límites de intentos', () => {
    const { DEFAULT_USER_ID: _omitted, ...env } = validEnv;

    expect(
      envValidationSchema.validate({
        ...env,
        NODE_ENV: 'production',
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
});
