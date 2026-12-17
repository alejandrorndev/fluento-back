import type {
  PlacementBlock,
  PlacementForm,
  PlacementLevel,
  PlacementSkill,
  PlacementStage,
} from './placement.enums.js';

/** Un ítem del banco (`content/placement/*.json`) ya validado y recortado. */
export interface SeedPlacementItem {
  /** Único; p. ej. `s1a-01`, `s2mb-07` o `sub-s1a-03` en los sustitutos. */
  id: string;
  level: PlacementLevel;
  skill: PlacementSkill;
  stage: PlacementStage;
  /** Nulo en la etapa 1. */
  block: PlacementBlock | null;
  form: PlacementForm;
  /** En inglés; en `grammar`, con exactamente un `___`. */
  prompt: string;
  /** Solo en `reading`: el texto que se lee. */
  passage: string | null;
  /** Solo en `listening`: lo que dice la voz (no se muestra). */
  audioText: string | null;
  /** Exactamente 4 opciones distintas, con la respuesta entre ellas. */
  options: string[];
  answer: string;
  /** Referencia al English Grammar/Vocabulary Profile o al descriptor MCER. */
  profileRef: string;
  /** Solo en los sustitutos: id del ítem de `listening` que reemplaza. */
  substituteFor: string | null;
}
