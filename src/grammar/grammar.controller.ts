import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ErrorResponseDto } from '../common/errors/error-response.dto.js';
import { gameConfig } from '../common/game.config.js';
import { CurrentUser } from '../users/current-user.decorator.js';
import type { User } from '../users/user.entity.js';
import {
  GrammarAnswerDto,
  GrammarAttemptIdParamsDto,
  GrammarLessonSlugParamsDto,
  SubmitGrammarAttemptDto,
} from './dto/grammar-requests.dto.js';
import {
  GrammarAnswerResultDto,
  GrammarAttemptDto,
  GrammarAttemptResultDto,
  GrammarLessonDto,
  GrammarLessonSummaryDto,
} from './dto/grammar.dto.js';
import { GrammarService } from './grammar.service.js';

const { passPercent, pointsPerCorrect, firstPassBonus } = gameConfig.grammar;

const INVALID_SLUG = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `slug` inválido.',
};
const LESSON_NOT_FOUND = {
  type: ErrorResponseDto,
  description: 'GRAMMAR_LESSON_NOT_FOUND: la lección no existe.',
};
const INVALID_ID = {
  type: ErrorResponseDto,
  description: 'VALIDATION_ERROR: `id` no es un uuid.',
};
const ATTEMPT_NOT_FOUND = {
  type: ErrorResponseDto,
  description:
    'GRAMMAR_ATTEMPT_NOT_FOUND: el intento no existe o no es del usuario.',
};
const LESSON_SEQUENCE_LOCKED = {
  type: ErrorResponseDto,
  description:
    'GRAMMAR_LESSON_LOCKED: la lección está bloqueada porque aún no se aprobó la anterior de su camino. Una lección bloqueada por nivel sí se puede ver (200 con `levelState = locked`).',
};
const LESSON_LOCKED = {
  type: ErrorResponseDto,
  description:
    'GRAMMAR_LESSON_LOCKED: la lección está bloqueada porque aún no se aprobó la anterior de su camino. CONTENT_LEVEL_LOCKED: la lección está dos o más niveles por encima del usuario (`details.requiredLevel`: nivel del usuario con el que deja de estar bloqueada, el anterior al de la lección).',
};

@ApiTags('grammar')
@Controller('grammar')
export class GrammarController {
  constructor(private readonly grammar: GrammarService) {}

  @Get('lessons')
  @ApiOperation({
    summary: 'Camino de lecciones de gramática, con su estado',
    description: `Lecciones ordenadas por \`order\`, según el nivel del usuario. Las de niveles inferiores son repaso (\`review: true\`): siempre abiertas y opcionales. Las de su nivel y del siguiente (reto) forman el camino: la primera está abierta y cada una se abre al aprobar la anterior del camino (${passPercent} % de aciertos o más). Las de dos o más niveles por encima quedan \`locked\` (\`levelState: locked\`).`,
  })
  @ApiOkResponse({ type: [GrammarLessonSummaryDto] })
  list(@CurrentUser() user: User): Promise<GrammarLessonSummaryDto[]> {
    return this.grammar.list(user);
  }

  @Get('lessons/:slug')
  @ApiOperation({
    summary: 'Una lección: explicación, tabla y ejemplos',
  })
  @ApiOkResponse({ type: GrammarLessonDto })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiForbiddenResponse(LESSON_SEQUENCE_LOCKED)
  @ApiNotFoundResponse(LESSON_NOT_FOUND)
  detail(
    @CurrentUser() user: User,
    @Param() { slug }: GrammarLessonSlugParamsDto,
  ): Promise<GrammarLessonDto> {
    return this.grammar.detail(user, slug);
  }

