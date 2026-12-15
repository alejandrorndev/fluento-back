import type { CefrLevel } from '../common/cefr-level.js';
import type { PartOfSpeech, TopicCategory } from './content.enums.js';
import { stripMarkers } from './example-text.js';

/**
 * Reglas puras de las palabras propias (fase 2, corte 7). No dependen de Nest
 * ni de la base.
 */

/**
 * Tema especial al que van todas las palabras propias. Lo crea la migración
 * `MyWords`; no viene de `content/seed/`, así que el seed no lo cuenta ni
 * puede usar su `slug`.
 */
export const MY_WORDS_TOPIC = {
  slug: 'my-words',
  name: 'Mis palabras',
  category: 'general' as TopicCategory,
} as const;

/** Límites de los campos de una palabra propia. */
export const MY_WORD_LIMITS = {
  term: 60,
  meaningEs: 120,
  exampleEn: 300,
  exampleEs: 300,
} as const;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Marca con `{{…}}` la primera aparición de `term` en `exampleEn`, sin
 * distinguir mayúsculas y conservando cómo está escrita en la frase. Prefiere
 * una aparición como palabra completa ("cat" en "the cat", no en
 * "category"); si no hay, usa la primera en cualquier parte. Devuelve `null`
 * si la frase no contiene `term`.
 */
export function markTermInExample(
  exampleEn: string,
  term: string,
): string | null {
  const escaped = escapeRegExp(term);
  const wholeWord = new RegExp(
    `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`,
    'iu',
  );
  const match =
    wholeWord.exec(exampleEn) ?? new RegExp(escaped, 'iu').exec(exampleEn);
  if (!match) {
    return null;
  }
  const start = match.index;
  const end = start + match[0].length;
  return `${exampleEn.slice(0, start)}{{${match[0]}}}${exampleEn.slice(end)}`;
}

/** Texto sin espacios al inicio ni al final, con los espacios repetidos colapsados. */
export function cleanText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/** Texto opcional limpio: `null` si viene vacío o en blanco. */
export function cleanOptionalText(
  text: string | null | undefined,
): string | null {
  if (text === null || text === undefined) {
    return null;
  }
  const cleaned = cleanText(text);
  return cleaned === '' ? null : cleaned;
}

/** Campos guardados de una palabra propia; `exampleEn` lleva el marcador. */
export interface MyWordFields {
  term: string;
  meaningEs: string;
  partOfSpeech: PartOfSpeech;
  cefrLevel: CefrLevel;
  exampleEn: string | null;
  exampleEs: string | null;
}

/**
 * Lo que envía el usuario al crear o editar. Ausente (`undefined`): no
 * cambia; `exampleEn`/`exampleEs` null o en blanco: se quitan.
 */
export type MyWordInput = Partial<
  Omit<MyWordFields, 'exampleEn' | 'exampleEs'>
> & {
  exampleEn?: string | null;
  exampleEs?: string | null;
};

/**
 * Aplica `input` sobre `current` (al crear, una palabra vacía con el nivel
 * del usuario). El ejemplo, el enviado o el que ya tenía (sin marcas), se
 * vuelve a marcar con el `term` resultante. Devuelve `null` si el ejemplo no
 * contiene `term`.
 */
export function applyMyWordInput(
  current: MyWordFields,
  input: MyWordInput,
): MyWordFields | null {
  const term = input.term ?? current.term;
  const example =
    input.exampleEn !== undefined
      ? cleanOptionalText(input.exampleEn)
      : current.exampleEn === null
        ? null
        : stripMarkers(current.exampleEn);
  const exampleEn = example === null ? null : markTermInExample(example, term);
  if (example !== null && exampleEn === null) {
    return null;
  }
  return {
    term,
    meaningEs: input.meaningEs ?? current.meaningEs,
    partOfSpeech: input.partOfSpeech ?? current.partOfSpeech,
    cefrLevel: input.cefrLevel ?? current.cefrLevel,
    exampleEn,
    exampleEs:
      input.exampleEs !== undefined
        ? cleanOptionalText(input.exampleEs)
        : current.exampleEs,
  };
}
