import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadContentFiles } from './content-files.js';
import { ContentValidationError } from './content-validation.js';

describe('loadContentFiles', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fluento-content-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('lee solo los .json, en orden alfabético', async () => {
    await writeFile(join(dir, 'travel.json'), '{"slug":"travel"}');
    await writeFile(join(dir, 'food.json'), '{"slug":"food"}');
    await writeFile(join(dir, 'notes.txt'), 'no es contenido');

    await expect(loadContentFiles(dir)).resolves.toEqual([
      { file: 'food.json', data: { slug: 'food' } },
      { file: 'travel.json', data: { slug: 'travel' } },
    ]);
  });

  it('reporta el archivo con JSON mal formado', async () => {
    await writeFile(join(dir, 'food.json'), '{ "slug": ');

    const result = loadContentFiles(dir);

    await expect(result).rejects.toBeInstanceOf(ContentValidationError);
    await expect(result).rejects.toMatchObject({
      issues: [
        expect.objectContaining({ file: 'food.json', field: '(archivo)' }),
      ],
    });
  });
});
