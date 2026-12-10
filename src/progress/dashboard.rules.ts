import type { ReviewCounts } from '../review/review.service.js';
import type {
  DashboardTodayDto,
  DashboardVocabularyDto,
} from './dto/dashboard.dto.js';

/** Datos del panel ya leídos de la base. */
export interface DashboardInput {
  counts: ReviewCounts;
  /** Palabras que ve el usuario: las del seed y las suyas propias. */
  totalWords: number;
  /** Cupo diario de palabras nuevas del usuario. */
  newWordsPerDay: number;
  openSessionId: string | null;
}

/** "Hoy" y vocabulario del panel (plan del corte 5, P1). Reglas puras. */
export function buildDashboardProgress({
  counts,
  totalWords,
  newWordsPerDay,
  openSessionId,
}: DashboardInput): {
  today: DashboardTodayDto;
  vocabulary: DashboardVocabularyDto;
} {
  const remainingQuota = Math.max(0, newWordsPerDay - counts.firstSeenToday);
  const neverSeen = Math.max(0, totalWords - counts.started);
  return {
    today: {
      dueReviews: counts.due,
      newWordsAvailable: Math.min(remainingQuota, neverSeen),
      unseenWords: neverSeen,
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
