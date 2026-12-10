import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { appConfig, type AppConfigType } from './common/config/app.config.js';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter.js';
import { ErrorResponseDto } from './common/errors/error-response.dto.js';
import { createValidationPipe } from './common/errors/validation.js';

export const API_PREFIX = 'api/v1';
export const DOCS_PATH = 'api/docs';

// `package.json` está en la raíz, tanto desde `src` como desde `dist`.
function readPackageVersion(): string {
  const raw = readFileSync(
    join(import.meta.dirname, '..', 'package.json'),
    'utf8',
  );
  return (JSON.parse(raw) as { version: string }).version;
}

/**
 * Configuración HTTP de la app. La usan `main.ts` y las pruebas de
 * integración, para que ambas levanten exactamente la misma API.
 */
export function setupApp(app: INestApplication): void {
  const config = app.get<AppConfigType>(appConfig.KEY);

  app.setGlobalPrefix(API_PREFIX);
  app.enableCors({ origin: config.corsOrigin });
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Fluento API')
      .setDescription('API de Fluento para aprender vocabulario en inglés.')
      .setVersion(readPackageVersion())
      .build(),
    { extraModels: [ErrorResponseDto] },
  );
  // Fuera del prefijo: interfaz en /api/docs y JSON en /api/docs-json.
  SwaggerModule.setup(DOCS_PATH, app, document, {
    useGlobalPrefix: false,
    jsonDocumentUrl: `${DOCS_PATH}-json`,
  });
}
