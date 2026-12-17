import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { gameConfig } from '../../common/game.config.js';
import { SESSION_MODES, type SessionMode } from '../study.enums.js';

/** Cuerpo de `POST /study-sessions`. */
export class CreateStudySessionDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Tema del que salen las palabras nuevas. Los repasos nunca se filtran por tema.',
  })
  @IsOptional()
  @IsUUID()
  topicId?: string;

  @ApiPropertyOptional({
    enum: SESSION_MODES,
    default: 'daily',
    description:
      `\`daily\`: repasos pendientes y palabras nuevas hasta completar el cupo diario restante. ` +
      `\`extra\`: repasos pendientes y hasta ${gameConfig.session.extraNewWords} palabras nuevas aunque el cupo diario ya esté agotado; en un día, como mucho tantas nuevas extra como el cupo diario. ` +
      `\`challenge\`: solo ${gameConfig.session.challengeNewWords} palabras nuevas del nivel siguiente al del usuario (reto), fuera del cupo y sin repasos. ` +
      `Las nuevas de \`daily\` y \`extra\` salen solo de las palabras disponibles (su nivel e inferiores, y las propias). ` +
      `Como máximo ${gameConfig.session.maxExercises} ejercicios. Si ya hay una sesión abierta, se ignora.`,
  })
  @IsOptional()
  @IsIn(SESSION_MODES)
  mode?: SessionMode;
}

/** Parámetro `:id` de las rutas de una sesión. */
export class SessionIdParamsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id: string;
}

export const MAX_ANSWER_LENGTH = 200;

/** Cuerpo de `POST /study-sessions/:id/answers`. */
export class SubmitAnswerDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  exerciseId: string;

  @ApiProperty({
    description:
      'En `choice`, el `id` de la opción elegida; en `write`, el texto escrito.',
    example: 'postpone',
    minLength: 1,
    maxLength: MAX_ANSWER_LENGTH,
  })
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'answer must not be blank' })
  @MaxLength(MAX_ANSWER_LENGTH)
  answer: string;
}
