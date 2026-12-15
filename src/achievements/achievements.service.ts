import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { CLOCK, type Clock } from '../common/clock/clock.js';
import {
  ACHIEVEMENTS,
  type AchievementCode,
  type AchievementDefinition,
  isAchievementCode,
} from './achievements.catalog.js';
import {
  type AchievementEvaluation,
  type AchievementsSnapshot,
  type Completion,
  evaluateAchievements,
} from './achievements.rules.js';
import type {
  AchievementDto,
  AchievementsDto,
  DashboardAchievementsDto,
} from './dto/achievement.dto.js';

interface SnapshotRow {
  completedSessions: number;
  perfectSessions: number;
  startedWords: number;
  masteredWords: number;
  longestStreak: number;
  gameLevel: number;
  bestSurvivalScore: number;
  ownWords: number;
  grammarPassed: number;
  grammarTotal: number;
  grammarA1Passed: number;
  grammarA1Total: number;
  dialoguesCompleted: number;
  dialoguesPerfect: number;
  dialoguesTotal: number;
  storiesFinished: number;
  storiesAllEndings: number;
  storiesTotal: number;
  listeningCompleted: number;
  listeningPerfect: number;
  dictationsCorrect: number;
  pronunciationGoodSessions: number;
  pronunciationExcellent: number;
  pronunciationSessions: number;
  registered: number;
}

export function toAchievementDto({
  code,
  name,
  description,
  icon,
}: AchievementDefinition): AchievementDto {
  return { code: code as AchievementCode, name, description, icon };
}

/**
 * Logros (fase 2, corte 9): arma el snapshot del usuario, evalúa el catálogo
 * y guarda los que falten. Sin puntos por logro.
 */
