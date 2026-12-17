import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { nextSelectableLevel } from '../common/level-window.js';
import type { User } from '../users/user.entity.js';
import {
  LEVEL_UP,
  type LevelProgress,
  levelProgress,
  type LevelProgressInput,
  levelUpSuggestion,
  type LevelUpSuggestion,
  NO_LEVEL_PROGRESS,
} from './level-up.rules.js';

interface WordsRow {
  seed: number;
  consolidated: number;
}

interface GrammarRow {
  total: number;
  passed: number;
}

/**
 * Lee lo que necesitan `levelUpSuggestion` y `levelProgress` (una sola
 * lectura) y los calcula. Solo lectura.
 */
@Injectable()
export class LevelUpService {
  constructor(private readonly dataSource: DataSource) {}

  /** Sugerencia y avance hacia ella, con las mismas consultas. */
  async overview(
    user: User,
    now: Date,
  ): Promise<{
    levelUp: LevelUpSuggestion | null;
    levelProgress: LevelProgress;
  }> {
    // Sin nivel por encima no hace falta consultar nada.
    if (!nextSelectableLevel(user.cefrLevel)) {
      return { levelUp: null, levelProgress: NO_LEVEL_PROGRESS };
    }
    const data = await this.read(user);
    return {
      levelUp: levelUpSuggestion({
        ...data,
        dismissedAt: user.levelUpDismissedAt,
        now,
        levelChosen: user.levelChosenAt !== null,
      }),
      levelProgress: levelProgress(data),
    };
  }

  private async read(user: User): Promise<LevelProgressInput> {
    const manager = this.dataSource.manager;
    const [[words], [grammar]] = await Promise.all([
      // Solo las palabras del seed: las propias no cuentan.
      manager.query<WordsRow[]>(
        `SELECT COUNT(*)::int AS seed,
                COUNT(*) FILTER (WHERE uw.box >= $3)::int AS consolidated
           FROM words w
           LEFT JOIN user_words uw ON uw.word_id = w.id AND uw.user_id = $1
          WHERE w.source = 'seed' AND w.cefr_level = $2`,
        [user.id, user.cefrLevel, LEVEL_UP.consolidatedBox],
      ),
      manager.query<GrammarRow[]>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE ugl.passed_at IS NOT NULL)::int AS passed
           FROM grammar_lessons gl
           LEFT JOIN user_grammar_lessons ugl
             ON ugl.lesson_id = gl.id AND ugl.user_id = $1
          WHERE gl.cefr_level = $2`,
        [user.id, user.cefrLevel],
      ),
    ]);
    return {
      userLevel: user.cefrLevel,
      seedWordsAtLevel: words.seed,
      consolidatedAtLevel: words.consolidated,
      grammarAtLevel: grammar.total,
      grammarPassedAtLevel: grammar.passed,
    };
  }
}
