/**
 * Nivel de juego (spec 4.6). Reglas puras: sin Nest, sin base de datos.
 */

/** Puntos por "escalón" de la fórmula de nivel. */
const POINTS_PER_STEP = 100;

/** Nivel de juego para un total de puntos: `floor(sqrt(points / 100)) + 1`. */
export function levelForPoints(points: number): number {
  return Math.floor(Math.sqrt(Math.max(0, points) / POINTS_PER_STEP)) + 1;
}

/** Puntos con los que empieza `level`: `100 * (level - 1)^2`. */
export function pointsForLevel(level: number): number {
  return POINTS_PER_STEP * (level - 1) ** 2;
}
