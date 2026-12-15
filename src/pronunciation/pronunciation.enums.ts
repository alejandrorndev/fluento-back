/** Estado de una sesión de pronunciación. */
export const PRONUNCIATION_SESSION_STATUSES = [
  'active',
  'completed',
  'abandoned',
] as const;
export type PronunciationSessionStatus =
  (typeof PRONUNCIATION_SESSION_STATUSES)[number];

/** Tipo de ítem: una palabra (o expresión) o una frase corta. */
export const PRONUNCIATION_ITEM_KINDS = ['word', 'phrase'] as const;
export type PronunciationItemKind = (typeof PRONUNCIATION_ITEM_KINDS)[number];

/** Calidad de un intento (ver `scoring.ts`). */
export const PRONUNCIATION_QUALITIES = ['excellent', 'good', 'retry'] as const;
