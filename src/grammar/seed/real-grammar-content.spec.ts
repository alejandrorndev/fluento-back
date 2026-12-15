import { join } from 'node:path';
import { loadContentFiles } from '../../content/seed/content-files.js';
import { validateGrammarContent } from './grammar-validation.js';

const GRAMMAR_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'grammar',
);

describe('contenido real de content/grammar', () => {
  it('pasa la validación y trae las 12 lecciones en orden', async () => {
    const lessons = validateGrammarContent(await loadContentFiles(GRAMMAR_DIR));

    expect(lessons.map((l) => [l.order, l.slug, l.cefrLevel])).toEqual([
      [1, 'verb-to-be', 'A1'],
      [2, 'articles', 'A1'],
      [3, 'present-simple', 'A1'],
      [4, 'prepositions-time-place', 'A1'],
      [5, 'present-continuous', 'A2'],
      [6, 'past-simple', 'A2'],
      [7, 'comparatives-superlatives', 'A2'],
      [8, 'future-will-going-to', 'A2'],
      [9, 'modals', 'B1'],
      [10, 'present-perfect', 'B1'],
      [11, 'conditionals-0-1', 'B1'],
      [12, 'passive-voice', 'B1'],
    ]);
    for (const lesson of lessons) {
      expect(lesson.exercises).toHaveLength(10);
    }
  });
});
