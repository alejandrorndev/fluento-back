import { join } from 'node:path';
import { loadContentFiles } from '../../content/seed/content-files.js';
import { endingsOf } from '../stories.types.js';
import {
  decisionRange,
  questionRange,
  validateStoryContent,
} from './story-validation.js';

const STORIES_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'stories',
);

describe('contenido real de content/stories', () => {
  it('pasa la validación del back y trae las 6 historias del catálogo en orden', async () => {
    const stories = validateStoryContent(await loadContentFiles(STORIES_DIR));

    expect(stories.map((s) => [s.order, s.slug, s.cefrLevel])).toEqual([
      [1, 'first-day-at-work', 'A1'],
      [2, 'the-birthday-cake', 'A1'],
      [3, 'the-lost-laptop', 'A2'],
      [4, 'the-mountain-trip', 'A2'],
      [5, 'the-friday-release', 'B1'],
      [6, 'a-flat-in-dublin', 'B1'],
    ]);
    for (const story of stories) {
      const endings = endingsOf(story.nodes);
      expect(endings.length).toBeGreaterThanOrEqual(2);
      expect(endings.length).toBeLessThanOrEqual(4);
      const decisions = decisionRange(story.startNode, story.nodes);
      expect(decisions.min).toBeGreaterThanOrEqual(3);
      expect(decisions.max).toBeLessThanOrEqual(6);
      expect(
        questionRange(story.startNode, story.nodes).min,
      ).toBeGreaterThanOrEqual(2);
    }
  });
});
