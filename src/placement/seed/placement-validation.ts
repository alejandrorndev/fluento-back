import {
  type ContentFile,
  type ContentIssue,
  ContentValidationError,
} from '../../content/seed/content-validation.js';
import {
  type LevelDistribution,
  placementConfig,
} from '../placement.config.js';
import {
  PLACEMENT_BLOCKS,
  PLACEMENT_FORMS,
  PLACEMENT_LEVELS,
  PLACEMENT_SKILLS,
  type PlacementBlock,
  type PlacementForm,
  type PlacementLevel,
  type PlacementSkill,
  type PlacementStage,
} from '../placement.enums.js';
import type { SeedPlacementItem } from '../placement.types.js';

/** Carpeta del banco de ítems, relativa a la raíz del proyecto. */
export const DEFAULT_PLACEMENT_DIR = 'content/placement';

const BLANK = '___';
const SUBSTITUTE_ID = /^sub-s(1[ab]|2[lmh][ab])-\d{2}$/;

/** Un archivo de ítems: una forma de la etapa 1 o de un bloque de la 2. */
interface ItemsFile {
  kind: 'items';
  file: string;
  stage: PlacementStage;
  block: PlacementBlock | null;
  form: PlacementForm;
  idPattern: RegExp;
  distribution: LevelDistribution;
}

/** Un archivo de sustitutos: los de la etapa 1 o los de un bloque. */
interface SubstitutesFile {
  kind: 'substitutes';
  file: string;
  stage: PlacementStage;
  block: PlacementBlock | null;
}

type BankFile = ItemsFile | SubstitutesFile;

function idPattern(prefix: string): RegExp {
  return new RegExp(`^${prefix}-\\d{2}$`);
}

/** Los 12 archivos del banco y lo que debe traer cada uno. */
function bankFiles(): BankFile[] {
  const { distribution } = placementConfig;
  const files: BankFile[] = [];
  for (const form of PLACEMENT_FORMS) {
    files.push({
      kind: 'items',
      file: `stage1-${form}.json`,
      stage: 1,
      block: null,
      form,
      idPattern: idPattern(`s1${form.toLowerCase()}`),
      distribution: distribution.stage1[form],
    });
  }
  for (const block of PLACEMENT_BLOCKS) {
    for (const form of PLACEMENT_FORMS) {
      files.push({
        kind: 'items',
        file: `stage2-${block}-${form}.json`,
        stage: 2,
        block,
        form,
        idPattern: idPattern(`s2${block[0]}${form.toLowerCase()}`),
        distribution: distribution.stage2[form][block],
      });
    }
  }
  files.push({
    kind: 'substitutes',
    file: 'substitutes-stage1.json',
    stage: 1,
    block: null,
  });
  for (const block of PLACEMENT_BLOCKS) {
    files.push({
      kind: 'substitutes',
      file: `substitutes-${block}.json`,
      stage: 2,
      block,
    });
  }
  return files;
}

/** Nombres de los archivos que forman el banco, en el orden del contrato. */
export const PLACEMENT_FILES = bankFiles().map((f) => f.file);

