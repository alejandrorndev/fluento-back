import { join } from 'node:path';
import { loadContentFiles } from '../../content/seed/content-files.js';
import {
  PLACEMENT_FILES,
  validatePlacementContent,
} from './placement-validation.js';

const PLACEMENT_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'placement',
);

describe('contenido real de content/placement', () => {
  it('pasa la validación: 96 ítems + 16 sustitutos en los 12 archivos', async () => {
    const files = await loadContentFiles(PLACEMENT_DIR);
    expect(files.map((f) => f.file).sort()).toEqual(
      [...PLACEMENT_FILES].sort(),
    );

    const items = validatePlacementContent(files);

    expect(items.filter((i) => i.substituteFor === null)).toHaveLength(96);
    expect(items.filter((i) => i.substituteFor !== null)).toHaveLength(16);
  });
});
