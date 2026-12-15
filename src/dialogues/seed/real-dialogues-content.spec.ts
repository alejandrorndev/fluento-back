import { join } from 'node:path';
import { loadContentFiles } from '../../content/seed/content-files.js';
import { turnRange, validateDialogueContent } from './dialogue-validation.js';

const DIALOGUES_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'dialogues',
);

describe('contenido real de content/dialogues', () => {
  it('pasa la validación y trae los 12 diálogos del catálogo en orden', async () => {
    const dialogues = validateDialogueContent(
      await loadContentFiles(DIALOGUES_DIR),
    );

    expect(
      dialogues.map((d) => [d.order, d.slug, d.cefrLevel, d.category]),
    ).toEqual([
      [1, 'coffee-order', 'A1', 'daily'],
      [2, 'meet-a-coworker', 'A1', 'work'],
      [3, 'hotel-check-in', 'A1', 'daily'],
      [4, 'restaurant-dinner', 'A2', 'daily'],
      [5, 'daily-standup', 'A2', 'work'],
      [6, 'asking-directions', 'A2', 'daily'],
      [7, 'job-interview-intro', 'B1', 'work'],
      [8, 'bug-report-call', 'B1', 'work'],
      [9, 'doctor-appointment', 'B1', 'daily'],
      [10, 'airport-problem', 'B1', 'daily'],
      [11, 'salary-negotiation', 'B2', 'work'],
      [12, 'client-demo', 'B2', 'work'],
    ]);
    for (const dialogue of dialogues) {
      const { min, max } = turnRange(dialogue.startNode, dialogue.nodes);
      expect(min).toBeGreaterThanOrEqual(4);
      expect(max).toBeLessThanOrEqual(8);
    }
  });
});
