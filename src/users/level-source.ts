/**
 * De dónde salió el nivel de inglés del usuario (fase 7):
 *
 * - `default`: el que puso la app (A1 al crear el usuario, o el que conservó
 *   la migración `UserLevelDefaults` a quien ya tenía palabras por encima de
 *   A2 empezadas);
 * - `manual`: lo eligió el usuario (`PATCH /me`);
 * - `placement`: lo fijó el examen de nivel.
 */
export const LEVEL_SOURCES = ['default', 'manual', 'placement'] as const;

export type LevelSource = (typeof LEVEL_SOURCES)[number];
