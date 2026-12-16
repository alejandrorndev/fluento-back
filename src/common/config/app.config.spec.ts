import { buildAppConfig } from './app.config.js';

describe('buildAppConfig', () => {
  it('expone las variables de entorno como configuración tipada', () => {
    const config = buildAppConfig({
      PORT: '4000',
      DATABASE_URL: 'postgres://u:p@localhost:5440/fluento-db',
      DATABASE_URL_TEST: 'postgres://u:p@localhost:5440/fluento-db-test',
      CORS_ORIGIN: 'http://localhost:5173',
      DEFAULT_USER_ID: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
      DB_MIGRATIONS_RUN: 'true',
    });

    expect(config).toEqual({
      port: 4000,
      databaseUrl: 'postgres://u:p@localhost:5440/fluento-db',
      databaseUrlTest: 'postgres://u:p@localhost:5440/fluento-db-test',
      corsOrigin: 'http://localhost:5173',
      defaultUserId: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
      cookieSecure: false,
      trustProxyHops: null,
      migrationsRun: true,
      rateLimitEnabled: true,
      gitCommit: null,
      production: false,
      mail: {
        provider: 'log',
        brevoApiKey: '',
        fromEmail: '',
        fromName: 'Fluento',
      },
    });
  });

  it('lee la configuración del correo', () => {
    expect(
      buildAppConfig({
        NODE_ENV: 'production',
        MAIL_PROVIDER: 'brevo',
        BREVO_API_KEY: 'xkeysib-1',
        MAIL_FROM_EMAIL: 'hola@fluento.app',
        MAIL_FROM_NAME: 'Fluento App',
      }),
    ).toMatchObject({
      production: true,
      mail: {
        provider: 'brevo',
        brevoApiKey: 'xkeysib-1',
        fromEmail: 'hola@fluento.app',
        fromName: 'Fluento App',
      },
    });
  });

  it('usa el puerto 3000 si PORT no está definido', () => {
    expect(buildAppConfig({}).port).toBe(3000);
  });

  it('la cookie es Secure solo con NODE_ENV=production', () => {
    expect(buildAppConfig({ NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(buildAppConfig({ NODE_ENV: 'development' }).cookieSecure).toBe(
      false,
    );
    expect(buildAppConfig({}).cookieSecure).toBe(false);
  });

  it('los límites de intentos están activos salvo con AUTH_RATE_LIMIT_ENABLED=false', () => {
    expect(buildAppConfig({}).rateLimitEnabled).toBe(true);
    expect(
      buildAppConfig({ AUTH_RATE_LIMIT_ENABLED: 'true' }).rateLimitEnabled,
    ).toBe(true);
    expect(
      buildAppConfig({ AUTH_RATE_LIMIT_ENABLED: 'false' }).rateLimitEnabled,
    ).toBe(false);
  });

  it('TRUST_PROXY_HOPS da el número de saltos de proxy', () => {
    expect(buildAppConfig({ TRUST_PROXY_HOPS: '1' }).trustProxyHops).toBe(1);
    expect(buildAppConfig({}).trustProxyHops).toBeNull();
  });

  it('gitCommit son los 7 primeros caracteres de RENDER_GIT_COMMIT, o null', () => {
    expect(
      buildAppConfig({
        RENDER_GIT_COMMIT: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
      }).gitCommit,
    ).toBe('a1b2c3d');
    expect(buildAppConfig({ RENDER_GIT_COMMIT: '' }).gitCommit).toBeNull();
    expect(buildAppConfig({}).gitCommit).toBeNull();
  });

  it('DEFAULT_USER_ID es opcional', () => {
    expect(buildAppConfig({}).defaultUserId).toBe('');
  });

  it('no migra al arrancar salvo que DB_MIGRATIONS_RUN sea true', () => {
    expect(buildAppConfig({}).migrationsRun).toBe(false);
    expect(buildAppConfig({ DB_MIGRATIONS_RUN: 'false' }).migrationsRun).toBe(
      false,
    );
  });
});
