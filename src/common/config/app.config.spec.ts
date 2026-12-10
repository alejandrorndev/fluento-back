import { buildAppConfig } from './app.config.js';

describe('buildAppConfig', () => {
  it('expone las variables de entorno como configuración tipada', () => {
    const config = buildAppConfig({
      PORT: '4000',
      DATABASE_URL: 'postgres://u:p@localhost:5440/fluento-db',
      DATABASE_URL_TEST: 'postgres://u:p@localhost:5440/fluento-db-test',
      CORS_ORIGIN: 'http://localhost:5173',
      DEFAULT_USER_ID: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
    });

    expect(config).toEqual({
      port: 4000,
      databaseUrl: 'postgres://u:p@localhost:5440/fluento-db',
      databaseUrlTest: 'postgres://u:p@localhost:5440/fluento-db-test',
      corsOrigin: 'http://localhost:5173',
      defaultUserId: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
    });
  });

  it('usa el puerto 3000 si PORT no está definido', () => {
    expect(buildAppConfig({}).port).toBe(3000);
  });
});
