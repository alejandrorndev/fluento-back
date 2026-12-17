import { CEFR_LEVELS, type CefrLevel } from '../common/cefr-level.js';
import {
  minCorrectToAvoidGap,
  minCorrectToPass,
  placementConfig,
  routeForStage1,
} from './placement.config.js';
import {
  PLACEMENT_LEVELS,
  PLACEMENT_SKILLS,
  type PlacementBlock,
  type PlacementForm,
  type PlacementLevel,
  type PlacementSkill,
  type PlacementStage,
} from './placement.enums.js';
import type { SeedPlacementItem } from './placement.types.js';

/**
 * Reglas puras del examen de nivel (spec fase 7, Parte B; plan E2). Sin
 * acceso a base de datos ni reloj: el azar, los ids y la hora se inyectan.
 */

/** Número en [0, 1), como `Math.random`. */
export type RandomFn = () => number;
/** Genera un id opaco (p. ej. `randomUUID`). */
export type NewIdFn = () => string;

// ---------------------------------------------------------------- forma ---

/** Forma del nuevo intento: la contraria a la del último **iniciado**. */
export function pickForm(lastStartedForm: PlacementForm | null): PlacementForm {
  return lastStartedForm === 'A' ? 'B' : 'A';
}

// ---------------------------------------------------------------- etapa ---

/** Un ítem del banco tal como lo lee el servicio (`active` falta = activo). */
export type PlacementBankItem = SeedPlacementItem & { active?: boolean };

export interface BuildStageOptions {
  stage: PlacementStage;
  form: PlacementForm;
  /** Nulo en la etapa 1. */
  block: PlacementBlock | null;
  /** `false` si el navegador no tiene voz en inglés: se usan sustitutos. */
  listeningIncluded: boolean;
}

/** Una opción tal como la ve el cliente. */
export interface PlacementClientOption {
  optionId: string;
  text: string;
}

/** Un ítem tal como lo ve el cliente: **sin** respuesta ni nivel. */
export interface PlacementClientItem {
  id: string;
  skill: PlacementSkill;
  prompt: string;
  passage: string | null;
  audioText: string | null;
  options: PlacementClientOption[];
}

/** Lo que guarda el servidor de cada opción. */
export interface PlacementKeyOption {
  text: string;
  correct: boolean;
}

/** Lo que guarda el servidor de cada ítem para corregirlo después. */
export interface PlacementItemKey {
  itemId: string;
  level: PlacementLevel;
  skill: PlacementSkill;
  stage: PlacementStage;
  /** `optionId` → texto y si es la correcta. */
  options: Record<string, PlacementKeyOption>;
}

export interface BuiltStage {
  /** En el orden en que se preguntan (nivel ascendente). */
  items: PlacementClientItem[];
  /** `itemId` → clave de corrección (nunca se envía al cliente). */
  key: Record<string, PlacementItemKey>;
}

/**
 * Al banco activo le falta un ítem o un sustituto para armar una etapa (un
 * problema del contenido, no del usuario). El servicio la traduce a un error
 * de dominio controlado.
 */
export class PlacementBankIncompleteError extends Error {
  override readonly name = 'PlacementBankIncompleteError';
}

const LEVEL_INDEX = new Map<string, number>(
  CEFR_LEVELS.map((level, index) => [level, index]),
);

function levelIndex(level: CefrLevel): number {
  return LEVEL_INDEX.get(level)!;
}

function isActive(item: PlacementBankItem): boolean {
  return item.active !== false;
}

/** Fisher–Yates con el azar inyectado; no muta la entrada. */
function shuffle<T>(values: readonly T[], random: RandomFn): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Ítems de una etapa: los activos de esa etapa, forma y bloque, ordenados por
 * nivel ascendente (y por id dentro del nivel, para que sea determinista).
 * Sin escucha, cada `listening` se cambia por su sustituto en el mismo
 * puesto. Las opciones se barajan con `optionId` opacos.
 */
