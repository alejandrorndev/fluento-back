import { join } from 'node:path';
import { loadContentFiles } from './content-files.js';
import { validateContent } from './content-validation.js';

// El contenido real de `content/seed/` (spec 3.4 y plan del corte 2, C4).
const CONTENT_DIR = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'content',
  'seed',
);

const EXPECTED_TOPICS = {
  'daily-routine': { name: 'Rutina diaria', category: 'general' },
  travel: { name: 'Viajes', category: 'general' },
  food: { name: 'Comida y restaurantes', category: 'general' },
  health: { name: 'Salud', category: 'general' },
  'opinions-emotions': { name: 'Opiniones y emociones', category: 'general' },
  'home-city': { name: 'Casa y ciudad', category: 'general' },
  meetings: { name: 'Reuniones', category: 'work' },
  'email-communication': { name: 'Correos y comunicación', category: 'work' },
  'software-development': { name: 'Desarrollo de software', category: 'work' },
  'project-management': { name: 'Gestión de proyectos', category: 'work' },
  'job-interviews': { name: 'Entrevistas de trabajo', category: 'work' },
  'office-talk': { name: 'Conversación de oficina', category: 'work' },
};

describe('contenido real de content/seed', () => {
  it('pasa la validación del seed', async () => {
    const files = await loadContentFiles(CONTENT_DIR);

    expect(() => validateContent(files)).not.toThrow();
  });

  it('tiene los 12 temas del plan, cada uno con 25 palabras: 5 A2, 14 B1 y 6 B2', async () => {
    const topics = validateContent(await loadContentFiles(CONTENT_DIR));

    const summary = Object.fromEntries(
      topics.map((topic) => [
        topic.slug,
        {
          name: topic.name,
          category: topic.category,
          words: topic.words.length,
          levels: {
            A2: topic.words.filter((w) => w.cefrLevel === 'A2').length,
            B1: topic.words.filter((w) => w.cefrLevel === 'B1').length,
            B2: topic.words.filter((w) => w.cefrLevel === 'B2').length,
          },
        },
      ]),
    );

    expect(summary).toEqual(
      Object.fromEntries(
        Object.entries(EXPECTED_TOPICS).map(([slug, topic]) => [
          slug,
          { ...topic, words: 25, levels: { A2: 5, B1: 14, B2: 6 } },
        ]),
      ),
    );
  });
});