@Injectable()
export class AchievementsService {
  constructor(
    private readonly dataSource: DataSource,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Evalúa y desbloquea los logros que el usuario merece y aún no tiene.
   * Usa el `manager` de la transacción de quien llama, para ver lo que esa
   * acción acaba de escribir. Devuelve solo los recién desbloqueados, en el
   * orden del catálogo.
   */
  async evaluate(
    manager: EntityManager,
    userId: string,
  ): Promise<AchievementDto[]> {
    const { inserted } = await this.evaluateAndUnlock(manager, userId);
    return ACHIEVEMENTS.filter((achievement) =>
      inserted.has(achievement.code),
    ).map(toAchievementDto);
  }

  /**
   * Todo el catálogo con el estado del usuario (`GET /achievements`). Evalúa
   * primero, así se desbloquean los que ya merecía (retroactivos).
   */
  list(userId: string): Promise<AchievementsDto> {
    return this.dataSource.transaction(async (manager) => {
      const { evaluations, owned } = await this.evaluateAndUnlock(
        manager,
        userId,
      );
      const items = evaluations.map((evaluation, index) => {
        const unlockedAt = owned.get(evaluation.code) ?? null;
        return {
          ...toAchievementDto(ACHIEVEMENTS[index]),
          unlockedAt: unlockedAt ? unlockedAt.toISOString() : null,
          progress: evaluation.progress,
        };
      });
      return {
        unlocked: items.filter((item) => item.unlockedAt !== null).length,
        total: items.length,
        items,
      };
    });
  }

  /**
   * Evalúa el catálogo e inserta solo los logros merecidos que faltan.
   * `owned` queda con todos los que el usuario tiene tras la inserción.
   */
  private async evaluateAndUnlock(
    manager: EntityManager,
    userId: string,
  ): Promise<{
    evaluations: AchievementEvaluation[];
    owned: Map<AchievementCode, Date>;
    inserted: Set<string>;
  }> {
    const snapshot = await this.snapshot(manager, userId);
    const owned = await this.unlockedAt(manager, userId);
    const evaluations = evaluateAchievements(snapshot);
    const missing = evaluations
      .filter(
        (evaluation) => evaluation.unlocked && !owned.has(evaluation.code),
      )
      .map((evaluation) => evaluation.code);
    if (missing.length === 0) {
      return { evaluations, owned, inserted: new Set() };
    }
    // Una petición concurrente puede haberlos insertado: el conflicto se
    // ignora y solo cuentan como nuevos los que insertó esta.
    const rows = await manager.query<{ code: string; unlockedAt: Date }[]>(
      `INSERT INTO user_achievements (user_id, code, unlocked_at)
       SELECT $1, code, $3 FROM unnest($2::text[]) AS code
       ON CONFLICT (user_id, code) DO NOTHING
       RETURNING code, unlocked_at AS "unlockedAt"`,
      [userId, missing, this.clock.now()],
    );
    const inserted = new Set(rows.map((row) => row.code));
    if (inserted.size < missing.length) {
      return {
        evaluations,
        owned: await this.unlockedAt(manager, userId),
        inserted,
      };
    }
    for (const row of rows) {
      if (isAchievementCode(row.code)) {
        owned.set(row.code, new Date(row.unlockedAt));
      }
    }
    return { evaluations, owned, inserted };
  }

  /** Conteo para el panel; solo lee, no evalúa. */
  async summary(userId: string): Promise<DashboardAchievementsDto> {
    const owned = await this.unlockedAt(this.dataSource.manager, userId);
    return { unlocked: owned.size, total: ACHIEVEMENTS.length };
  }

  /** Logros del catálogo que el usuario ya tiene, con su fecha. */
  private async unlockedAt(
    manager: EntityManager,
    userId: string,
  ): Promise<Map<AchievementCode, Date>> {
    const rows = await manager.query<{ code: string; unlockedAt: Date }[]>(
      `SELECT code, unlocked_at AS "unlockedAt"
       FROM user_achievements WHERE user_id = $1`,
      [userId],
    );
    const owned = new Map<AchievementCode, Date>();
    for (const row of rows) {
      if (isAchievementCode(row.code)) {
        owned.set(row.code, new Date(row.unlockedAt));
      }
    }
    return owned;
  }

  /**
   * El snapshot del usuario, con dos consultas. Los finales de historias solo
   * cuentan si siguen en el contenido (`stories.nodes`).
   */
  async snapshot(
    manager: EntityManager,
    userId: string,
  ): Promise<AchievementsSnapshot> {
    const [row] = await manager.query<SnapshotRow[]>(
      `SELECT
         (SELECT COUNT(*)::int FROM study_sessions
           WHERE user_id = $1 AND status = 'completed') AS "completedSessions",
         (SELECT COUNT(*)::int FROM study_sessions
           WHERE user_id = $1 AND status = 'completed'
             AND wrong_count = 0 AND correct_count > 0) AS "perfectSessions",
         (SELECT COUNT(*)::int FROM user_words
           WHERE user_id = $1) AS "startedWords",
         (SELECT COUNT(*)::int FROM user_words
           WHERE user_id = $1 AND box = 5) AS "masteredWords",
         COALESCE((SELECT longest_streak FROM user_stats
           WHERE user_id = $1), 0) AS "longestStreak",
         COALESCE((SELECT game_level FROM user_stats
           WHERE user_id = $1), 1) AS "gameLevel",
         COALESCE((SELECT best_survival_score FROM user_stats
           WHERE user_id = $1), 0) AS "bestSurvivalScore",
         (SELECT COUNT(*)::int FROM words
           WHERE source = 'user' AND created_by = $1) AS "ownWords",
         (SELECT COUNT(*)::int FROM user_grammar_lessons
           WHERE user_id = $1 AND passed_at IS NOT NULL) AS "grammarPassed",
         (SELECT COUNT(*)::int FROM grammar_lessons) AS "grammarTotal",
         (SELECT COUNT(*)::int FROM user_grammar_lessons ugl
           JOIN grammar_lessons gl ON gl.id = ugl.lesson_id
           WHERE ugl.user_id = $1 AND ugl.passed_at IS NOT NULL
             AND gl.cefr_level = 'A1') AS "grammarA1Passed",
         (SELECT COUNT(*)::int FROM grammar_lessons
           WHERE cefr_level = 'A1') AS "grammarA1Total",
         (SELECT COUNT(*)::int FROM user_dialogues
           WHERE user_id = $1 AND first_completed_at IS NOT NULL)
           AS "dialoguesCompleted",
         (SELECT COUNT(*)::int FROM user_dialogues
           WHERE user_id = $1 AND best_stars = 3) AS "dialoguesPerfect",
         (SELECT COUNT(*)::int FROM dialogues) AS "dialoguesTotal",
         (SELECT COUNT(*)::int FROM stories s
           WHERE EXISTS (
             SELECT 1 FROM user_story_endings e
             JOIN jsonb_each(s.nodes) n
               ON n.value->'ending'->>'id' = e.ending_id
             WHERE e.user_id = $1 AND e.story_id = s.id))
           AS "storiesFinished",
         (SELECT COUNT(*)::int FROM stories s
           WHERE NOT EXISTS (
             SELECT 1 FROM jsonb_each(s.nodes) n
             WHERE n.value ? 'ending' AND NOT EXISTS (
               SELECT 1 FROM user_story_endings e
               WHERE e.user_id = $1 AND e.story_id = s.id
                 AND e.ending_id = n.value->'ending'->>'id')))
           AS "storiesAllEndings",
         (SELECT COUNT(*)::int FROM stories) AS "storiesTotal",
         (SELECT COUNT(*)::int FROM listening_sessions
           WHERE user_id = $1 AND status = 'completed') AS "listeningCompleted",
         (SELECT COUNT(*)::int FROM listening_sessions
           WHERE user_id = $1 AND status = 'completed' AND perfect)
           AS "listeningPerfect",
         (SELECT COALESCE(SUM(dictation_correct), 0)::int
           FROM listening_sessions
           WHERE user_id = $1 AND status = 'completed') AS "dictationsCorrect",
         (SELECT COUNT(*)::int FROM pronunciation_sessions ps
           WHERE ps.user_id = $1 AND ps.status = 'completed'
             AND EXISTS (
               SELECT 1 FROM jsonb_array_elements(ps.items) item
               WHERE item->>'bestQuality' IN ('excellent', 'good')))
           AS "pronunciationGoodSessions",
         (SELECT COALESCE(SUM(excellent_count), 0)::int
           FROM pronunciation_sessions
           WHERE user_id = $1 AND status = 'completed')
           AS "pronunciationExcellent",
         (SELECT COUNT(*)::int FROM pronunciation_sessions
           WHERE user_id = $1 AND status = 'completed')
           AS "pronunciationSessions",
         COALESCE((SELECT (kind = 'registered')::int FROM users
           WHERE id = $1), 0) AS "registered"`,
      [userId],
    );
    // El tema del seed más cerca de completarse: primero los completos,
    // luego por proporción y por palabras que faltan. Solo palabras del seed.
    const [topic] = await manager.query<Completion[]>(
      `SELECT COUNT(uw.word_id)::int AS done, COUNT(w.id)::int AS total
       FROM words w
       LEFT JOIN user_words uw ON uw.word_id = w.id AND uw.user_id = $1
       WHERE w.source = 'seed'
       GROUP BY w.topic_id
       ORDER BY COUNT(uw.word_id) = COUNT(w.id) DESC,
         COUNT(uw.word_id)::float / COUNT(w.id) DESC,
         COUNT(w.id) - COUNT(uw.word_id) ASC
       LIMIT 1`,
      [userId],
    );
    return {
      completedSessions: row.completedSessions,
      perfectSessions: row.perfectSessions,
      startedWords: row.startedWords,
      masteredWords: row.masteredWords,
      longestStreak: row.longestStreak,
      gameLevel: row.gameLevel,
      bestSurvivalScore: row.bestSurvivalScore,
      ownWords: row.ownWords,
      grammarPassed: row.grammarPassed,
      grammarA1: { done: row.grammarA1Passed, total: row.grammarA1Total },
      grammarAll: { done: row.grammarPassed, total: row.grammarTotal },
      topic: topic ?? null,
      dialoguesCompleted: row.dialoguesCompleted,
      dialoguesPerfect: row.dialoguesPerfect,
      dialoguesAll: { done: row.dialoguesCompleted, total: row.dialoguesTotal },
      storiesFinished: row.storiesFinished,
      storiesAllEndings: row.storiesAllEndings,
      storiesAll: { done: row.storiesFinished, total: row.storiesTotal },
      listeningCompleted: row.listeningCompleted,
      listeningPerfect: row.listeningPerfect,
      dictationsCorrect: row.dictationsCorrect,
      pronunciationGoodSessions: row.pronunciationGoodSessions,
      pronunciationExcellent: row.pronunciationExcellent,
      pronunciationSessions: row.pronunciationSessions,
      registered: row.registered,
    };
  }
}
