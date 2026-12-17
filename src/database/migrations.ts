import { InitialContent1796918754179 } from '../migrations/1796918754179-InitialContent.js';
import { StudySessions1796920542160 } from '../migrations/1796920542160-StudySessions.js';
import { UserStats1796922577635 } from '../migrations/1796922577635-UserStats.js';
import { UserLevelChoice1796924795045 } from '../migrations/1796924795045-UserLevelChoice.js';
import { SurvivalRuns1796930000000 } from '../migrations/1796930000000-SurvivalRuns.js';
import { MyWords1796940000000 } from '../migrations/1796940000000-MyWords.js';
import { Grammar1796950000000 } from '../migrations/1796950000000-Grammar.js';
import { Achievements1796960000000 } from '../migrations/1796960000000-Achievements.js';
import { Dialogues1796970000000 } from '../migrations/1796970000000-Dialogues.js';
import { Stories1796980000000 } from '../migrations/1796980000000-Stories.js';
import { Listening1796990000000 } from '../migrations/1796990000000-Listening.js';
import { Pronunciation1797000000000 } from '../migrations/1797000000000-Pronunciation.js';
import { Accounts1797010000000 } from '../migrations/1797010000000-Accounts.js';
import { GrammarAnswers1797020000000 } from '../migrations/1797020000000-GrammarAnswers.js';
import { PasswordResetTokens1797030000000 } from '../migrations/1797030000000-PasswordResetTokens.js';
import { UserLevelDefaults1797040000000 } from '../migrations/1797040000000-UserLevelDefaults.js';
import { Placement1797050000000 } from '../migrations/1797050000000-Placement.js';
import { DailyGoals1797060000000 } from '../migrations/1797060000000-DailyGoals.js';

/**
 * Migraciones de la app, en orden. Se listan por clase, igual que las
 * entidades: cargarlas por patrón de archivos usa el `import()` dinámico de
 * TypeORM, que bajo Jest (módulos ESM en `vm`) falla en la segunda suite e2e
 * del mismo proceso en cuanto hay más de una migración. Una migración nueva
 * (`pnpm migration:generate`) se agrega aquí.
 */
export const MIGRATIONS = [
  InitialContent1796918754179,
  StudySessions1796920542160,
  UserStats1796922577635,
  UserLevelChoice1796924795045,
  SurvivalRuns1796930000000,
  MyWords1796940000000,
  Grammar1796950000000,
  Achievements1796960000000,
  Dialogues1796970000000,
  Stories1796980000000,
  Listening1796990000000,
  Pronunciation1797000000000,
  Accounts1797010000000,
  GrammarAnswers1797020000000,
  PasswordResetTokens1797030000000,
  UserLevelDefaults1797040000000,
  Placement1797050000000,
  DailyGoals1797060000000,
];
