import type {
  PronunciationQuality,
  ScoredWord,
} from '../common/speech/score.js';
import type { PronunciationItemKind } from './pronunciation.enums.js';

/** De dónde sale un ítem: una palabra del vocabulario o un diálogo. */
export type PronunciationItemSource =
  { type: 'word'; wordId: string } | { type: 'dialogue'; dialogueId: string };

/** Un intento guardado. */
export interface PronunciationAttemptRecord {
  score: number;
  quality: PronunciationQuality;
  /** La alternativa ganadora, tal como llegó. */
  transcript: string;
}

/** Puntos acreditados a un ítem un día local (corte 5.1). */
export interface PronunciationAwardRecord {
  /** Día local del usuario (`YYYY-MM-DD`) en que se acreditaron. */
  on: string;
  points: number;
}

/**
 * Un ítem de la sesión con su avance (columna `items` de
 * `pronunciation_sessions`). Se guardan en el orden en que se muestran.
 */
export interface PronunciationItemState {
  /** Id opaco, propio de la sesión. */
  itemId: string;
  kind: PronunciationItemKind;
  /** Texto en inglés que se escucha y se dice. */
  textEn: string;
  textEs: string | null;
  source: PronunciationItemSource;
  attempts: PronunciationAttemptRecord[];
  bestScore: number | null;
  bestQuality: PronunciationQuality | null;
  /** Palabras coloreadas del mejor intento, para retomar. */
  bestWords: ScoredWord[] | null;
  /** "No puedo hablar ahora": el ítem se cierra sin más intentos. */
  skipped: boolean;
  /**
   * Puntos acreditados al ítem, por día (corte 5.1): llevan la cuenta del tope
   * diario. Falta en las sesiones de antes del corte 5.1.
   */
  awards?: PronunciationAwardRecord[];
}
