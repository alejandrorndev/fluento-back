import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { APP_VERSION } from './common/app-version.js';
import { appConfig, type AppConfigType } from './common/config/app.config.js';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { ErrorResponseDto } from './common/errors/error-response.dto.js';
import { createValidationPipe } from './common/errors/validation.js';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';

/**
 * Configuración HTTP de la app. La usan `main.ts` y las pruebas de
 * integración, para que ambas levanten exactamente la misma API.
 */
export function setupApp(app: INestApplication): void {
  const config = app.get<AppConfigType>(appConfig.KEY);

  if (config.trustProxyHops !== null) {
    // `req.ip` sale de X-Forwarded-For solo a través de N proxies de confianza.
    (
      app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }
    ).set('trust proxy', config.trustProxyHops);
  }
  app.setGlobalPrefix(API_PREFIX);
  // La cookie de sesión exige `credentials` y un origen exacto (no `*`).
  app.enableCors({ origin: config.corsOrigin, credentials: true });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Fluento API')
      .setDescription('API de Fluento para aprender vocabulario en inglés.')
      .setVersion(APP_VERSION)
      .build(),
    { extraModels: [ErrorResponseDto] },
  );
  // Fuera del prefijo: interfaz en /api/docs y JSON en /api/docs-json.
  SwaggerModule.setup(DOCS_PATH, app, document, {
    useGlobalPrefix: false,
    jsonDocumentUrl: `${DOCS_PATH}-json`,
  });
}
