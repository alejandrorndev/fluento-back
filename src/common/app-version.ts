import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// `package.json` está en la raíz, tanto desde `src/common` como desde `dist/common`.
function readPackageVersion(): string {
  const raw = readFileSync(
    join(import.meta.dirname, '..', '..', 'package.json'),
    'utf8',
  );
  return (JSON.parse(raw) as { version: string }).version;
}

/**
 * Versión de la API (`version` de `package.json`, la que sube release-please).
 * Se lee una sola vez, al cargar el módulo.
 */
export const APP_VERSION: string = readPackageVersion();
