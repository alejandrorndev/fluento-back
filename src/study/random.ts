import type { Random } from './exercise.rules.js';

/**
 * Token de la fuente de azar de la sesión de estudio (mezcla de ejercicios,
 * opciones y palabras nuevas). En la app es `Math.random`; las pruebas lo
 * reemplazan para que el plan sea determinista.
 */
export const RANDOM = Symbol('RANDOM');

export const randomProvider = {
  provide: RANDOM,
  useValue: (() => Math.random()) satisfies Random,
};
