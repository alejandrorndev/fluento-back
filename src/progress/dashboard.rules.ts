import type { ReviewCountsWithPaused } from '../review/review.service.js';
import type {
  DashboardTodayDto,
  DashboardVocabularyDto,
} from './dto/dashboard.dto.js';

/** Datos del panel ya leídos de la base. */
export interface DashboardInput {
  /** Conteos con el nivel del usuario (`ReviewService.counts(…, level)`). */
  counts: ReviewCountsWithPaused;
  /** Palabras que ve el usuario: las del seed y las suyas propias. */
  totalWords: number;
  /**
   * Palabras disponibles para su nivel (seed hasta su nivel y propias) que
   * nunca empezó (`ReviewService.countUnseenAvailable`).
   */
  unseenAvailable: number;
  /** Cupo diario de palabras nuevas del usuario. */
  newWordsPerDay: number;
  openSessionId: string | null;
}

/** "Hoy" y vocabulario del panel (plan del corte 5, P1; fase 7, B9). Reglas puras. */
export function buildDashboardProgress({
  counts,
  totalWords,
  unseenAvailable,
  newWordsPerDay,
  openSessionId,
}: DashboardInput): {
  today: DashboardTodayDto;
  vocabulary: DashboardVocabularyDto;
} {
  const remainingQuota = Math.max(0, newWordsPerDay - counts.firstSeenToday);
  const unseen = Math.max(0, unseenAvailable);
  return {
    today: {
      dueReviews: counts.due,
      newWordsAvailable: Math.min(remainingQuota, unseen),
      unseenWords: unseen,
      pausedWords: counts.paused,
      levelExhausted: unseen === 0,
      openSessionId,
      nextReviewOn: counts.due === 0 ? counts.nextReviewOn : null,
    },
    vocabulary: {
      total: totalWords,
      started: counts.started,
      mastered: counts.mastered,
    },
  };
}
