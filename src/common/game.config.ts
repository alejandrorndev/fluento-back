/**
 * Constantes del juego (spec 4.1–4.5). Las reglas puras las leen de aquí;
 * no dependen de Nest ni del entorno.
 */
export const gameConfig = {
  session: {
    maxExercises: 15,
    maxRetriesPerWord: 1,
    /**
     * Palabras nuevas de una sesión `extra`. Además, en un día las sesiones
     * `extra` traen como mucho `newWordsPerDay` nuevas por encima del cupo
     * diario (fase 7, D4).
     */
    extraNewWords: 10,
    /** Palabras nuevas del nivel siguiente en una sesión `challenge` (D2). */
    challengeNewWords: 5,
  },
  boxes: { min: 1, max: 5, intervalDays: { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 } },
  exerciseTypeByBox: {
    1: 'choice',
    2: 'choice',
    3: 'write',
    4: 'write',
    5: 'write',
  },
  choice: { optionsCount: 4 },
  /**
   * Pistas de los ejercicios de palabras (estudio y Supervivencia). El back
   * da el material en cada ejercicio (`hint`) y `needsHint`; el front decide
   * cuándo mostrarla.
   */
  hints: {
    /** `needsHint` es true si `user_words.wrongCount` llega a este valor. */
    wordWrongCountThreshold: 3,
    /** Fallos en la sesión/partida tras los que el front muestra la pista. */
    sessionMistakesThreshold: 3,
  },
  points: {
    choice: 10,
    write: 15,
    streakBonus: 20,
    streakEvery: 5,
    dailyBonus: 30,
  },
  /**
   * Metas del día del panel (inicio H): sesión de estudio, palabras nuevas y
   * diálogo. Sin recompensa por meta: solo `dailyBonus` al cumplir las tres.
   */
  dailyGoals: {
    /**
     * Meta "sesión" cuando hoy no hay sesión abierta ni completada: los
     * ejercicios de una sesión completa (`session.maxExercises`).
     */
    sessionExercises: 15,
    /** Diálogos completados que pide la meta "diálogo". */
    dialogues: 1,
  },
  /**
   * Bonus por cumplir las tres metas del día (`dailyGoals`), una vez por día
   * local del usuario. Distinto de `points.dailyBonus` (primera actividad).
   */
  dailyBonus: {
    points: 30,
  },
  /** Modo Supervivencia (fase 2, corte 6). */
  survival: {
    /** Vidas al empezar una partida. */
    lives: 5,
    /** Palabras empezadas (filas en `user_words`) para desbloquear el modo. */
    unlockStartedWords: 20,
    /** Puntos por acierto; se suman al terminar la partida. */
    pointsPerCorrect: 5,
  },
  /** Palabras propias (fase 2, corte 7). */
  myWords: {
    /** Máximo de palabras propias por usuario. */
    max: 500,
  },
  /** Gramática (fase 2, corte 8). */
  grammar: {
    /** Porcentaje mínimo de aciertos para aprobar una lección. */
    passPercent: 70,
    /** Puntos por acierto en cada intento. */
    pointsPerCorrect: 5,
    /** Bono la primera vez que se aprueba una lección. */
    firstPassBonus: 20,
  },
  /** Diálogos (fase 3, corte 10). */
  dialogues: {
    /** Puntos por elegir la mejor respuesta. */
    pointsBest: 5,
    /** Puntos por una respuesta aceptable. */
    pointsOk: 2,
    /** Bono la primera vez que se completa un diálogo. */
    firstCompletionBonus: 10,
    /** Proporción mínima de puntos para 3 estrellas. */
    threeStars: 0.9,
    /** Proporción mínima de puntos para 2 estrellas. */
    twoStars: 0.6,
  },
  /** Historias con decisiones (fase 3, corte 11). */
  stories: {
    /** Puntos por pregunta de comprensión acertada. */
    pointsPerCorrect: 5,
    /** Bono por cada final que el usuario descubre por primera vez. */
    newEndingBonus: 10,
  },
  /** Escuchar (fase 4, corte 12). */
  listening: {
    /** Ítems de una sesión; con menos palabras, 409 LISTENING_NOT_ENOUGH_WORDS. */
    items: 10,
    /** Ítems `choose` de la sesión. */
    chooseItems: 6,
    /** Ítems `dictation` de la sesión. */
    dictationItems: 4,
    /** Puntos por `choose` correcto; se suman al completar. */
    pointsChoose: 5,
    /** Puntos por `dictation` correcto (incluido `almost`). */
    pointsDictation: 8,
    /** Bono si la sesión es perfecta (10/10). */
    perfectBonus: 10,
    /** Palabras máximas del ejemplo para usarlo como dictado. */
    dictationMaxWords: 8,
    /** Un error de Levenshtein permitido por cada N caracteres. */
    typoCharsPerEdit: 6,
  },
  /** Pronunciar (fase 4, corte 13). */
  pronunciation: {
    /** Palabras de una sesión. */
    words: 5,
    /** Frases cortas de una sesión. */
    phrases: 3,
    /** Palabras mínimas y máximas de una frase (tokens normalizados). */
    phraseMinWords: 3,
    phraseMaxWords: 8,
    /** Intentos por ítem; cuenta el mejor. */
    maxAttempts: 3,
    /** Umbrales de calidad (iguales a `QUALITY_THRESHOLDS` de `common/speech/score.ts`). */
    excellentThreshold: 0.9,
    goodThreshold: 0.6,
    /** Puntos por ítem según su mejor calidad; se suman al completar. */
    pointsExcellent: 5,
    pointsGood: 2,
    /** Tope de puntos de Pronunciar por día local del usuario. */
    dailyPointsCap: 100,
    /** Alternativas por intento y largo máximo de cada una. */
    maxAlternatives: 5,
    maxAlternativeLength: 200,
  },
} as const;

/** Tipo de ejercicio de la sesión de estudio. */
export type ExerciseType = 'choice' | 'write';

/** Caja válida del repaso espaciado (1–5). */
export type Box = keyof typeof gameConfig.boxes.intervalDays;