export function buildStage(
  items: readonly PlacementBankItem[],
  options: BuildStageOptions,
  random: RandomFn,
  newId: NewIdFn,
): BuiltStage {
  const { stage, form, block, listeningIncluded } = options;
  const wantedBlock = stage === 1 ? null : block;
  if (stage === 2 && wantedBlock === null) {
    throw new Error('la etapa 2 necesita un bloque');
  }

  const active = items.filter(isActive);
  const selected = active
    .filter(
      (i) =>
        i.substituteFor === null &&
        i.stage === stage &&
        i.form === form &&
        i.block === wantedBlock,
    )
    .sort(
      (a, b) =>
        levelIndex(a.level) - levelIndex(b.level) || a.id.localeCompare(b.id),
    );
  if (selected.length === 0) {
    throw new PlacementBankIncompleteError(
      `no hay ítems activos para etapa ${stage}, forma ${form}, bloque ${String(wantedBlock)}`,
    );
  }

  const substitutes = new Map(
    active
      .filter((i) => i.substituteFor !== null)
      .map((i) => [i.substituteFor!, i]),
  );
  const finalItems = selected.map((item) => {
    if (listeningIncluded || item.skill !== 'listening') return item;
    const substitute = substitutes.get(item.id);
    if (!substitute) {
      throw new PlacementBankIncompleteError(
        `falta el sustituto activo de ${item.id}`,
      );
    }
    return substitute;
  });

  const built: BuiltStage = { items: [], key: {} };
  for (const item of finalItems) {
    const shuffled = shuffle(item.options, random).map((text) => ({
      optionId: newId(),
      text,
    }));
    built.items.push({
      id: item.id,
      skill: item.skill,
      prompt: item.prompt,
      passage: item.passage,
      audioText: item.audioText,
      options: shuffled,
    });
    built.key[item.id] = {
      itemId: item.id,
      level: item.level,
      skill: item.skill,
      stage: item.stage,
      options: Object.fromEntries(
        shuffled.map((o) => [
          o.optionId,
          { text: o.text, correct: o.text === item.answer },
        ]),
      ),
    };
  }
  return built;
}

// ----------------------------------------------------------------- ruta ---

/** Bloque de la etapa 2 según los aciertos de la etapa 1 (ver config). */
export function routeFor(stage1Correct: number): PlacementBlock {
  return routeForStage1(stage1Correct);
}

// ----------------------------------------------------------- puntuación ---

/** Una respuesta corregida. `correct: null` es "No lo sé" (cuenta como fallo). */
export interface PlacementScoredResponse {
  level: PlacementLevel;
  skill: PlacementSkill;
  correct: boolean | null;
}

export interface PlacementLevelScore {
  level: PlacementLevel;
  correct: number;
  asked: number;
}

export interface PlacementSkillScore {
  skill: PlacementSkill;
  correct: number;
  asked: number;
}

export interface PlacementScore {
  level: PlacementLevel;
  /** Los cuatro niveles, de A1 a B2 (con `asked: 0` si no se preguntó). */
  perLevel: PlacementLevelScore[];
  /** Solo las habilidades preguntadas (sin escucha no aparece `listening`). */
  perSkill: PlacementSkillScore[];
  /** Aprobó el tope del bloque alto: se muestra "B2 o superior". */
  capped: boolean;
}

/** Umbrales de la puntuación; por defecto, los de `placementConfig`. */
export interface PlacementScoringConfig {
  blockLevels: Record<PlacementBlock, readonly PlacementLevel[]>;
  minCorrectToPass: (asked: number) => number;
  minCorrectToAvoidGap: (asked: number) => number | null;
}

export const defaultScoringConfig: PlacementScoringConfig = {
  blockLevels: placementConfig.blockLevels,
  minCorrectToPass,
  minCorrectToAvoidGap,
};