type Json = Record<string, unknown>;
type Report = (field: string, message: string, item?: string) => void;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFilled(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isAbsent(value: unknown): boolean {
  return value === null || value === undefined;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Clave para comparar opciones: sin mayúsculas ni espacios sobrantes. */
function optionKey(option: string): string {
  return option.trim().replace(/\s+/g, ' ').toLowerCase();
}

function groupKey(stage: PlacementStage, block: PlacementBlock | null): string {
  return `${stage}:${block ?? '-'}`;
}

/** Un ítem válido y dónde está, para los chequeos entre archivos. */
interface Located {
  item: SeedPlacementItem;
  file: string;
  label: string;
}

/**
 * Valida el banco de ítems del examen de nivel (`content/placement/`) y
 * devuelve los ítems con los textos recortados, en el orden de los archivos.
 * Si hay problemas lanza `ContentValidationError` con todos ellos.
 *
 * Reglas (contrato del corte 7.2): están los 12 archivos y ninguno más;
 * `id` únicos con el prefijo del archivo; nivel, habilidad, etapa, bloque y
 * forma coherentes con el archivo (bloque nulo en la etapa 1, nivel dentro
 * de los del bloque en la 2); 4 opciones distintas con la respuesta exacta
 * entre ellas; un solo `___` en `grammar`; `passage` solo y obligatorio en
 * `reading` y `audioText` solo y obligatorio en `listening`, con su largo
 * en palabras por nivel; `profileRef`; niveles de menor a mayor; la
 * distribución exacta de `placementConfig`; y un sustituto de `reading`
 * (`sub-<id>`, mismo nivel, etapa, bloque y forma) por cada ítem de
 * `listening`, y solo uno.
 */
export function validatePlacementContent(
  files: ContentFile[],
): SeedPlacementItem[] {
  if (files.length === 0) {
    throw new ContentValidationError([
      {
        file: '(ninguno)',
        field: 'archivos',
        message: 'no hay archivos del banco de ítems',
      },
    ]);
  }

  const expected = new Map(bankFiles().map((f) => [f.file, f]));
  const issues: ContentIssue[] = [];
  const result: SeedPlacementItem[] = [];
  const regular: Located[] = [];
  const substitutes: Located[] = [];
  const ids = new Map<string, string>();
  /** Ids de ítems normales que existen aunque tengan errores. */
  const rawRegularIds = new Set<string>();
  const present = new Set<string>();

  for (const { file, data } of files) {
    const fileIssues: ContentIssue[] = [];
    const report: Report = (field, message, item) =>
      fileIssues.push({ file, field, message, ...(item ? { item } : {}) });

    const bankFile = expected.get(file);
    if (!bankFile) {
      report(
        '(archivo)',
        `no es un archivo del banco; se esperan: ${PLACEMENT_FILES.join(', ')}`,
      );
      issues.push(...fileIssues);
      continue;
    }
    present.add(file);
    if (!isObject(data) || !Array.isArray(data.items)) {
      report('(archivo)', 'debe ser un objeto con una lista items');
      issues.push(...fileIssues);
      continue;
    }

    const valid: Located[] = [];
    data.items.forEach((raw: unknown, index) => {
      const label =
        isObject(raw) && isFilled(raw.id)
          ? `#${index + 1} (${raw.id.trim()})`
          : `#${index + 1}`;
      if (bankFile.kind === 'items' && isObject(raw) && isFilled(raw.id)) {
        rawRegularIds.add(raw.id.trim());
      }
      const item = validateItem(raw, bankFile, (field, message) =>
        report(field, message, label),
      );
      if (!item) return;
      if (ids.has(item.id)) {
        const where =
          ids.get(item.id) === file ? 'este archivo' : ids.get(item.id);
        report('id', `está repetido (ya está en ${where})`, label);
        return;
      }
      ids.set(item.id, file);
      valid.push({ item, file, label });
    });

    if (bankFile.kind === 'items') {
      checkLevelOrder(valid, report);
      if (fileIssues.length === 0) {
        checkDistribution(valid, bankFile.distribution, report);
      }
      regular.push(...valid);
    } else {
      substitutes.push(...valid);
    }
    issues.push(...fileIssues);
    result.push(...valid.map((v) => v.item));
  }

  for (const file of PLACEMENT_FILES) {
    if (!present.has(file)) {
      issues.push({ file, field: '(archivo)', message: 'falta el archivo' });
    }
  }

  issues.push(
    ...checkSubstitutes(regular, substitutes, rawRegularIds, present),
  );

  if (issues.length > 0) {
    throw new ContentValidationError(issues);
  }
  return result;
}

/** Valida un ítem contra su archivo; `null` si tiene algún problema. */
function validateItem(
  raw: unknown,
  bankFile: BankFile,
  fail: (field: string, message: string) => void,
): SeedPlacementItem | null {
  if (!isObject(raw)) {
    fail('(ítem)', 'debe ser un objeto');
    return null;
  }
  let valid = true;
  const problem = (field: string, message: string) => {
    valid = false;
    fail(field, message);
  };

  if (!isFilled(raw.id)) {
    problem('id', 'es obligatorio');
  } else {
    const pattern =
      bankFile.kind === 'items' ? bankFile.idPattern : SUBSTITUTE_ID;
    if (!pattern.test(raw.id.trim())) {
      problem(
        'id',
        bankFile.kind === 'items'
          ? `debe tener el formato ${pattern.source.slice(1, -1).replace('\\d{2}', 'NN')}`
          : 'debe ser sub- seguido del id del ítem que sustituye',
      );
    }
  }

  const level = raw.level as PlacementLevel;
  const levelValid = PLACEMENT_LEVELS.includes(level);
  if (!levelValid) {
    problem('level', `debe ser uno de: ${PLACEMENT_LEVELS.join(', ')}`);
  }
  const skill = raw.skill as PlacementSkill;
  if (!PLACEMENT_SKILLS.includes(skill)) {
    problem('skill', `debe ser uno de: ${PLACEMENT_SKILLS.join(', ')}`);
  }
  if (raw.stage !== bankFile.stage) {
    problem('stage', `debe ser ${bankFile.stage} en este archivo`);
  }
  if (bankFile.block === null) {
    if (raw.block !== null) problem('block', 'debe ser null en la etapa 1');
  } else if (raw.block !== bankFile.block) {
    problem(
      'block',
      isAbsent(raw.block)
        ? 'es obligatorio en la etapa 2'
        : `debe ser ${bankFile.block} en este archivo`,
    );
  } else if (levelValid) {
    const levels: readonly PlacementLevel[] =
      placementConfig.blockLevels[bankFile.block];
    if (!levels.includes(level)) {
      problem(
        'level',
        `debe ser uno de los niveles del bloque ${bankFile.block}: ${levels.join(', ')}`,
      );
    }
  }
  if (!PLACEMENT_FORMS.includes(raw.form as PlacementForm)) {
    problem('form', `debe ser uno de: ${PLACEMENT_FORMS.join(', ')}`);
  } else if (bankFile.kind === 'items' && raw.form !== bankFile.form) {
    problem('form', `debe ser ${bankFile.form} en este archivo`);
  }

  if (!isFilled(raw.prompt)) {
    problem('prompt', 'es obligatorio');
  } else if (
    skill === 'grammar' &&
    (raw.prompt.split(BLANK).length !== 2 || raw.prompt.includes(`${BLANK}_`))
  ) {
    problem('prompt', `debe tener exactamente un ${BLANK} en grammar`);
  }

  if (skill === 'reading') {
    if (!isFilled(raw.passage)) {
      problem('passage', 'es obligatorio en reading');
    } else if (levelValid) {
      const max = placementConfig.passageMaxWords[level];
      const words = wordCount(raw.passage);
      if (words > max) {
        problem(
          'passage',
          `tiene ${words} palabras (máximo ${max} en ${level})`,
        );
      }
    }
  } else if (!isAbsent(raw.passage)) {
    problem('passage', 'solo va en reading (debe ser null)');
  }

  if (skill === 'listening') {
    if (!isFilled(raw.audioText)) {
      problem('audioText', 'es obligatorio en listening');
    } else if (levelValid) {
      const { min, max } = placementConfig.audioTextWords[level];
      const words = wordCount(raw.audioText);
      if (words < min || words > max) {
        problem(
          'audioText',
          `tiene ${words} palabras (de ${min} a ${max} en ${level})`,
        );
      }
    }
  } else if (!isAbsent(raw.audioText)) {
    problem('audioText', 'solo va en listening (debe ser null)');
  }

  const count = placementConfig.optionsCount;
  const options = raw.options;
  if (
    !Array.isArray(options) ||
    options.length !== count ||
    !options.every(isFilled)
  ) {
    problem('options', `debe ser una lista de ${count} textos no vacíos`);
  } else {
    if (new Set(options.map(optionKey)).size !== count) {
      problem('options', 'no puede repetir opciones');
    }
    if (!isFilled(raw.answer)) {
      problem('answer', 'es obligatorio');
    } else if (!options.map((o) => o.trim()).includes(raw.answer.trim())) {
      problem('answer', 'debe ser exactamente una de las opciones');
    }
  }

  if (!isFilled(raw.profileRef)) problem('profileRef', 'es obligatorio');

  if (bankFile.kind === 'items') {
    if (!isAbsent(raw.substituteFor)) {
      problem('substituteFor', 'solo va en los sustitutos (debe ser null)');
    }
  } else {
    if (!isFilled(raw.substituteFor)) {
      problem('substituteFor', 'es obligatorio en los sustitutos');
    }
    if (skill !== 'reading') {
      problem('skill', 'los sustitutos deben ser de reading');
    }
  }

  if (!valid) return null;
  return {
    id: (raw.id as string).trim(),
    level,
    skill,
    stage: bankFile.stage,
    block: bankFile.block,
    form: raw.form as PlacementForm,
    prompt: (raw.prompt as string).trim(),
    passage: skill === 'reading' ? (raw.passage as string).trim() : null,
    audioText: skill === 'listening' ? (raw.audioText as string).trim() : null,
    options: (options as string[]).map((o) => o.trim()),
    answer: (raw.answer as string).trim(),
    profileRef: (raw.profileRef as string).trim(),
    substituteFor:
      bankFile.kind === 'substitutes'
        ? (raw.substituteFor as string).trim()
        : null,
  };
}

/** En un archivo de ítems, los niveles van de menor a mayor. */
function checkLevelOrder(items: Located[], report: Report): void {
  let previous = 0;
  for (const { item, label } of items) {
    const current = PLACEMENT_LEVELS.indexOf(item.level);
    if (current < previous) {
      report(
        'level',
        `los ítems deben ir de menor a mayor nivel (${item.level} va después de ${PLACEMENT_LEVELS[previous]})`,
        label,
      );
    }
    previous = Math.max(previous, current);
  }
}

/** Conteos exactos por nivel y habilidad según `placementConfig`. */
function checkDistribution(
  items: Located[],
  distribution: LevelDistribution,
  report: Report,
): void {
  for (const level of PLACEMENT_LEVELS) {
    for (const skill of PLACEMENT_SKILLS) {
      const want = distribution[level]?.[skill] ?? 0;
      const have = items.filter(
        ({ item }) => item.level === level && item.skill === skill,
      ).length;
      if (have !== want) {
        report(
          'items',
          `nivel ${level}, ${skill}: tiene ${have} (deben ser ${want})`,
        );
      }
    }
  }
}

const SHARED_FIELDS = ['level', 'stage', 'block', 'form'] as const;

/** Cada ítem de `listening` tiene un sustituto de `reading`, y solo uno. */
function checkSubstitutes(
  regular: Located[],
  substitutes: Located[],
  rawRegularIds: Set<string>,
  present: Set<string>,
): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const byId = new Map(regular.map((r) => [r.item.id, r.item]));
  const covered = new Map<string, string>();

  for (const { item, file, label } of substitutes) {
    const report = (field: string, message: string) =>
      issues.push({ file, item: label, field, message });
    const targetId = item.substituteFor!;
    const target = byId.get(targetId);
    if (!target) {
      // Si el ítem existe pero tiene errores, ya se reportaron.
      if (!rawRegularIds.has(targetId)) {
        report('substituteFor', `no existe el ítem ${targetId}`);
      }
      continue;
    }
    if (target.skill !== 'listening') {
      report(
        'substituteFor',
        `debe apuntar a un ítem de listening (${targetId} es de ${target.skill})`,
      );
      continue;
    }
    for (const field of SHARED_FIELDS) {
      if (item[field] !== target[field]) {
        report(
          field,
          `debe coincidir con el de ${targetId} (${String(target[field])})`,
        );
      }
    }
    if (item.id !== `sub-${targetId}`) {
      report('id', `debe ser sub-${targetId}`);
    }
    if (covered.has(targetId)) {
      report(
        'substituteFor',
        `${targetId} ya tiene sustituto (${covered.get(targetId)})`,
      );
    } else {
      covered.set(targetId, item.id);
    }
  }

  const substitutesFile = new Map(
    bankFiles()
      .filter((f) => f.kind === 'substitutes')
      .map((f) => [groupKey(f.stage, f.block), f.file]),
  );
  for (const { item } of regular) {
    if (item.skill !== 'listening' || covered.has(item.id)) continue;
    const file = substitutesFile.get(groupKey(item.stage, item.block))!;
    if (present.has(file)) {
      issues.push({
        file,
        field: 'substituteFor',
        message: `falta el sustituto de ${item.id}`,
      });
    }
  }
  return issues;
}
