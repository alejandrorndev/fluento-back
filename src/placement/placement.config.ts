import type {
  PlacementBlock,
  PlacementForm,
  PlacementLevel,
  PlacementSkill,
} from './placement.enums.js';

/** Cuántos ítems de cada habilidad hay en un nivel (las que faltan son 0). */
export type SkillCounts = Partial<Record<PlacementSkill, number>>;

/** Distribución de un grupo de ítems: habilidades por nivel. */
export type LevelDistribution = Partial<Record<PlacementLevel, SkillCounts>>;

/** Etapa 2: por cada nivel del bloque, 2 + 2 + 1 + 1 = 6 ítems. */
const STAGE2_LEVEL: SkillCounts = {
  grammar: 2,
  vocabulary: 2,
  reading: 1,
  listening: 1,
};

/**
 * Constantes del examen de nivel (spec fase 7, Parte B). Los umbrales salen
 * del diseño, no de datos: viven aquí para ajustarlos sin tocar la lógica.
 */
export const placementConfig = {
  /** Niveles de cada bloque de la etapa 2, del inferior al superior. */
  blockLevels: {
    low: ['A1', 'A2'],
    medium: ['A2', 'B1'],
    high: ['B1', 'B2'],
  } satisfies Record<PlacementBlock, readonly PlacementLevel[]>,

  /** Opciones de cada ítem. */
  optionsCount: 4,

  /**
   * Distribución exacta del banco. Etapa 1: por forma, 3 ítems por nivel
   * (gramática, vocabulario y uno de comprensión que alterna lectura y
   * escucha por nivel y por forma). Etapa 2: por forma, bloque y nivel.
   */
  distribution: {
    stage1: {
      A: {
        A1: { grammar: 1, vocabulary: 1, listening: 1 },
        A2: { grammar: 1, vocabulary: 1, reading: 1 },
        B1: { grammar: 1, vocabulary: 1, listening: 1 },
        B2: { grammar: 1, vocabulary: 1, reading: 1 },
      },
      B: {
        A1: { grammar: 1, vocabulary: 1, reading: 1 },
        A2: { grammar: 1, vocabulary: 1, listening: 1 },
        B1: { grammar: 1, vocabulary: 1, reading: 1 },
        B2: { grammar: 1, vocabulary: 1, listening: 1 },
      },
    } satisfies Record<PlacementForm, LevelDistribution>,
    stage2: {
      A: {
        low: { A1: STAGE2_LEVEL, A2: STAGE2_LEVEL },
        medium: { A2: STAGE2_LEVEL, B1: STAGE2_LEVEL },
        high: { B1: STAGE2_LEVEL, B2: STAGE2_LEVEL },
      },
      B: {
        low: { A1: STAGE2_LEVEL, A2: STAGE2_LEVEL },
        medium: { A2: STAGE2_LEVEL, B1: STAGE2_LEVEL },
        high: { B1: STAGE2_LEVEL, B2: STAGE2_LEVEL },
      },
    } satisfies Record<
      PlacementForm,
      Record<PlacementBlock, LevelDistribution>
    >,
  },

  /** Enrutamiento por aciertos de la etapa 1 (12 ítems), en orden. */
  routing: [
    { block: 'low', minCorrect: 0, maxCorrect: 4 },
    { block: 'medium', minCorrect: 5, maxCorrect: 8 },
    { block: 'high', minCorrect: 9, maxCorrect: 12 },
  ] satisfies readonly {
    block: PlacementBlock;
    minCorrect: number;
    maxCorrect: number;
  }[],

  /** Un nivel se aprueba con al menos este porcentaje de aciertos. */
  passPercent: 65,

  /**
   * Sin "huecos": un nivel inferior con al menos `minItems` preguntados debe
   * tener al menos `minPercent` de aciertos. Con menos ítems (los 3 de la
   * etapa 1) no hay datos para exigirlo.
   */
  gap: { minPercent: 50, minItems: 6 },

  /** Días entre un intento terminado y el siguiente. */
  cooldownDays: 7,

  /** Un intento abierto más de estas horas se marca `abandoned`. */
  attemptExpiryHours: 24,

  /**
   * Tope del tiempo de respuesta que guarda el servidor (`ms_to_answer`):
   * una pausa larga no infla las estadísticas de calibración.
   */
  maxMsToAnswer: 10 * 60 * 1000,

  /** Palabras máximas del `passage` de lectura, por nivel. */
  passageMaxWords: { A1: 40, A2: 60, B1: 80, B2: 100 } satisfies Record<
    PlacementLevel,
    number
  >,

  /** Palabras del `audioText` de escucha (mínimo y máximo), por nivel. */
  audioTextWords: {
    A1: { min: 6, max: 10 },
    A2: { min: 8, max: 14 },
    B1: { min: 12, max: 20 },
    B2: { min: 15, max: 25 },
  } satisfies Record<PlacementLevel, { min: number; max: number }>,
} as const;

/** `ceil(percent% de asked)` con aritmética entera (sin errores de coma). */
function minCorrect(asked: number, percent: number): number {
  return Math.ceil((asked * percent) / 100);
}

/** Aciertos mínimos para aprobar un nivel con `asked` ítems preguntados. */
export function minCorrectToPass(asked: number): number {
  return minCorrect(asked, placementConfig.passPercent);
}

/**
 * Aciertos mínimos para que un nivel inferior no sea un hueco; `null` si se
 * preguntaron muy pocos ítems para exigirlo.
 */
export function minCorrectToAvoidGap(asked: number): number | null {
  const { minItems, minPercent } = placementConfig.gap;
  return asked >= minItems ? minCorrect(asked, minPercent) : null;
}

/** Bloque de la etapa 2 según los aciertos de la etapa 1. */
export function routeForStage1(correct: number): PlacementBlock {
  const route = placementConfig.routing.find(
    (r) => correct >= r.minCorrect && correct <= r.maxCorrect,
  );
  if (!route) {
    throw new RangeError(`aciertos de la etapa 1 fuera de rango: ${correct}`);
  }
  return route.block;
}