/**
 * Nivel estimado = el más alto N, sin pasar del tope del bloque de la etapa
 * 2, que alcanza `minCorrectToPass(preguntados)` y sin huecos debajo. El
 * hueco solo se exige en niveles con `minCorrectToAvoidGap` no nulo (≥ 6
 * ítems). Los niveles por debajo del bloque que solo tuvieron los ítems de la
 * etapa 1 se asumen aprobados. Ninguno aprobado → A1.
 */
export function scorePlacement(
  responses: readonly PlacementScoredResponse[],
  route: PlacementBlock,
  config: PlacementScoringConfig = defaultScoringConfig,
): PlacementScore {
  const perLevel: PlacementLevelScore[] = PLACEMENT_LEVELS.map((level) => ({
    level,
    correct: 0,
    asked: 0,
  }));
  const perSkillAll: PlacementSkillScore[] = PLACEMENT_SKILLS.map((skill) => ({
    skill,
    correct: 0,
    asked: 0,
  }));
  for (const r of responses) {
    const hit = r.correct === true ? 1 : 0;
    const lvl = perLevel.find((p) => p.level === r.level)!;
    lvl.asked++;
    lvl.correct += hit;
    const sk = perSkillAll.find((p) => p.skill === r.skill)!;
    sk.asked++;
    sk.correct += hit;
  }

  const blockLevels = config.blockLevels[route];
  const blockBottom = levelIndex(blockLevels[0]);
  const blockTop = levelIndex(blockLevels[blockLevels.length - 1]);

  const assumedPassed = (s: PlacementLevelScore): boolean =>
    levelIndex(s.level) < blockBottom &&
    config.minCorrectToAvoidGap(s.asked) === null;
  const passes = (s: PlacementLevelScore): boolean =>
    assumedPassed(s) ||
    (s.asked > 0 && s.correct >= config.minCorrectToPass(s.asked));
  const isGap = (s: PlacementLevelScore): boolean => {
    if (s.asked === 0 || assumedPassed(s)) return false;
    const min = config.minCorrectToAvoidGap(s.asked);
    return min !== null && s.correct < min;
  };

  let level: PlacementLevel = 'A1';
  for (let i = 0; i < perLevel.length && i <= blockTop; i++) {
    const candidate = perLevel[i];
    const noGapBelow = perLevel.slice(0, i).every((s) => !isGap(s));
    if (passes(candidate) && noGapBelow) level = candidate.level;
  }

  const highLevels = config.blockLevels.high;
  const capped =
    route === 'high' && level === highLevels[highLevels.length - 1];

  return {
    level,
    perLevel,
    perSkill: perSkillAll.filter((s) => s.asked > 0),
    capped,
  };
}

// ----------------------------------------------------------- sugerencia ---

export type PlacementSuggestion = 'raise' | 'lower' | 'same';

/** Compara el resultado con el nivel actual del usuario. */
export function suggestion(
  result: Pick<PlacementScore, 'level'>,
  current: CefrLevel,
): PlacementSuggestion {
  const diff = levelIndex(result.level) - levelIndex(current);
  if (diff > 0) return 'raise';
  if (diff < 0) return 'lower';
  return 'same';
}

// --------------------------------------------------------------- tiempo ---

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Un intento abierto **más** de `attemptExpiryHours` está abandonado: justo
 * en el límite aún no.
 */
export function isExpired(startedAt: Date, now: Date): boolean {
  return (
    now.getTime() - startedAt.getTime() >
    placementConfig.attemptExpiryHours * HOUR_MS
  );
}

/**
 * Cuándo puede empezar otro intento: `null` si ya puede (sin intentos
 * terminados o con el cooldown cumplido, límite incluido); si no, la fecha.
 * El cooldown cuenta desde el último intento **terminado**.
 */
export function canStartAt(
  lastFinishedAt: Date | null,
  now: Date,
): Date | null {
  if (lastFinishedAt === null) return null;
  const allowed = new Date(
    lastFinishedAt.getTime() + placementConfig.cooldownDays * DAY_MS,
  );
  return now.getTime() >= allowed.getTime() ? null : allowed;
}
