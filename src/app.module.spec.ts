import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { DatabaseModule } from './database/database.module.js';

@Global()
@Module({
  providers: [
    {
      provide: DataSource,
      // Lo mínimo para que `TypeOrmModule.forFeature` cree los repositorios.
      useValue: {
        options: { type: 'postgres' },
        entityMetadatas: [],
        getRepository: () => ({}),
      },
    },
  ],
  exports: [DataSource],
})
class FakeDatabaseModule {}

describe('AppModule', () => {
  const env = {
    DATABASE_URL: 'postgres://user:pass@localhost:5432/unit',
    CORS_ORIGIN: 'http://localhost:5173',
    DEFAULT_USER_ID: '029e5e6d-fc62-48d2-bacb-3856daf09a14',
  };
  const original = { ...process.env };

  beforeAll(() => {
    // No depende de un `.env` local: las variables del proceso tienen prioridad.
    Object.assign(process.env, env);
  });

  afterAll(() => {
    process.env = original;
  });

  it('se construye', async () => {
    // Import dinámico: `ConfigModule.forRoot` valida el entorno al cargar el
    // módulo, así que las variables tienen que existir antes (en CI no hay `.env`).
    const { AppModule } = await import('./app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      // La conexión real se prueba en las pruebas de integración.
      .overrideModule(DatabaseModule)
      .useModule(FakeDatabaseModule)
      .compile();

    expect(moduleRef.get(AppModule)).toBeDefined();
    await moduleRef.close();
  });
});