  @Post('lessons/:slug/attempts')
  @ApiOperation({
    summary: 'Empieza un intento de la lección, o devuelve el abierto',
    description:
      'Si hay un intento abierto de la lección, lo devuelve (200) con lo ya respondido en `results`, para continuarlo, aunque la lección haya quedado bloqueada (p. ej. al bajar de nivel). Si no, crea uno (201): ejercicios sin respuestas, con las opciones de `choice` y las palabras de `order` barajadas y con ids opacos propios del intento.',
  })
  @ApiCreatedResponse({
    type: GrammarAttemptDto,
    description: 'Intento nuevo.',
  })
  @ApiOkResponse({
    type: GrammarAttemptDto,
    description: 'Ya había un intento abierto de la lección; se devuelve ese.',
  })
  @ApiBadRequestResponse(INVALID_SLUG)
  @ApiForbiddenResponse(LESSON_LOCKED)
  @ApiNotFoundResponse(LESSON_NOT_FOUND)
  async startAttempt(
    @CurrentUser() user: User,
    @Param() { slug }: GrammarLessonSlugParamsDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GrammarAttemptDto> {
    const { attempt, created } = await this.grammar.startAttempt(user, slug);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return attempt;
  }

  @Get('attempts/:id')
  @ApiOperation({
    summary: 'Un intento con lo ya respondido, para continuarlo',
    description:
      'Ejercicios sin respuestas y, en `results`, la corrección de los ya respondidos. El siguiente por responder es el primero de `exercises` que no está en `results`.',
  })
  @ApiOkResponse({ type: GrammarAttemptDto })
  @ApiBadRequestResponse(INVALID_ID)
  @ApiNotFoundResponse(ATTEMPT_NOT_FOUND)
  getAttempt(
    @CurrentUser() user: User,
    @Param() { id }: GrammarAttemptIdParamsDto,
  ): Promise<GrammarAttemptDto> {
    return this.grammar.getAttempt(user, id);
  }

  @Post('attempts/:id/answers')
  @ApiOperation({
    summary: 'Responde un ejercicio del intento',
    description: `Guarda y corrige la respuesta al momento: \`optionId\` en \`choice\`; \`wordIds\` en \`order\`, con todas las palabras en el orden armado. Un acierto suma ${pointsPerCorrect} puntos en el acto; la primera respuesta del día (acierte o no) mueve la racha y da el bono diario (ver \`progress\`). Cada ejercicio se responde una sola vez.`,
  })
  @ApiCreatedResponse({ type: GrammarAnswerResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, un `optionId` que no es opción del ejercicio, un `order` que no usa cada palabra exactamente una vez, o `optionId`/`wordIds` en el tipo que no corresponde.',
  })
  @ApiNotFoundResponse({
    type: ErrorResponseDto,
    description:
      'GRAMMAR_ATTEMPT_NOT_FOUND: el intento no existe o no es del usuario. EXERCISE_NOT_FOUND: el ejercicio no es del intento.',
  })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'EXERCISE_ALREADY_ANSWERED: el ejercicio ya se respondió. GRAMMAR_ATTEMPT_SUBMITTED: el intento ya se terminó.',
  })
  answer(
    @CurrentUser() user: User,
    @Param() { id }: GrammarAttemptIdParamsDto,
    @Body() body: GrammarAnswerDto,
  ): Promise<GrammarAnswerResultDto> {
    return this.grammar.answer(user, id, body);
  }

  @Post('attempts/:id/submit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Termina el intento con las respuestas guardadas',
    description: `Calcula el resultado con lo respondido en \`/answers\`; se aprueba con ${passPercent} % o más. Solo suma el bono de ${firstPassBonus} puntos la primera vez que se aprueba la lección (los ${pointsPerCorrect} por acierto ya se sumaron al responder) y abre la siguiente. El cuerpo es opcional: por compatibilidad acepta \`answers\` para los ejercicios que aún no tienen respuesta guardada (las demás se ignoran), y esos aciertos suman aquí.`,
  })
  @ApiOkResponse({ type: GrammarAttemptResultDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description:
      'VALIDATION_ERROR: datos inválidos, queda algún ejercicio sin respuesta, un id que no es del intento, o un `order` que no usa cada palabra exactamente una vez.',
  })
  @ApiNotFoundResponse(ATTEMPT_NOT_FOUND)
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'GRAMMAR_ATTEMPT_SUBMITTED: el intento ya se terminó.',
  })
  submit(
    @CurrentUser() user: User,
    @Param() { id }: GrammarAttemptIdParamsDto,
    @Body() body: SubmitGrammarAttemptDto,
  ): Promise<GrammarAttemptResultDto> {
    return this.grammar.submit(user, id, body);
  }
}
