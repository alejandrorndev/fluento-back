/** Categoría de un tema. */
export const TOPIC_CATEGORIES = ['general', 'work'] as const;
export type TopicCategory = (typeof TOPIC_CATEGORIES)[number];

/** Tipo de palabra; `phrase` agrupa las expresiones de varias palabras. */
export const PARTS_OF_SPEECH = [
  'noun',
  'verb',
  'adjective',
  'adverb',
  'phrase',
] as const;
export type PartOfSpeech = (typeof PARTS_OF_SPEECH)[number];

/** Origen de una palabra. En las fases 0 y 1, siempre `seed`. */
export const WORD_SOURCES = ['seed', 'user', 'ai'] as const;
export type WordSource = (typeof WORD_SOURCES)[number];
