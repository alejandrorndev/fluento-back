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
    expect(result.value).toMatchObject({ ...validEnv, PORT: 3000 });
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

  it('rechaza un DEFAULT_USER_ID que no es UUID', () => {
    const { error } = envValidationSchema.validate({
      ...validEnv,
      DEFAULT_USER_ID: 'usuario-1',
    });

    expect(error?.message).toContain('"DEFAULT_USER_ID" must be a valid GUID');
  });
});
