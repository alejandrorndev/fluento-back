import { UserAchievement } from '../achievements/user-achievement.entity.js';
import { PasswordResetToken } from '../auth/password-reset-token.entity.js';
import { Session } from '../auth/session.entity.js';
import { Topic } from '../content/topic.entity.js';
import { Word } from '../content/word.entity.js';
import { DialogueRun } from '../dialogues/dialogue-run.entity.js';
import { Dialogue } from '../dialogues/dialogue.entity.js';
import { UserDialogue } from '../dialogues/user-dialogue.entity.js';
import { UserStats } from '../gamification/user-stats.entity.js';
import { UserStudyDay } from '../gamification/user-study-day.entity.js';
import { GrammarAttempt } from '../grammar/grammar-attempt.entity.js';
import { GrammarLesson } from '../grammar/grammar-lesson.entity.js';
import { UserGrammarLesson } from '../grammar/user-grammar-lesson.entity.js';
import { ListeningSession } from '../listening/listening-session.entity.js';
import { PlacementAttempt } from '../placement/placement-attempt.entity.js';
import { PlacementItem } from '../placement/placement-item.entity.js';
import { PlacementResponse } from '../placement/placement-response.entity.js';
import { PronunciationSession } from '../pronunciation/pronunciation-session.entity.js';
import { UserWord } from '../review/user-word.entity.js';
import { StoryRun } from '../stories/story-run.entity.js';
import { Story } from '../stories/story.entity.js';
import { UserStoryEnding } from '../stories/user-story-ending.entity.js';
import { Attempt } from '../study/attempt.entity.js';
import { StudySession } from '../study/study-session.entity.js';
import { SurvivalRun } from '../survival/survival-run.entity.js';
import { User } from '../users/user.entity.js';

/**
 * Entidades de la app. Se listan por clase (no por patrón de archivos) para
 * que la app, la CLI de TypeORM y Jest compartan las mismas clases: cargar
 * `*.entity.ts` por patrón usa un `import()` dinámico que Jest no intercepta.
 */
export const ENTITIES = [
  User,
  Topic,
  Word,
  UserWord,
  StudySession,
  Attempt,
  UserStats,
  SurvivalRun,
  GrammarLesson,
  GrammarAttempt,
  UserGrammarLesson,
  UserAchievement,
  Dialogue,
  DialogueRun,
  UserDialogue,
  Story,
  StoryRun,
  UserStoryEnding,
  ListeningSession,
  PronunciationSession,
  Session,
  PasswordResetToken,
  PlacementItem,
  PlacementAttempt,
  PlacementResponse,
  UserStudyDay,
];
