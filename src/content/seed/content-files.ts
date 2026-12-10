import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type ContentFile,
  ContentValidationError,
} from './content-validation.js';

/** Carpeta del contenido precargado, relativa a la raíz del proyecto. */
export const DEFAULT_CONTENT_DIR = 'content/seed';

/**
 * Lee los `*.json` de la carpeta, en orden alfabético. Un archivo con JSON
 * mal formado es un error de contenido como cualquier otro.
 */
export async function loadContentFiles(dir: string): Promise<ContentFile[]> {
  const names = (await readdir(dir))
    .filter((name) => name.endsWith('.json'))
    .sort();

  const files: ContentFile[] = [];
  for (const file of names) {
    const text = await readFile(join(dir, file), 'utf8');
    try {
      files.push({ file, data: JSON.parse(text) as unknown });
    } catch (error) {
      throw new ContentValidationError([
        {
          file,
          field: '(archivo)',
          message: `JSON mal formado: ${error instanceof Error ? error.message : String(error)}`,
        },
      ]);
    }
  }
  return files;
}
