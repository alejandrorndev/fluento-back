/** Tipo de ítem de Escuchar: elegir lo que se oyó o escribirlo. */
export const LISTENING_ITEM_TYPES = ['choose', 'dictation'] as const;
export type ListeningItemType = (typeof LISTENING_ITEM_TYPES)[number];

/** Estado de una sesión de Escuchar. */
export const LISTENING_SESSION_STATUSES = [
  'active',
  'completed',
  'abandoned',
] as const;
export type ListeningSessionStatus =
  (typeof LISTENING_SESSION_STATUSES)[number];
